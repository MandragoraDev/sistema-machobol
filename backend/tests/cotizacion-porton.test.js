// Cotización de portones por Ventas (pedido del dueño, 2026-12-22; propuesta personalizada desde el 2026-12-23): el bot
// no da precios ni ofrece maderas. La solicitud (tipo, diseño, medidas y lugar) llega a la bandeja de Ventas; la
// encargada arma la propuesta (material, medidas, accesorios, precio y su detalle) y el cliente recibe la proforma.
// Desde ahí sigue igual (reunión → anticipo → producción, que descuenta la madera que eligió Ventas).
const request = require('supertest');
const app = require('../src/app');
const pedidosService = require('../src/modules/pedidos/pedidos.service');
const pagosService = require('../src/modules/pagos/pagos.service');
const ventasService = require('../src/modules/ventas/ventas.service');
const graph = require('../src/modules/whatsapp/whatsapp.graph');
const { esperarPendientes } = require('../src/utils/segundoPlano');
const { textoVisible } = require('../src/modules/whatsapp/whatsapp.plantillas');
const {
  db, describeConBD, reiniciarBD, crearUsuarioConToken, tokenAdmin, crearCliente, mensajeDelCliente, fijarStockCedro, idCedro,
  crearMaderaConPrecios,
} = require('./helpers/bd');

afterAll(() => db.pool.end());

