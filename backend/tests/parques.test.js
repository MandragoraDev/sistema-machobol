const request = require('supertest');
const app = require('../src/app');
const env = require('../src/config/env');
const pagosService = require('../src/modules/pagos/pagos.service');
const { db, describeConBD, reiniciarBD, crearUsuarioConToken, tokenAdmin, crearCliente } = require('./helpers/bd');

afterAll(() => db.pool.end());

const WA_ID = '59171234567';

describeConBD('Catálogo de parques infantiles (Sprint 7)', () => {
  let admin;
  let ventas;
  let taller;
  let usuarioAdmin;

  const conToken = (token, metodo, ruta) => request(app)[metodo](ruta).set('Authorization', `Bearer ${token}`);
  const interna = (metodo, ruta) => request(app)[metodo](`/api/internal${ruta}`).set('X-Service-Token', env.serviceToken);
  const cotizar = (parque, waId = WA_ID) => interna('post', '/cotizaciones/parque').send({ wa_id: waId, parque });
  const idParque = async (codigo) => (await db.query('SELECT id FROM productos WHERE codigo = $1', [codigo])).rows[0].id;

  beforeAll(async () => {
    await reiniciarBD();
    admin = await tokenAdmin();
    ventas = (await crearUsuarioConToken('VENTAS')).token;
    taller = (await crearUsuarioConToken('TALLER')).token;
    usuarioAdmin = (await db.query("SELECT id, nombre, rol FROM usuarios WHERE rol = 'ADMIN' LIMIT 1")).rows[0];
    await crearCliente(WA_ID);
  });

  describe('Panel: GET y PUT /api/catalogo/parques', () => {
    it('todos los roles ven los parques por gama, con sus fotos como rutas del panel', async () => {
      const res = await conToken(taller, 'get', '/api/catalogo/parques');
      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(8);
      expect(res.body[0]).toMatchObject({
        codigo: 'MINI_KINDER',
        nombre: 'Parque Mini Kinder',
        linea: 'Gama Kinder',
        precio_fijo: '8000.00',
        activo: true,
        fotos: ['/parques/mini-kinder-1.jpg', '/parques/mini-kinder-2.jpg', '/parques/mini-kinder-3.jpg'],
      });
      expect(res.body.map((p) => p.linea)).toEqual([
        ...Array(4).fill('Gama Kinder'), ...Array(3).fill('Estándar / Especial'), 'Parques municipales',
      ]);
      expect((await request(app).get('/api/catalogo/parques')).status).toBe(401);
    });

    it('solo el Admin cambia el precio, la descripción o si se ofrece', async () => {
      const id = await idParque('KINDER_GRANDE');
      const res = await conToken(admin, 'put', `/api/catalogo/parques/${id}`).send({ precio_fijo: 46500.5, descripcion: '  Dos torres y puente  ' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ precio_fijo: '46500.50', descripcion: 'Dos torres y puente', fotos: [1, 2, 3].map((n) => `/parques/kinder-grande-${n}.jpg`) });

      expect((await conToken(admin, 'put', `/api/catalogo/parques/${id}`).send({ descripcion: '' })).body.descripcion).toBeNull();
      expect((await conToken(ventas, 'put', `/api/catalogo/parques/${id}`).send({ precio_fijo: 1 })).status).toBe(403);
      expect((await conToken(admin, 'put', `/api/catalogo/parques/${id}`).send({ precio_fijo: 0 })).status).toBe(400);
      expect((await conToken(admin, 'put', `/api/catalogo/parques/${id}`).send({})).status).toBe(400);
      expect((await conToken(admin, 'put', '/api/catalogo/parques/99999').send({ activo: false })).status).toBe(404);
      // Un portón no es un parque del catálogo: su precio se fija por madera.
      const { rows: [porton] } = await db.query("SELECT id FROM productos WHERE tipo_porton = 'CORREDIZO'");
      expect((await conToken(admin, 'put', `/api/catalogo/parques/${porton.id}`).send({ precio_fijo: 100 })).status).toBe(404);
    });
  });

  describe('Panel: GET /api/catalogo/portones', () => {
    it('todos los roles ven los diseños activos por tipo (corredizo, batiente, elevadizo), con su material y sus fotos', async () => {
      await db.query(
        `INSERT INTO disenos_porton (codigo, tipo_porton, nombre, material, fotos, activo) VALUES
           ('BATIENTE_ROMBO', 'BATIENTE', 'Rombo de madera', 'MADERA', ARRAY['portones/batiente-rombo-1.jpg', 'portones/batiente-rombo-2.jpg'], true),
           ('CORREDIZO_ALU', 'CORREDIZO', 'Vertical de aluminio', 'ALUMINIO', ARRAY['portones/corredizo-vertical-aluminio-1.jpg'], true),
           ('ELEVADIZO_PANELES', 'ELEVADIZO', 'Paneles color madera', NULL, '{}', true),
           ('CORREDIZO_VIEJO', 'CORREDIZO', 'Retirado', 'MADERA', '{}', false)`,
      );
      const res = await conToken(taller, 'get', '/api/catalogo/portones');
      expect(res.status).toBe(200);
      expect(res.body.map((d) => d.codigo)).toEqual(['CORREDIZO_ALU', 'BATIENTE_ROMBO', 'ELEVADIZO_PANELES']);
      expect(res.body[1]).toMatchObject({
        tipo_porton: 'BATIENTE',
        nombre: 'Rombo de madera',
        material: 'MADERA',
        fotos: ['/portones/batiente-rombo-1.jpg', '/portones/batiente-rombo-2.jpg'],
      });
      expect(res.body[2]).toMatchObject({ material: null, fotos: [] });
      expect((await request(app).get('/api/catalogo/portones')).status).toBe(401);
    });
  });

  describe('Asistente: POST /api/internal/cotizaciones/parque', () => {
    let codigo;

    it('cotiza el parque con su precio fijo y deja el pedido COTIZADO, sin medidas ni madera', async () => {
      const res = await cotizar('mini_kinder');
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        codigo: expect.stringMatching(/^MCH-\d{4}-\d{4}$/),
        estado: 'COTIZADO',
        canal: 'WHATSAPP',
        cliente: { wa_id: WA_ID },
        producto: { nombre: 'Parque Mini Kinder', tipo_porton: null, codigo: 'MINI_KINDER', linea: 'Gama Kinder' },
        ancho_m: null,
        alto_m: null,
        precio_m2: null,
        adicionales: [],
        subtotal_base: '8000.00',
        total_exacto: '8000.00',
        total_final: '8000.00',
        madera: null,
        fuera_ciudad: false,
      });
      codigo = res.body.codigo;
    });

    it('si después cambia el precio del catálogo, la cotización conserva el suyo', async () => {
      await conToken(admin, 'put', `/api/catalogo/parques/${await idParque('MINI_KINDER')}`).send({ precio_fijo: 9000 });
      const res = await conToken(ventas, 'get', `/api/pedidos/${codigo}`);
      expect(res.body.total_final).toBe('8000.00');
      expect((await cotizar('MINI_KINDER')).body.total_final).toBe('9000.00');
    });

    it('la proforma del parque es un PDF de una página', async () => {
      const res = await conToken(ventas, 'get', `/api/pedidos/${codigo}/proforma`).buffer(true).parse((r, fin) => {
        const partes = [];
        r.on('data', (p) => partes.push(p));
        r.on('end', () => fin(null, Buffer.concat(partes)));
      });
      expect(res.status).toBe(200);
      expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
      expect(res.body.toString('latin1').match(/\/Type \/Page\b(?!s)/g)).toHaveLength(1);
    });

    it('un parque inactivo deja de ofrecerse: no aparece en el catálogo del bot y no se cotiza', async () => {
      await conToken(admin, 'put', `/api/catalogo/parques/${await idParque('ESTANDAR_GRANDE')}`).send({ activo: false });
      const catalogo = await interna('get', '/catalogo');
      const codigos = catalogo.body.categorias.flatMap((c) => c.productos.map((p) => p.codigo));
      expect(codigos).not.toContain('ESTANDAR_GRANDE');
      expect((await cotizar('ESTANDAR_GRANDE')).status).toBe(404);
      // En el panel sigue visible, marcado como inactivo.
      const panel = await conToken(ventas, 'get', '/api/catalogo/parques');
      expect(panel.body.find((p) => p.codigo === 'ESTANDAR_GRANDE').activo).toBe(false);
    });

    it.each([
      ['un modelo que no está en el catálogo', 'MIRADOR', WA_ID, 404],
      ['un cliente que no está registrado', 'MINI_KINDER', '59170000000', 404],
      ['un código con caracteres inválidos', 'mini kinder!', WA_ID, 400],
    ])('responde con error ante %s', async (_caso, parque, waId, status) => {
      expect((await cotizar(parque, waId)).status).toBe(status);
    });
  });

  describe('Venta y producción de un parque', () => {
    it('Ventas lo ve por su nombre; con el anticipo cubierto entra a producción sin descontar madera', async () => {
      const { body: { codigo } } = await cotizar('KINDER_ESPECIAL');

      const bandeja = await conToken(ventas, 'get', '/api/ventas/pedidos');
      expect(bandeja.body.find((p) => p.codigo === codigo).porton).toEqual({
        producto: 'Parque Kinder Especial', tipo_porton: null, ancho_m: null, alto_m: null, diseno: null,
      });

      const { rows: [antes] } = await db.query('SELECT sum(stock_actual_m2)::text AS stock FROM inventario_madera');
      await pagosService.registrar({ pedido: codigo, monto: 7500, metodo: 'EFECTIVO' }, usuarioAdmin);
      const res = await conToken(admin, 'post', `/api/ventas/pedidos/${codigo}/iniciar-produccion`);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ resultado: 'EN_PRODUCCION', pedido: { estado: 'EN_PRODUCCION', fase: { orden: 1 } } });

      const { rows: movimientos } = await db.query(
        'SELECT 1 FROM movimientos_inventario m JOIN pedidos p ON p.id = m.pedido_id WHERE p.codigo = $1',
        [codigo],
      );
      expect(movimientos).toEqual([]);
      const { rows: [despues] } = await db.query('SELECT sum(stock_actual_m2)::text AS stock FROM inventario_madera');
      expect(despues.stock).toBe(antes.stock);

      const tablero = await conToken(taller, 'get', '/api/logistica/tablero');
      expect(tablero.body.pedidos.find((p) => p.codigo === codigo).porton).toMatchObject({ producto: 'Parque Kinder Especial', madera: null });
    });
  });

  describe('Inventario de parques (interno)', () => {
    const movimiento = (token, id, cuerpo) => conToken(token, 'post', `/api/catalogo/parques/${id}/movimientos`).send(cuerpo);
    const stock = async (codigo) => (await db.query('SELECT stock_unidades FROM productos WHERE codigo = $1', [codigo])).rows[0].stock_unidades;

    it('el Taller y el Admin registran los que llegan y los que salen (con motivo); todos ven los movimientos', async () => {
      const id = await idParque('ESTANDAR_MEDIANO');
      const llegada = await movimiento(taller, id, { tipo: 'INGRESO', cantidad: 3, motivo: 'Llegaron del taller' });
      expect(llegada.status).toBe(201);
      expect(llegada.body).toMatchObject({ stock_unidades: 3, movimiento: { tipo: 'INGRESO', cantidad: 3, stock_resultante: 3 } });

      const salida = await movimiento(admin, id, { tipo: 'SALIDA', cantidad: 1, motivo: 'Vendido en la feria' });
      expect(salida.body).toMatchObject({ stock_unidades: 2, movimiento: { tipo: 'SALIDA', cantidad: -1, stock_resultante: 2 } });

      const lista = await conToken(ventas, 'get', '/api/catalogo/parques/movimientos');
      expect(lista.status).toBe(200);
      expect(lista.body.slice(0, 2)).toMatchObject([
        { parque: 'Parque Estándar Mediano', tipo: 'SALIDA', cantidad: -1, stock_resultante: 2, motivo: 'Vendido en la feria', pedido_codigo: null },
        { parque: 'Parque Estándar Mediano', tipo: 'INGRESO', cantidad: 3, motivo: 'Llegaron del taller', usuario: 'Usuario TALLER' },
      ]);
      const parques = await conToken(ventas, 'get', '/api/catalogo/parques');
      expect(parques.body.find((p) => p.codigo === 'ESTANDAR_MEDIANO').stock_unidades).toBe(2);
    });

    it('rechaza sin cambiar nada: una salida mayor que el stock, sin motivo o de Ventas, cantidades inválidas y los portones', async () => {
      const id = await idParque('ESTANDAR_GRANDE');
      await movimiento(admin, id, { tipo: 'INGRESO', cantidad: 2 });
      const demasiado = await movimiento(admin, id, { tipo: 'SALIDA', cantidad: 3, motivo: 'Entrega' });
      expect(demasiado.status).toBe(409);
      expect(demasiado.body.error).toMatch(/Solo hay 2 en stock de Parque Estándar Grande/);
      expect((await movimiento(admin, id, { tipo: 'SALIDA', cantidad: 1 })).status).toBe(400);
      expect((await movimiento(ventas, id, { tipo: 'INGRESO', cantidad: 1 })).status).toBe(403);
      expect((await movimiento(admin, id, { tipo: 'INGRESO', cantidad: 0 })).status).toBe(400);
      expect((await movimiento(admin, id, { tipo: 'INGRESO', cantidad: 1.5 })).status).toBe(400);
      expect((await movimiento(admin, id, { tipo: 'AJUSTE', cantidad: 1 })).status).toBe(400);
      const { rows: [porton] } = await db.query("SELECT id FROM productos WHERE modo_precio = 'POR_M2' LIMIT 1");
      expect((await movimiento(admin, porton.id, { tipo: 'INGRESO', cantidad: 1 })).status).toBe(404);
      expect(await stock('ESTANDAR_GRANDE')).toBe(2);
    });

    it('el cliente no ve el stock: el catálogo del asistente no lo incluye', async () => {
      const res = await interna('get', '/catalogo');
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.body)).not.toMatch(/stock/);
    });

    it('la venta descuenta uno al iniciar la producción; sin stock, la producción empieza igual y queda anotado', async () => {
      await movimiento(admin, await idParque('MINI_KINDER'), { tipo: 'INGRESO', cantidad: 1 });
      const vender = async () => {
        const { body: { codigo } } = await cotizar('MINI_KINDER');
        const { rows: [{ total }] } = await db.query('SELECT total_final AS total FROM pedidos WHERE codigo = $1', [codigo]);
        await pagosService.registrar({ pedido: codigo, monto: Number(total), metodo: 'EFECTIVO' }, usuarioAdmin);
        const res = await conToken(admin, 'post', `/api/ventas/pedidos/${codigo}/iniciar-produccion`);
        expect(res.body).toMatchObject({ resultado: 'EN_PRODUCCION', pedido: { estado: 'EN_PRODUCCION' } });
        return res.body.pedido;
      };

      const primero = await vender();
      expect(await stock('MINI_KINDER')).toBe(0);
      expect(primero.historial.at(-1).motivo).toBe('Anticipo cubierto: producción iniciada. Se descontó 1 del inventario de parques (quedan 0)');
      const [venta] = (await conToken(taller, 'get', '/api/catalogo/parques/movimientos')).body;
      expect(venta).toMatchObject({
        parque: 'Parque Mini Kinder', tipo: 'SALIDA', cantidad: -1, stock_resultante: 0,
        pedido_codigo: primero.codigo, motivo: `Venta: pedido ${primero.codigo}`,
      });

      const segundo = await vender();
      expect(await stock('MINI_KINDER')).toBe(0);
      expect(segundo.historial.at(-1).motivo).toBe('Anticipo cubierto: producción iniciada. No había este parque en stock: no se descontó del inventario');
      const { rows } = await db.query('SELECT 1 FROM movimientos_parque m JOIN pedidos p ON p.id = m.pedido_id WHERE p.codigo = $1', [segundo.codigo]);
      expect(rows).toEqual([]);
    });
  });
});
