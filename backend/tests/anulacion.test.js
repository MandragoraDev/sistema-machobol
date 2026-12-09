const request = require('supertest');
const app = require('../src/app');
const env = require('../src/config/env');
const pedidosService = require('../src/modules/pedidos/pedidos.service');
const pagosService = require('../src/modules/pagos/pagos.service');
const ventasService = require('../src/modules/ventas/ventas.service');
const {
  db, describeConBD, reiniciarBD, crearUsuarioConToken, tokenAdmin, crearCliente, fijarStockCedro, idCedro,
} = require('./helpers/bd');

afterAll(() => db.pool.end());

const WA_ID = '59171234567';
const MOTIVO = 'El cliente desistió de la compra';

describeConBD('Anulación de pedidos (R-22, historia de usuario 19)', () => {
  let admin;
  let ventas;
  let taller;
  let usuarioAdmin;
  let cliente;
  let cedro;

  beforeAll(async () => {
    await reiniciarBD();
    admin = await tokenAdmin();
    ventas = (await crearUsuarioConToken('VENTAS')).token;
    taller = (await crearUsuarioConToken('TALLER')).token;
    usuarioAdmin = (await db.query("SELECT id, nombre, rol FROM usuarios WHERE rol = 'ADMIN' LIMIT 1")).rows[0];
    cliente = await crearCliente(WA_ID);
    cedro = await idCedro();
  });

  beforeEach(() => fijarStockCedro(100));

  const conToken = (token, metodo, ruta) => request(app)[metodo](ruta).set('Authorization', `Bearer ${token}`);
  const anular = (codigo, { token = admin, motivo = MOTIVO, estado } = {}) =>
    conToken(token, 'post', `/api/ventas/pedidos/${codigo}/anular`).send({ motivo, desde: { estado } });
  const pagar = (codigo, monto) => pagosService.registrar({ pedido: codigo, monto, metodo: 'EFECTIVO' }, usuarioAdmin);

  /** Portón corredizo de 4 × 2,20 en Cedro: 21.736 Bs y 9,68 m² de madera. */
  async function cotizado() {
    return (await pedidosService.crearPedido(
      { tipo_porton: 'CORREDIZO', madera_id: cedro, ancho_m: 4, alto_m: 2.2, accesorios: [], fuera_ciudad: false },
      { clienteId: cliente.id, canal: 'WHATSAPP' },
    )).codigo;
  }

  const EN_ESTADO = {
    COTIZADO: cotizado,
    async REUNION_SOLICITADA() {
      const codigo = await cotizado();
      await ventasService.solicitarReunion(codigo, { wa_id: WA_ID, preferencia: 'el lunes' });
      return codigo;
    },
    async REUNION_AGENDADA() {
      const codigo = await cotizado();
      await ventasService.agendarReunion(codigo, { fecha_reunion: new Date(Date.now() + 86_400_000).toISOString() }, usuarioAdmin);
      return codigo;
    },
    // La producción se aprobó (con motivo, sin anticipo) pero faltaba madera: no se descontó nada.
    async REVISION_STOCK() {
      const codigo = await cotizado();
      await fijarStockCedro(1);
      const { resultado } = await ventasService.iniciarProduccion(codigo, usuarioAdmin, { motivo: 'Anticipo acordado en la reunión' });
      expect(resultado).toBe('REVISION_STOCK');
      return codigo;
    },
  };

  async function movimientosDe(codigo) {
    const { rows } = await db.query(
      'SELECT m.tipo FROM movimientos_inventario m JOIN pedidos p ON p.id = m.pedido_id WHERE p.codigo = $1',
      [codigo],
    );
    return rows;
  }

  const stockCedro = async () => (await db.query('SELECT stock_actual_m2 FROM inventario_madera WHERE id = $1', [cedro])).rows[0].stock_actual_m2;

  it.each(Object.keys(EN_ESTADO))('el Admin anula con motivo un pedido en %s: pasa a CANCELADO y queda en el historial', async (estado) => {
    const codigo = await EN_ESTADO[estado]();
    const stockAntes = await stockCedro();

    const res = await anular(codigo, { estado });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ codigo, estado: 'CANCELADO', estado_nombre: 'Cancelado', siguiente: null });
    const ultimo = res.body.historial.at(-1);
    expect(ultimo).toMatchObject({
      estado_anterior: estado,
      estado_nuevo: 'CANCELADO',
      usuario: usuarioAdmin.nombre,
      motivo: `Pedido anulado. Motivo: ${MOTIVO}.`,
    });
    // En estos estados nunca se descontó madera, y anular no la toca.
    expect(await movimientosDe(codigo)).toEqual([]);
    expect(await stockCedro()).toBe(stockAntes);
  });

  it('el motivo es obligatorio (mínimo 5 caracteres)', async () => {
    const codigo = await cotizado();
    for (const cuerpo of [{}, { motivo: '' }, { motivo: '  no  ' }]) {
      const res = await conToken(admin, 'post', `/api/ventas/pedidos/${codigo}/anular`).send({ ...cuerpo, desde: { estado: 'COTIZADO' } });
      expect(res.status).toBe(400);
      expect(res.body.detalles[0].campo).toBe('motivo');
    }
    expect((await conToken(admin, 'post', `/api/ventas/pedidos/${codigo}/anular`).send({ motivo: MOTIVO })).status).toBe(400);
    expect((await pedidosService.obtener(codigo)).estado).toBe('COTIZADO');
  });

  it('solo el Admin puede anular: Ventas y Taller reciben 403', async () => {
    const codigo = await cotizado();
    expect((await anular(codigo, { token: ventas, estado: 'COTIZADO' })).status).toBe(403);
    expect((await anular(codigo, { token: taller, estado: 'COTIZADO' })).status).toBe(403);
    expect((await request(app).post(`/api/ventas/pedidos/${codigo}/anular`).send({ motivo: MOTIVO })).status).toBe(401);
    expect((await pedidosService.obtener(codigo)).estado).toBe('COTIZADO');
  });

  it('con pagos sin anular se rechaza: primero se anulan los pagos', async () => {
    const codigo = await EN_ESTADO.REUNION_AGENDADA();
    await pagar(codigo, 5000);

    let res = await anular(codigo, { estado: 'REUNION_AGENDADA' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe(`El pedido ${codigo} tiene pagos registrados por 5.000,00 Bs. `
      + 'Primero anula esos pagos (en la ficha, sección Pagos, con su motivo) y después anula el pedido.');

    const { rows: [pago] } = await db.query('SELECT pg.id FROM pagos pg JOIN pedidos p ON p.id = pg.pedido_id WHERE p.codigo = $1', [codigo]);
    expect((await conToken(admin, 'post', `/api/pagos/${pago.id}/anular`).send({ motivo: 'Devolución del anticipo' })).status).toBe(200);
    res = await anular(codigo, { estado: 'REUNION_AGENDADA' });
    expect(res.status).toBe(200);
    expect(res.body.cuenta.pagado).toBe('0.00');
  });

  it('una vez iniciada la producción ya no se puede anular', async () => {
    const codigo = await cotizado();
    await pagar(codigo, 10868);
    await ventasService.iniciarProduccion(codigo, usuarioAdmin);

    const res = await anular(codigo, { estado: 'EN_PRODUCCION' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe(`El pedido ${codigo} está «En producción»: una vez iniciada la producción ya no se puede anular.`);
    expect(await movimientosDe(codigo)).toEqual([{ tipo: 'SALIDA' }]);
  });

  it('una ficha vieja no anula un pedido que cambió entretanto (concurrencia optimista)', async () => {
    const codigo = await cotizado();
    await ventasService.solicitarReunion(codigo, { wa_id: WA_ID });

    const res = await anular(codigo, { estado: 'COTIZADO' });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/cambió mientras lo veías \(ahora está «Reunión solicitada»\)/);
    expect((await pedidosService.obtener(codigo)).estado).toBe('REUNION_SOLICITADA');
  });

  it('dos anulaciones a la vez: una pasa y la otra se rechaza', async () => {
    const codigo = await cotizado();
    const respuestas = await Promise.all([anular(codigo, { estado: 'COTIZADO' }), anular(codigo, { estado: 'COTIZADO' })]);
    expect(respuestas.map((r) => r.status).sort()).toEqual([200, 409]);
    const { rows } = await db.query(
      `SELECT count(*)::int AS n FROM historial_pedido h JOIN pedidos p ON p.id = h.pedido_id
       JOIN estados_pedido e ON e.id = h.estado_nuevo_id WHERE p.codigo = $1 AND e.codigo = 'CANCELADO'`,
      [codigo],
    );
    expect(rows[0].n).toBe(1);
  });

  it('un pedido anulado no se vuelve a anular, no recibe pagos ni reuniones y no entra a producción', async () => {
    const codigo = await cotizado();
    await anular(codigo, { estado: 'COTIZADO' });

    expect((await anular(codigo, { estado: 'CANCELADO' })).body.error).toBe(`El pedido ${codigo} ya está anulado.`);
    await expect(pagar(codigo, 100)).rejects.toThrow('ya no recibe pagos');
    const fecha = new Date(Date.now() + 86_400_000).toISOString();
    expect((await conToken(ventas, 'patch', `/api/ventas/pedidos/${codigo}/reunion`).send({ fecha_reunion: fecha })).status).toBe(409);
    expect((await conToken(admin, 'post', `/api/ventas/pedidos/${codigo}/iniciar-produccion`).send({ motivo: 'Probar el bloqueo' })).status).toBe(409);
    // El cliente tampoco puede pedir la reunión desde el bot.
    const bot = await request(app).post(`/api/internal/pedidos/${codigo}/reunion`).set('X-Service-Token', env.serviceToken).send({ wa_id: WA_ID });
    expect(bot.status).toBe(409);
  });

  it('Ventas no muestra los anulados en su bandeja, salvo con el filtro "CANCELADO"', async () => {
    const codigo = await cotizado();
    await anular(codigo, { estado: 'COTIZADO' });

    const bandeja = await conToken(ventas, 'get', '/api/ventas/pedidos');
    expect(bandeja.body.map((p) => p.codigo)).not.toContain(codigo);
    const anulados = await conToken(ventas, 'get', '/api/ventas/pedidos').query({ estado: 'CANCELADO' });
    expect(anulados.status).toBe(200);
    expect(anulados.body.every((p) => p.estado === 'CANCELADO')).toBe(true);
    expect(anulados.body.map((p) => p.codigo)).toContain(codigo);
  });
});