describeConBD('Cotización de portones por Ventas', () => {
  let admin;
  let ventas;
  let taller;
  let cliente;
  let cedro;
  let usuarioAdmin;

  beforeAll(async () => {
    await reiniciarBD();
    admin = await tokenAdmin();
    ventas = (await crearUsuarioConToken('VENTAS', { nombre: 'Encargada de Ventas' })).token;
    taller = (await crearUsuarioConToken('TALLER')).token;
    cliente = await crearCliente();
    cedro = await idCedro();
    usuarioAdmin = (await db.query("SELECT id, nombre, rol FROM usuarios WHERE rol = 'ADMIN' LIMIT 1")).rows[0];
    await fijarStockCedro(100);
  });

  const conToken = (token, metodo, ruta) => request(app)[metodo](`/api${ruta}`).set('Authorization', `Bearer ${token}`);
  const ficha = async (codigo) => (await conToken(admin, 'get', `/logistica/pedidos/${codigo}`)).body;
  /** La propuesta de siempre: Cedro, las medidas del cliente y el motor (sin precio fijo; sugerido interno 21.736 Bs), a 23.500 Bs. */
  const propuesta = (cambios = {}) => ({
    madera_id: cedro, ancho_m: 4, alto_m: 2.2, accesorios: ['MOTOR_CORREDIZO'], precio: 23500, desde: { estado: 'COTIZACION_SOLICITADA' }, ...cambios,
  });
  const cotizar = (codigo, cambios, token = ventas) => conToken(token, 'post', `/ventas/pedidos/${codigo}/cotizar`).send(propuesta(cambios));

  /** Portón corredizo de 4 × 2,20 pedido por WhatsApp: sin madera, accesorios ni precio. */
  async function nuevaSolicitud(clienteId = cliente.id, lugar = { direccion: 'Barrio Equipetrol, calle 7 Este #12' }, extra = {}) {
    return (await pedidosService.crearSolicitudPorton(
      { tipo_porton: 'CORREDIZO', ancho_m: 4, alto_m: 2.2, ...lugar, ...extra },
      { clienteId, canal: 'WHATSAPP' },
    )).codigo;
  }

  /** Mensajes que salieron hacia `waId` mientras corría `accion`: [{ mensaje, archivo }]. */
  async function enviadosA(waId, accion) {
    const espia = jest.spyOn(graph, 'enviar');
    try {
      await accion();
      await esperarPendientes();
      return espia.mock.calls.filter(([numero]) => numero === waId).map(([, mensaje, archivo]) => ({ mensaje, archivo }));
    } finally {
      espia.mockRestore();
    }
  }

  it('la solicitud llega primero a la bandeja de Ventas, la más antigua arriba y sin precio; el Dashboard la cuenta', async () => {
    const primera = await nuevaSolicitud();
    const segunda = await nuevaSolicitud();
    await pedidosService.crearPedidoParque('MINI_KINDER', { clienteId: cliente.id, canal: 'WHATSAPP' });

    const { body: bandeja } = await conToken(ventas, 'get', '/ventas/pedidos');
    expect(bandeja.slice(0, 2).map((p) => [p.codigo, p.estado, p.precio_acordado, p.total_referencial])).toEqual([
      [primera, 'COTIZACION_SOLICITADA', null, null],
      [segunda, 'COTIZACION_SOLICITADA', null, null],
    ]);
    const { body: porCotizar } = await conToken(ventas, 'get', '/ventas/pedidos?estado=COTIZACION_SOLICITADA');
    expect(porCotizar.map((p) => p.codigo)).toEqual([primera, segunda]);
    expect((await conToken(ventas, 'get', '/ventas/resumen')).body.por_cotizar).toBe(2);
  });

  it('la ficha muestra lo que pidió el cliente, lo que mencionó y dónde se instala; todavía sin madera ni precio', async () => {
    const codigo = await nuevaSolicitud(
      cliente.id,
      { direccion: 'Av. Banzer 4to anillo', ubicacion: { lat: -17.7512, lng: -63.1789 } },
      { observaciones: 'El cliente mencionó: tajibo, motor.' },
    );
    const pedido = await ficha(codigo);
    expect(pedido).toMatchObject({
      estado: 'COTIZACION_SOLICITADA',
      estado_nombre: 'Cotización solicitada',
      producto: { nombre: 'Portón Corredizo', tipo_porton: 'CORREDIZO' },
      ancho_m: '4.00',
      alto_m: '2.20',
      madera: null,
      precio_m2: null,
      adicionales: [],
      total_exacto: '0.00',
      observaciones: 'El cliente mencionó: tajibo, motor.',
      diseno: null,
      instalacion: {
        direccion: 'Av. Banzer 4to anillo',
        ubicacion: { lat: '-17.751200', lng: '-63.178900', maps_url: 'https://www.google.com/maps/search/?api=1&query=-17.7512,-63.1789' },
      },
      cotizacion: null,
      valido_hasta: null,
    });
  });

  it('antes de la cotización no hay proforma, ni pagos, ni precio acordado, ni reunión, ni producción', async () => {
    const codigo = await nuevaSolicitud();
    const proforma = await conToken(ventas, 'get', `/pedidos/${codigo}/proforma`);
    expect(proforma.status).toBe(409);
    expect(proforma.body.error).toMatch(/todavía no tiene precio/);

    await expect(pagosService.registrar({ pedido: codigo, monto: 100, metodo: 'EFECTIVO' }, usuarioAdmin))
      .rejects.toMatchObject({ statusCode: 409 });
    const precio = await conToken(admin, 'patch', `/ventas/pedidos/${codigo}/precio`).send({ total_final: 20000, motivo: 'Descuento' });
    expect(precio.status).toBe(409);
    const reunion = await conToken(ventas, 'patch', `/ventas/pedidos/${codigo}/reunion`)
      .send({ fecha_reunion: new Date(Date.now() + 86_400_000).toISOString() });
    expect(reunion.status).toBe(409);
    expect((await conToken(admin, 'post', `/ventas/pedidos/${codigo}/iniciar-produccion`).send({ motivo: 'Cliente de confianza' })).status).toBe(409);
    expect((await ficha(codigo)).estado).toBe('COTIZACION_SOLICITADA');
  });

  it('solo Admin y Ventas envían la propuesta, completa y válida, sobre lo que se veía en la ficha', async () => {
    const codigo = await nuevaSolicitud();
    expect((await cotizar(codigo, {}, taller)).status).toBe(403);
    expect((await cotizar(codigo, { precio: 0 })).status).toBe(400);
    expect((await cotizar(codigo, { precio: 23500.555 })).status).toBe(400);
    expect((await cotizar(codigo, { nota: 'x'.repeat(1001) })).status).toBe(400);
    expect((await cotizar(codigo, { ancho_m: 25 })).status).toBe(400);
    const sinMadera = await cotizar(codigo, { madera_id: undefined });
    expect(sinMadera.status).toBe(400);
    expect(sinMadera.body.detalles).toEqual([{ campo: 'madera_id', mensaje: 'Elige la madera' }]);
    expect((await conToken(ventas, 'post', `/ventas/pedidos/${codigo}/cotizar`).send({ ...propuesta(), desde: undefined })).status).toBe(400);

    // El material debe tener precio para ese tipo de portón, y los accesorios ser compatibles con él.
    const soloBatiente = await crearMaderaConPrecios({ especie: 'Paquio', precios: { BATIENTE: 2600 } });
    const sinPrecio = await cotizar(codigo, { madera_id: soloBatiente });
    expect(sinPrecio.status).toBe(400);
    expect(sinPrecio.body.error).toBe('Paquio 1″ no está disponible para un portón corredizo.');
    const motor = await cotizar(codigo, { accesorios: ['MOTOR_BATIENTE'] });
    expect(motor.status).toBe(400);
    expect(motor.body.error).toBe('Motor para portón batiente no es compatible con un portón corredizo.');

    const cambio = await cotizar(codigo, { desde: { estado: 'COTIZADO' } });
    expect(cambio.status).toBe(409);
    expect(cambio.body.error).toMatch(/cambió mientras lo veías/);
    expect((await ficha(codigo)).estado).toBe('COTIZACION_SOLICITADA');
  });

  it('el diseño define el material: a uno de aluminio solo se le propone aluminio', async () => {
    const aluminio = await crearMaderaConPrecios({ especie: 'Aluminio', material: 'ALUMINIO', precios: { CORREDIZO: 3500 } });
    await db.query(
      `INSERT INTO disenos_porton (codigo, tipo_porton, nombre, material, fotos) VALUES
         ('CORREDIZO_ALU', 'CORREDIZO', 'Vertical de aluminio', 'ALUMINIO', ARRAY['portones/corredizo-vertical-aluminio-1.jpg'])`,
    );
    const codigo = await nuevaSolicitud(cliente.id, undefined, { diseno: 'CORREDIZO_ALU' });
    expect((await ficha(codigo)).diseno).toEqual({
      codigo: 'CORREDIZO_ALU', nombre: 'Vertical de aluminio', material: 'ALUMINIO', fotos: ['/portones/corredizo-vertical-aluminio-1.jpg'],
    });

    const enCedro = await cotizar(codigo, {});
    expect(enCedro.status).toBe(400);
    expect(enCedro.body.error).toBe('El diseño «Vertical de aluminio» es de aluminio: no se hace en Cedro 1″.');
    const enAluminio = await cotizar(codigo, { madera_id: aluminio, precio: 33000 });
    expect(enAluminio.status).toBe(200);
    expect(enAluminio.body.madera).toMatchObject({ nombre: 'Aluminio', material: 'ALUMINIO' });
    await esperarPendientes();
  });

  it('Ventas envía la propuesta: el pedido queda cotizado con su material y su precio, y el cliente recibe la proforma', async () => {
    await mensajeDelCliente(cliente.id); // escribió hace poco: la ventana de 24 h está abierta
    const codigo = await nuevaSolicitud();
    let res;
    const enviados = await enviadosA(cliente.wa_id, async () => {
      res = await cotizar(codigo, { nota: '  Incluye la instalación y la pintura.\nGarantía de 1 año.  ' });
    });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      estado: 'COTIZADO',
      madera: { id: cedro, nombre: 'Cedro 1″', requerida_m2: '9.6800' },
      adicionales: [{ codigo: 'MOTOR_CORREDIZO', precio: null }], // sin precio fijo: Ventas lo incluyó en su precio
      precio_m2: '2470.00',
      total_exacto: '21736.00', // el sugerido interno, con el material que eligió Ventas y sin el motor
      total_final: '23500.00',
      precio_acordado: false,
      cotizacion: { precio: '23500.00', nota: 'Incluye la instalación y la pintura.\nGarantía de 1 año.', por: 'Encargada de Ventas', en: expect.any(String) },
      valido_hasta: expect.any(String),
    });
    expect(res.body.historial.at(-1)).toMatchObject({
      estado_anterior: 'COTIZACION_SOLICITADA',
      estado_nuevo: 'COTIZADO',
      total_anterior: '0.00',
      total_nuevo: '23500.00',
      usuario: 'Encargada de Ventas',
      motivo: 'Cotización enviada al cliente: 23.500,00 Bs, en Cedro 1″. Detalle: Incluye la instalación y la pintura.\nGarantía de 1 año.',
    });

    // Primero la proforma en PDF y después la pregunta de la reunión con sus tres botones.
    expect(enviados).toHaveLength(2);
    const [proforma, pregunta] = enviados;
    expect(proforma.mensaje).toEqual({ type: 'document', document: { filename: `Proforma ${codigo}.pdf`, caption: `Proforma ${codigo}` } });
    expect(proforma.archivo.mime).toBe('application/pdf');
    expect(proforma.archivo.buffer.subarray(0, 4).toString()).toBe('%PDF');
    const texto = pregunta.mensaje.interactive.body.text;
    expect(texto).toContain(`¡Su cotización está lista! Pedido *${codigo}*:`);
    expect(texto).toContain('• Portón Corredizo de 4,00 × 2,20 m en Cedro 1″, con motor para portón corredizo');
    expect(texto).toContain('*Precio: 23.500,00 Bs*\nIncluye la instalación y la pintura.\nGarantía de 1 año.');
    expect(pregunta.mensaje.interactive.action.buttons.map((b) => [b.reply.title, b.reply.id])).toEqual([
      ['Sí, agendar', `/aceptar_cotizacion{"codigo_pedido":"${codigo}"}`],
      ['Tengo dudas', '/hablar_con_asesor'],
      ['Ahora no', '/negar'],
    ]);

    // Ya cotizado: no se vuelve a enviar, y la proforma se puede descargar desde el panel.
    expect((await cotizar(codigo, { precio: 24000 })).status).toBe(409);
    const pdf = await conToken(ventas, 'get', `/pedidos/${codigo}/proforma`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
  });

  it('Ventas puede corregir las medidas y proponer sin accesorios; un detalle largo va solo en la proforma', async () => {
    await mensajeDelCliente(cliente.id);
    const codigo = await nuevaSolicitud();
    const detalle = 'Incluye la instalación, la pintura y el traslado dentro de la ciudad. '.repeat(14).trim();
    let res;
    const enviados = await enviadosA(cliente.wa_id, async () => {
      res = await cotizar(codigo, { ancho_m: 4.5, alto_m: 2.4, accesorios: [], precio: 27000, nota: detalle });
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      ancho_m: '4.50', alto_m: '2.40', area_m2: '10.8000', adicionales: [], total_exacto: '26676.00', total_final: '27000.00',
      cotizacion: { nota: detalle },
    });
    const texto = enviados[1].mensaje.interactive.body.text;
    expect(texto.length).toBeLessThanOrEqual(1024);
    expect(texto).toContain('• Portón Corredizo de 4,50 × 2,40 m en Cedro 1″\n*Precio: 27.000,00 Bs*\nEl detalle de la propuesta está en la proforma.');
    expect(texto).toMatch(/¿Agendamos una reunión para acordar los detalles y la forma de pago\? La reunión no tiene costo\.$/);
  });

  it('si el cliente no escribió en 24 h, la cotización llega en la plantilla aprobada con «Ver proforma» y «Tengo dudas»', async () => {
    const otro = await crearCliente('59172222222', 'Ana Rojas');
    const codigo = await nuevaSolicitud(otro.id);
    const enviados = await enviadosA(otro.wa_id, async () => {
      expect((await cotizar(codigo, { nota: 'Incluye la instalación.' })).status).toBe(200);
    });

    expect(enviados).toHaveLength(1);
    const { mensaje, archivo } = enviados[0];
    expect(archivo).toBeNull();
    expect(mensaje.template.name).toBe('machobol_cotizacion_lista');
    const [cuerpo, ...botones] = mensaje.template.components;
    // La validez va antes que el detalle: si el detalle es largo, la plantilla lo recorta sin perderla.
    expect(cuerpo.parameters.map((p) => p.text)).toEqual([
      codigo,
      expect.stringMatching(/^Portón Corredizo de 4,00 × 2,20 m en Cedro 1″, con motor para portón corredizo\. Precio: 23\.500,00 Bs\. Válida hasta el \d{2}\/\d{2}\/\d{4}\. Incluye la instalación\.$/),
    ]);
    expect(botones).toEqual([
      { type: 'button', sub_type: 'quick_reply', index: '0', parameters: [{ type: 'payload', payload: `/ver_cotizacion{"codigo_pedido":"${codigo}"}` }] },
      { type: 'button', sub_type: 'quick_reply', index: '1', parameters: [{ type: 'payload', payload: '/hablar_con_asesor' }] },
    ]);
    expect(textoVisible(mensaje)).toMatch(new RegExp(`^Hola, le escribimos de MACHOBOL: la cotización de su pedido ${codigo} está lista\\.`));
  });

  it('después de la cotización sigue el flujo de siempre y la producción descuenta la madera que propuso Ventas', async () => {
    const codigo = await nuevaSolicitud();
    expect((await cotizar(codigo, {})).status).toBe(200);

    await ventasService.solicitarReunion(codigo, { wa_id: cliente.wa_id, preferencia: 'El viernes' });
    const acordado = await conToken(admin, 'patch', `/ventas/pedidos/${codigo}/precio`).send({ total_final: 24000, motivo: 'Se agregó un pasador' });
    expect(acordado.status).toBe(200);
    expect(acordado.body).toMatchObject({
      estado: 'REUNION_SOLICITADA', total_final: '24000.00', precio_acordado: true, cotizacion: { precio: '23500.00' },
    });

    await pagosService.registrar({ pedido: codigo, monto: 12000, metodo: 'EFECTIVO' }, usuarioAdmin);
    const { rows: [antes] } = await db.query('SELECT stock_actual_m2 FROM inventario_madera WHERE id = $1', [cedro]);
    const inicio = await conToken(admin, 'post', `/ventas/pedidos/${codigo}/iniciar-produccion`);
    expect(inicio.body).toMatchObject({ resultado: 'EN_PRODUCCION', pedido: { estado: 'EN_PRODUCCION', fase: { orden: 1 } } });
    const { rows: [despues] } = await db.query('SELECT stock_actual_m2 FROM inventario_madera WHERE id = $1', [cedro]);
    expect((Number(antes.stock_actual_m2) - Number(despues.stock_actual_m2)).toFixed(4)).toBe('9.6800');
  });

  it('el Admin puede anular una solicitud que todavía espera la cotización', async () => {
    const codigo = await nuevaSolicitud();
    const res = await conToken(admin, 'post', `/ventas/pedidos/${codigo}/anular`)
      .send({ motivo: 'El cliente compró en otro lado', desde: { estado: 'COTIZACION_SOLICITADA' } });
    expect(res.status).toBe(200);
    expect(res.body.estado).toBe('CANCELADO');
  });
});
