const request = require('supertest');
const app = require('../src/app');
const env = require('../src/config/env');
const avisos = require('../src/modules/avisos/avisos.service');
const graph = require('../src/modules/whatsapp/whatsapp.graph');
const { esperarPendientes } = require('../src/utils/segundoPlano');
const { db, describeConBD, reiniciarBD, tokenAdmin, crearCliente, fijarStockCedro, idCedro, crearMaderaConPrecios } = require('./helpers/bd');

afterAll(() => db.pool.end());

const SOLICITUD = {
  wa_id: '59171234567',
  tipo_porton: 'CORREDIZO',
  ancho_m: 4,
  alto_m: 2.2,
  accesorios: ['MOTOR_CORREDIZO'],
  fuera_ciudad: false,
};

describe('Autenticación servicio a servicio (X-Service-Token)', () => {
  it('rechaza con 401 las peticiones sin token o con un token incorrecto', async () => {
    expect((await request(app).get('/api/internal/catalogo')).status).toBe(401);
    const res = await request(app).get('/api/internal/catalogo').set('X-Service-Token', 'token-falso');
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Token de servicio inválido.');
  });
});

describeConBD('API interna para Rasa', () => {
  const interna = (metodo, ruta) => request(app)[metodo](`/api/internal${ruta}`).set('X-Service-Token', env.serviceToken);

  beforeAll(async () => {
    await reiniciarBD();
    await crearCliente(SOLICITUD.wa_id);
    await crearCliente('59179999999', 'Otro cliente');
    SOLICITUD.madera_id = await idCedro();
  });

  it('un JWT de usuario, incluso de Admin, no sirve como token de servicio', async () => {
    const res = await request(app).get('/api/internal/catalogo').set('Authorization', `Bearer ${await tokenAdmin()}`);
    expect(res.status).toBe(401);
  });

  it('GET /catalogo devuelve los portones con su precio por m² en cada madera, los parques y los accesorios', async () => {
    const res = await interna('get', '/catalogo');
    expect(res.status).toBe(200);
    const cedro = { madera_id: SOLICITUD.madera_id, madera: 'Cedro 1″' };
    const sinCatalogo = { codigo: null, linea: null, descripcion: null, precio_fijo: null, fotos: [] };
    const [portones, parques] = res.body.categorias;
    expect(portones).toEqual({
      nombre: 'Portones',
      productos: [
        { ...sinCatalogo, nombre: 'Portón Corredizo', tipo_porton: 'CORREDIZO', modo_precio: 'POR_M2', precios: [{ ...cedro, precio_m2: '2470.00' }] },
        { ...sinCatalogo, nombre: 'Portón Batiente', tipo_porton: 'BATIENTE', modo_precio: 'POR_M2', precios: [{ ...cedro, precio_m2: '2500.00' }] },
      ],
    });
    expect(parques.nombre).toBe('Parques infantiles');
    expect(parques.productos.map((p) => [p.codigo, p.precio_fijo])).toEqual([
      ['MINI_KINDER', '8000.00'],
      ['KINDER_ESPECIAL', '15000.00'],
      ['KINDER_MEDIANO', '25000.00'],
      ['KINDER_GRANDE', '45000.00'],
      ['ESTANDAR_MEDIANO', '20000.00'],
      ['ESTANDAR_GRANDE', '28000.00'],
      ['ESPECIAL_MEDIANO', '22000.00'],
      ['MUNICIPAL_MEDIANO', '58000.00'],
    ]);
    // Las fotos van con la dirección pública del panel: Meta las descarga para enviarlas por WhatsApp.
    expect(parques.productos[0]).toMatchObject({
      nombre: 'Parque Mini Kinder',
      linea: 'Gama Kinder',
      tipo_porton: null,
      modo_precio: 'FIJO',
      fotos: [1, 2, 3].map((n) => `${env.urlPublica}/parques/mini-kinder-${n}.jpg`),
    });
    expect(parques.productos[7]).toMatchObject({ descripcion: 'Con resbalines de plancha.', fotos: [] });
    expect(res.body.accesorios.map((a) => [a.codigo, a.precio])).toEqual([
      ['MOTOR_CORREDIZO', '1740.00'],
      ['MOTOR_BATIENTE', '2088.00'],
      ['PUERTA_INGRESO', '696.00'],
    ]);
  });

  it('POST /cotizaciones calcula el precio real y deja el pedido COTIZADO a nombre del cliente de WhatsApp', async () => {
    const res = await interna('post', '/cotizaciones').send({ ...SOLICITUD, accesorios: ['motor_corredizo', 'MOTOR_CORREDIZO'] });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      codigo: expect.stringMatching(/^MCH-\d{4}-0001$/),
      estado: 'COTIZADO',
      canal: 'WHATSAPP',
      cliente: { wa_id: SOLICITUD.wa_id },
      area_m2: '8.8000',
      subtotal_base: '21736.00',
      adicionales: [{ codigo: 'MOTOR_CORREDIZO', precio: '1740.00' }],
      total_exacto: '23476.00',
      total_final: '23476.00',
      madera: { nombre: 'Cedro 1″' },
    });
  });

  it('GET /maderas ofrece las maderas con precio para el tipo de portón y avisa si el stock alcanza', async () => {
    await fijarStockCedro(0);
    const tajibo = await crearMaderaConPrecios({ especie: 'tajibo', espesor: 30, stock: 659.4877, precios: { CORREDIZO: 2900 } });

    const res = await interna('get', '/maderas').query({ tipo_porton: 'CORREDIZO', ancho_m: 4, alto_m: 2.2 });
    expect(res.status).toBe(200);
    expect(res.body.map(({ id, nombre, precio_m2, stock_suficiente }) => ({ id, nombre, precio_m2, stock_suficiente }))).toEqual([
      { id: SOLICITUD.madera_id, nombre: 'Cedro 1″', precio_m2: '2470.00', stock_suficiente: false },
      { id: tajibo, nombre: 'Tajibo 30″', precio_m2: '2900.00', stock_suficiente: true },
    ]);
    expect((await interna('get', '/maderas').query({ tipo_porton: 'LEVADIZO' })).status).toBe(400);
  });

  it('POST /cotizaciones exige la madera', async () => {
    const { madera_id, ...sinMadera } = SOLICITUD;
    const res = await interna('post', '/cotizaciones').send(sinMadera);
    expect(res.status).toBe(400);
    expect(res.body.detalles).toEqual([{ campo: 'madera_id', mensaje: 'Elige la madera' }]);
  });

  it('POST /cotizaciones responde 404 si el wa_id no es de un cliente registrado', async () => {
    const res = await interna('post', '/cotizaciones').send({ ...SOLICITUD, wa_id: '59170000000' });
    expect(res.status).toBe(404);
  });

  it.each([
    ['un tipo de portón desconocido', { tipo_porton: 'LEVADIZO' }],
    ['más de 2 decimales en una medida', { alto_m: 2.205 }],
    ['una medida fuera del rango del cotizador', { ancho_m: 25 }],
    ['un wa_id que no es un número de WhatsApp', { wa_id: '+591 71234567' }],
    ['un accesorio que no existe', { accesorios: ['ALARMA'] }],
    ['el antiguo recargo de transporte (retirado) pedido como accesorio', { accesorios: ['TRANSPORTE_VIATICOS'] }],
    ['un motor incompatible con el tipo de portón', { accesorios: ['MOTOR_BATIENTE'] }],
  ])('POST /cotizaciones rechaza con 400 %s', async (_caso, cambio) => {
    const res = await interna('post', '/cotizaciones').send({ ...SOLICITUD, ...cambio });
    expect(res.status).toBe(400);
  });

  it('GET /negocio devuelve los datos que responde el bot, sin el número del encargado', async () => {
    const res = await interna('get', '/negocio');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      ciudad: 'Santa Cruz de la Sierra',
      maps_url: 'https://maps.app.goo.gl/ygjFbw5tswdSbFnv9',
      formas_pago: 'QR, efectivo, transferencia y cheque',
      anticipo_pct: '50.00',
    });
    expect(res.body.whatsapp_avisos).toBeUndefined();
  });

  it('POST /pedidos/:codigo/reunion: el cliente acepta la cotización y pide una reunión; solo con sus propios pedidos', async () => {
    const { body: pedido } = await interna('post', '/cotizaciones').send(SOLICITUD);
    expect((await interna('post', `/pedidos/${pedido.codigo}/reunion`).send({ wa_id: '59179999999' })).status).toBe(404);

    const res = await interna('post', `/pedidos/${pedido.codigo}/reunion`).send({ wa_id: SOLICITUD.wa_id, preferencia: 'El jueves por la tarde' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ codigo: pedido.codigo, estado: 'REUNION_SOLICITADA', nueva: true });
    const otraVez = await interna('post', `/pedidos/${pedido.codigo}/reunion`).send({ wa_id: SOLICITUD.wa_id, preferencia: 'Mejor el viernes' });
    expect(otraVez.body.nueva).toBe(false);
  });

  it('GET /pedidos/estado: estado, fase y saldo de los pedidos del cliente que conversa', async () => {
    const { body: pedido } = await interna('post', '/cotizaciones').send(SOLICITUD);
    const res = await interna('get', `/pedidos/estado?wa_id=${SOLICITUD.wa_id}&codigo=${pedido.codigo}`);
    expect(res.status).toBe(200);
    expect(res.body.pedidos).toEqual([expect.objectContaining({
      codigo: pedido.codigo, estado: 'COTIZADO', fase: null, precio: pedido.total_final, pagado: '0.00', saldo: pedido.total_final,
    })]);
    const ajeno = await interna('get', `/pedidos/estado?wa_id=59179999999&codigo=${pedido.codigo}`);
    expect(ajeno.body.pedidos).toEqual([]);
  });

  it('POST /asesor avisa al encargado con los datos del cliente, su consulta y su último pedido (sin repetir el aviso)', async () => {
    await db.query("UPDATE configuracion_negocio SET whatsapp_avisos = '59170000999'");
    avisos.olvidarAvisos();
    const espia = jest.spyOn(graph, 'enviar');
    try {
      const pedir = (cuerpo) => interna('post', '/asesor').send(cuerpo);
      expect((await pedir({ wa_id: SOLICITUD.wa_id, motivo: 'me gustaría cotizar un parque' })).body).toEqual({ avisado: true });
      expect((await pedir({ wa_id: SOLICITUD.wa_id, motivo: 'me gustaría cotizar un parque' })).body).toEqual({ avisado: false });
      expect((await pedir({ wa_id: '59170000123' })).status).toBe(404);
      expect((await pedir({ wa_id: 'abc' })).status).toBe(400);
      await esperarPendientes();

      const avisosEnviados = espia.mock.calls.filter(([numero]) => numero === '59170000999');
      expect(avisosEnviados).toHaveLength(1);
      const [titulo, detalle] = avisosEnviados[0][1].template.components[0].parameters.map((p) => p.text);
      expect(titulo).toBe('🙋 Un cliente pide hablar con un asesor');
      expect(detalle).toMatch(
        /^Juan Pérez \(\+591 71234567\) · Consulta: «me gustaría cotizar un parque» · Último pedido MCH-\d{4}-\d{4} \([^)]+\): Portón Corredizo de 4,00 × 2,20 m en Cedro 1″, con motor/,
      );
    } finally {
      espia.mockRestore();
      await db.query('UPDATE configuracion_negocio SET whatsapp_avisos = NULL');
    }
  });

  it('POST /no-entendidos registra la frase, las intenciones más probables y el formulario activo', async () => {
    const intenciones = [{ intencion: 'consultar_parques', confianza: 0.3121 }, { intencion: 'consultar_productos', confianza: 0.2876 }];
    const res = await interna('post', '/no-entendidos').send({
      wa_id: SOLICITUD.wa_id, texto: '  tienen juegos pa la escuela ', intenciones, formulario: 'formulario_cotizacion',
    });
    expect(res.status).toBe(201);
    const { rows: [fila] } = await db.query(
      'SELECT n.texto, n.intenciones, n.formulario, c.wa_id FROM mensajes_no_entendidos n JOIN clientes c ON c.id = n.cliente_id WHERE n.id = $1',
      [res.body.id],
    );
    expect(fila).toEqual({ texto: 'tienen juegos pa la escuela', intenciones, formulario: 'formulario_cotizacion', wa_id: SOLICITUD.wa_id });

    // Sin intenciones ni formulario también se registra (p. ej. si el modelo no devolvió ranking).
    expect((await interna('post', '/no-entendidos').send({ wa_id: SOLICITUD.wa_id, texto: 'xyz' })).status).toBe(201);
  });

  it.each([
    ['un cliente que no está registrado', { wa_id: '59170000000', texto: 'hola' }, 404],
    ['un mensaje vacío', { wa_id: '59171234567', texto: '   ' }, 400],
    ['más de 3 intenciones', { wa_id: '59171234567', texto: 'x', intenciones: Array(4).fill({ intencion: 'saludar', confianza: 0.1 }) }, 400],
    ['una confianza fuera de 0 a 1', { wa_id: '59171234567', texto: 'x', intenciones: [{ intencion: 'saludar', confianza: 1.5 }] }, 400],
  ])('POST /no-entendidos rechaza %s', async (_caso, cuerpo, status) => {
    expect((await interna('post', '/no-entendidos').send(cuerpo)).status).toBe(status);
  });

  it('POST /no-entendidos exige el token de servicio', async () => {
    expect((await request(app).post('/api/internal/no-entendidos').send({ wa_id: SOLICITUD.wa_id, texto: 'hola' })).status).toBe(401);
  });
});
