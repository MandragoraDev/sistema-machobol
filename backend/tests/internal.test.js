const request = require('supertest');
const app = require('../src/app');
const env = require('../src/config/env');
const avisos = require('../src/modules/avisos/avisos.service');
const graph = require('../src/modules/whatsapp/whatsapp.graph');
const { esperarPendientes } = require('../src/utils/segundoPlano');
const { db, describeConBD, reiniciarBD, tokenAdmin, crearCliente, fijarStockCedro, idCedro, crearMaderaConPrecios } = require('./helpers/bd');

afterAll(() => db.pool.end());

// Solicitud de cotización de un portón (el precio lo envía Ventas).
const SOLICITUD = {
  wa_id: '59171234567',
  tipo_porton: 'CORREDIZO',
  ancho_m: 4,
  alto_m: 2.2,
  accesorios: ['MOTOR_CORREDIZO'],
  direccion: 'Barrio Equipetrol, calle 7 Este #12',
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

  it('GET /catalogo devuelve los portones con sus maderas (sin precios), los parques con el suyo, los diseños y los accesorios', async () => {
    const res = await interna('get', '/catalogo');
    expect(res.status).toBe(200);
    const cedro = { madera_id: SOLICITUD.madera_id, madera: 'Cedro 1″' };
    const sinCatalogo = { codigo: null, linea: null, descripcion: null, precio_fijo: null, fotos: [] };
    const [portones, parques] = res.body.categorias;
    // El precio de un portón lo envía Ventas (2026-12-22): el bot no recibe precios por m² ni de accesorios.
    expect(portones).toEqual({
      nombre: 'Portones',
      productos: [
        { ...sinCatalogo, nombre: 'Portón Corredizo', tipo_porton: 'CORREDIZO', modo_precio: 'POR_M2', maderas: [cedro] },
        { ...sinCatalogo, nombre: 'Portón Batiente', tipo_porton: 'BATIENTE', modo_precio: 'POR_M2', maderas: [cedro] },
      ],
    });
    expect(res.body.disenos).toEqual([]);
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
    expect(parques.productos[7]).toMatchObject({
      descripcion: 'Con resbalines de plancha.',
      fotos: [1, 2, 3].map((n) => `${env.urlPublica}/parques/municipal-mediano-${n}.jpg`),
    });
    expect(res.body.accesorios).toEqual([
      { codigo: 'MOTOR_CORREDIZO', nombre: 'Motor para portón corredizo', tipo_adicional: 'ACCESORIO', tipo_porton_compatible: 'CORREDIZO' },
      { codigo: 'MOTOR_BATIENTE', nombre: 'Motor para portón batiente', tipo_adicional: 'ACCESORIO', tipo_porton_compatible: 'BATIENTE' },
      { codigo: 'PUERTA_INGRESO', nombre: 'Puerta de ingreso peatonal', tipo_adicional: 'ACCESORIO', tipo_porton_compatible: null },
    ]);
  });

  it('POST /solicitudes-porton deja la solicitud para Ventas con el precio sugerido interno, sin devolverle precios al bot', async () => {
    await db.query("UPDATE configuracion_negocio SET whatsapp_avisos = '59170000999'");
    avisos.olvidarAvisos();
    const espia = jest.spyOn(graph, 'enviar');
    try {
      const res = await interna('post', '/solicitudes-porton').send({
        ...SOLICITUD, accesorios: ['motor_corredizo', 'MOTOR_CORREDIZO'], ubicacion: { lat: -17.7633, lng: -63.1955 },
      });
      expect(res.status).toBe(201);
      expect(res.body).toEqual({
        codigo: expect.stringMatching(/^MCH-\d{4}-0001$/), estado: 'COTIZACION_SOLICITADA', estado_nombre: 'Cotización solicitada',
      });

      // El cotizador calcula igual el precio por m²: queda como precio sugerido para Ventas, con la madera a descontar.
      const { rows: [pedido] } = await db.query(
        `SELECT p.canal, p.area_m2, p.total_exacto, p.total_final, p.precio_cotizado, p.direccion_instalacion,
                p.ubicacion_lat, p.ubicacion_lng, p.madera_requerida_m2 > 0 AS descontara, p.fuera_ciudad, h.motivo
         FROM pedidos p JOIN historial_pedido h ON h.pedido_id = p.id WHERE p.codigo = $1`,
        [res.body.codigo],
      );
      expect(pedido).toEqual({
        canal: 'WHATSAPP',
        area_m2: '8.8000',
        total_exacto: '23476.00',
        total_final: '23476.00',
        precio_cotizado: null,
        direccion_instalacion: SOLICITUD.direccion,
        ubicacion_lat: '-17.763300',
        ubicacion_lng: '-63.195500',
        descontara: true,
        fuera_ciudad: false,
        motivo: 'Cotización de portón solicitada por WhatsApp: espera el precio de Ventas',
      });

      // La encargada recibe la solicitud con el enlace de Google Maps y el precio sugerido.
      await esperarPendientes();
      const avisosEnviados = espia.mock.calls.filter(([numero]) => numero === '59170000999');
      expect(avisosEnviados).toHaveLength(1);
      const [titulo, detalle] = avisosEnviados[0][1].template.components[0].parameters.map((p) => p.text);
      expect(titulo).toBe('🧾 Nueva solicitud de cotización de portón');
      expect(detalle).toBe(
        `Pedido ${res.body.codigo} · Juan Pérez (+591 71234567) · Portón Corredizo de 4,00 × 2,20 m en Cedro 1″, con motor `
          + 'para portón corredizo (medidas referenciales) · Dirección: Barrio Equipetrol, calle 7 Este #12 · Ubicación: '
          + 'https://www.google.com/maps/search/?api=1&query=-17.7633,-63.1955 · Precio sugerido (interno): 23.476,00 Bs. '
          + 'Envíale la cotización desde Ventas, en el panel, antes de 24 horas.',
      );
    } finally {
      espia.mockRestore();
      await db.query('UPDATE configuracion_negocio SET whatsapp_avisos = NULL');
    }
  });

  it('POST /solicitudes-porton guarda el diseño elegido del catálogo, que el bot recibe con sus fotos', async () => {
    await db.query(
      `INSERT INTO disenos_porton (codigo, tipo_porton, nombre, fotos, activo) VALUES
         ('CORREDIZO_CLASICO', 'CORREDIZO', 'Clásico', ARRAY['portones/corredizo-clasico-1.jpg'], true),
         ('BATIENTE_COLONIAL', 'BATIENTE', 'Colonial', '{}', true),
         ('CORREDIZO_VIEJO', 'CORREDIZO', 'Retirado', '{}', false)`,
    );
    const { body: catalogo } = await interna('get', '/catalogo');
    expect(catalogo.disenos).toEqual([
      {
        codigo: 'CORREDIZO_CLASICO', tipo_porton: 'CORREDIZO', nombre: 'Clásico', descripcion: null, material: null,
        fotos: [`${env.urlPublica}/portones/corredizo-clasico-1.jpg`],
      },
      { codigo: 'BATIENTE_COLONIAL', tipo_porton: 'BATIENTE', nombre: 'Colonial', descripcion: null, material: null, fotos: [] },
    ]);

    const res = await interna('post', '/solicitudes-porton').send({ ...SOLICITUD, diseno: 'corredizo_clasico' });
    expect(res.status).toBe(201);
    const { rows: [pedido] } = await db.query(
      'SELECT d.codigo FROM pedidos p JOIN disenos_porton d ON d.id = p.diseno_id WHERE p.codigo = $1',
      [res.body.codigo],
    );
    expect(pedido.codigo).toBe('CORREDIZO_CLASICO');

    // Un diseño de otro tipo de portón, o que ya no se ofrece, no se acepta.
    expect((await interna('post', '/solicitudes-porton').send({ ...SOLICITUD, diseno: 'BATIENTE_COLONIAL' })).status).toBe(400);
    expect((await interna('post', '/solicitudes-porton').send({ ...SOLICITUD, diseno: 'CORREDIZO_VIEJO' })).status).toBe(400);
  });

  it('POST /solicitudes-porton acepta solo la ubicación de WhatsApp, pero exige la ubicación o la dirección', async () => {
    const { direccion, ...sinDireccion } = SOLICITUD;
    const conUbicacion = await interna('post', '/solicitudes-porton').send({ ...sinDireccion, ubicacion: { lat: -17.8, lng: -63.2 } });
    expect(conUbicacion.status).toBe(201);

    const sinLugar = await interna('post', '/solicitudes-porton').send(sinDireccion);
    expect(sinLugar.status).toBe(400);
    expect(sinLugar.body.detalles).toEqual([{ campo: 'direccion', mensaje: 'Falta la ubicación o la dirección de la instalación' }]);
  });

  it('POST /solicitudes-porton exige la madera', async () => {
    const { madera_id, ...sinMadera } = SOLICITUD;
    const res = await interna('post', '/solicitudes-porton').send(sinMadera);
    expect(res.status).toBe(400);
    expect(res.body.detalles).toEqual([{ campo: 'madera_id', mensaje: 'Elige la madera' }]);
  });

  it('POST /solicitudes-porton responde 404 si el wa_id no es de un cliente registrado', async () => {
    const res = await interna('post', '/solicitudes-porton').send({ ...SOLICITUD, wa_id: '59170000000' });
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
    ['una ubicación fuera de rango', { ubicacion: { lat: -100, lng: -63.2 } }],
    ['una dirección demasiado corta', { direccion: 'ab' }],
    ['un código de diseño inválido', { diseno: 'clásico moderno' }],
  ])('POST /solicitudes-porton rechaza con 400 %s', async (_caso, cambio) => {
    const res = await interna('post', '/solicitudes-porton').send({ ...SOLICITUD, ...cambio });
    expect(res.status).toBe(400);
  });

  it('el bot ya no cotiza portones con precio: POST /cotizaciones no existe', async () => {
    expect((await interna('post', '/cotizaciones').send(SOLICITUD)).status).toBe(404);
  });

  it('GET /maderas ofrece solo los nombres de las maderas del tipo de portón: ni precios ni stock', async () => {
    await fijarStockCedro(0);
    const tajibo = await crearMaderaConPrecios({ especie: 'tajibo', espesor: 30, stock: 659.4877, precios: { CORREDIZO: 2900 } });
    const tajiboGrueso = await crearMaderaConPrecios({ especie: 'tajibo', espesor: 40, precios: { CORREDIZO: 3100 } });

    const res = await interna('get', '/maderas').query({ tipo_porton: 'CORREDIZO', ancho_m: 4, alto_m: 2.2 });
    expect(res.status).toBe(200);
    // El espesor solo se nombra si la especie se repite.
    expect(res.body.map((m) => [m.id, m.nombre])).toEqual([
      [SOLICITUD.madera_id, 'Cedro'], [tajibo, 'Tajibo 30″'], [tajiboGrueso, 'Tajibo 40″'],
    ]);
    // El precio lo envía Ventas y el stock es información interna (aunque el Cedro esté agotado, se ofrece igual).
    for (const madera of res.body) {
      expect(Object.keys(madera).sort()).toEqual(['especie', 'espesor_pulg', 'id', 'material', 'nombre']);
    }
    expect((await interna('get', '/maderas').query({ tipo_porton: 'LEVADIZO' })).status).toBe(400);
    await db.query('DELETE FROM precios_porton WHERE madera_id IN ($1, $2)', [tajibo, tajiboGrueso]);
  });

  it('el diseño define el material: uno de aluminio solo se hace en aluminio y uno de madera, en madera', async () => {
    const aluminio = await crearMaderaConPrecios({ especie: 'Aluminio', material: 'ALUMINIO', precios: { CORREDIZO: 3500 } });
    await db.query(
      `INSERT INTO disenos_porton (codigo, tipo_porton, nombre, material) VALUES
         ('CORREDIZO_ALU', 'CORREDIZO', 'Vertical de aluminio', 'ALUMINIO'),
         ('CORREDIZO_RUSTICO', 'CORREDIZO', 'Rústico', 'MADERA')`,
    );
    const materiales = async (diseno) => (await interna('get', '/maderas').query({ tipo_porton: 'CORREDIZO', diseno })).body;

    expect(await materiales('CORREDIZO_ALU')).toEqual([
      { id: aluminio, nombre: 'Aluminio', especie: 'Aluminio', espesor_pulg: '1.00', material: 'ALUMINIO' },
    ]);
    expect((await materiales('corredizo_rustico')).map((m) => m.nombre)).toEqual(['Cedro']);
    expect((await materiales(undefined)).map((m) => m.nombre)).toEqual(['Aluminio', 'Cedro']); // «Otro diseño»
    expect((await interna('get', '/maderas').query({ tipo_porton: 'BATIENTE', diseno: 'CORREDIZO_ALU' })).status).toBe(404);

    // La solicitud también lo exige: el diseño de aluminio no se hace en cedro.
    const enCedro = await interna('post', '/solicitudes-porton').send({ ...SOLICITUD, diseno: 'CORREDIZO_ALU' });
    expect(enCedro.status).toBe(400);
    expect(enCedro.body.error).toBe('El diseño «Vertical de aluminio» es de aluminio: no se hace en Cedro 1″.');
    const enAluminio = await interna('post', '/solicitudes-porton').send({ ...SOLICITUD, diseno: 'CORREDIZO_ALU', madera_id: aluminio });
    expect(enAluminio.status).toBe(201);
    await esperarPendientes();

    // El aluminio va sin espesor en el pedido y en la proforma no dice «de madera».
    const { body: pedido } = await request(app)
      .get(`/api/pedidos/${enAluminio.body.codigo}`)
      .set('Authorization', `Bearer ${await tokenAdmin()}`);
    expect(pedido.madera).toMatchObject({ nombre: 'Aluminio', material: 'ALUMINIO' });
    await db.query('DELETE FROM precios_porton WHERE madera_id = $1', [aluminio]);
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
    const { body: pedido } = await interna('post', '/cotizaciones/parque').send({ wa_id: SOLICITUD.wa_id, parque: 'MINI_KINDER' });
    expect((await interna('post', `/pedidos/${pedido.codigo}/reunion`).send({ wa_id: '59179999999' })).status).toBe(404);
    // Un portón que todavía espera el precio de Ventas no tiene cotización que aceptar.
    const { body: solicitud } = await interna('post', '/solicitudes-porton').send(SOLICITUD);
    expect((await interna('post', `/pedidos/${solicitud.codigo}/reunion`).send({ wa_id: SOLICITUD.wa_id })).status).toBe(409);

    const res = await interna('post', `/pedidos/${pedido.codigo}/reunion`).send({ wa_id: SOLICITUD.wa_id, preferencia: 'El jueves por la tarde' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ codigo: pedido.codigo, estado: 'REUNION_SOLICITADA', nueva: true });
    const otraVez = await interna('post', `/pedidos/${pedido.codigo}/reunion`).send({ wa_id: SOLICITUD.wa_id, preferencia: 'Mejor el viernes' });
    expect(otraVez.body.nueva).toBe(false);
  });

  it('GET /pedidos/estado: estado, fase y saldo de los pedidos del cliente; sin precio el portón que espera a Ventas', async () => {
    const { body: parque } = await interna('post', '/cotizaciones/parque').send({ wa_id: SOLICITUD.wa_id, parque: 'MINI_KINDER' });
    const { body: solicitud } = await interna('post', '/solicitudes-porton').send(SOLICITUD);
    const res = await interna('get', `/pedidos/estado?wa_id=${SOLICITUD.wa_id}`);
    expect(res.status).toBe(200);
    expect(res.body.pedidos.slice(0, 2)).toEqual([
      expect.objectContaining({ codigo: solicitud.codigo, estado: 'COTIZACION_SOLICITADA', precio: null, pagado: '0.00', saldo: null }),
      expect.objectContaining({ codigo: parque.codigo, estado: 'COTIZADO', fase: null, precio: '8000.00', pagado: '0.00', saldo: '8000.00' }),
    ]);
    const ajeno = await interna('get', `/pedidos/estado?wa_id=59179999999&codigo=${parque.codigo}`);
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
      // El último pedido es un portón que espera el precio: el aviso (al personal) muestra el sugerido, como tal.
      expect(detalle).toMatch(
        /^Juan Pérez \(\+591 71234567\) · Consulta: «me gustaría cotizar un parque» · Último pedido MCH-\d{4}-\d{4} \(Cotización solicitada\): Portón Corredizo de 4,00 × 2,20 m en Cedro 1″, con motor para portón corredizo, por cotizar \(sugerido 23\.476,00 Bs\)\.$/,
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
