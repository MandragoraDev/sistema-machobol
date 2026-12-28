const pedidosService = require('../src/modules/pedidos/pedidos.service');
const pagosService = require('../src/modules/pagos/pagos.service');
const ventasService = require('../src/modules/ventas/ventas.service');
const {
  calcular, generarInforme, generarCsvFallas, revisarTrazabilidad, estadisticas,
} = require('../src/modules/indicadores/indicadores.service');
const { db, describeConBD, reiniciarBD, crearCliente, fijarStockCedro, idCedro } = require('./helpers/bd');

afterAll(() => db.pool.end());

describe('Revisión de la trazabilidad de un pedido', () => {
  const alta = { estado_anterior: null, estado_nuevo: 'COTIZADO', fase_anterior: null, fase_nueva: null };
  const paso = (estado_anterior, fase_anterior, estado_nuevo, fase_nueva) => ({ estado_anterior, fase_anterior, estado_nuevo, fase_nueva });

  it('acepta un historial completo: alta, venta, producción de a un paso, cambio de precio y retroceso', () => {
    const historial = [
      alta,
      paso('COTIZADO', null, 'REUNION_SOLICITADA', null),
      paso('REUNION_SOLICITADA', null, 'REUNION_SOLICITADA', null), // cambio de precio: mismo estado
      paso('REUNION_SOLICITADA', null, 'EN_PRODUCCION', 1),
      paso('EN_PRODUCCION', 1, 'EN_PRODUCCION', 2),
      paso('EN_PRODUCCION', 2, 'EN_PRODUCCION', 1),
    ];
    expect(revisarTrazabilidad({ estado: 'EN_PRODUCCION', fase: 1, historial })).toBeNull();
  });

  it.each([
    ['sin historial', { estado: 'COTIZADO', fase: null, historial: [] }, 'no tiene registros en el historial'],
    ['sin el alta', { estado: 'REUNION_SOLICITADA', fase: null, historial: [paso('COTIZADO', null, 'REUNION_SOLICITADA', null)] }, 'falta el registro de alta'],
    ['con un cambio sin registrar', {
      estado: 'EN_PRODUCCION', fase: 1, historial: [alta, paso('REUNION_AGENDADA', null, 'EN_PRODUCCION', 1)],
    }, 'falta un registro entre COTIZADO'],
    ['con un salto de fase', {
      estado: 'EN_PRODUCCION', fase: 3, historial: [alta, paso('COTIZADO', null, 'EN_PRODUCCION', 1), paso('EN_PRODUCCION', 1, 'EN_PRODUCCION', 3)],
    }, 'salto de la fase 1 a la 3'],
    ['si entra a producción en otra fase que la 1', {
      estado: 'EN_PRODUCCION', fase: 2, historial: [alta, paso('COTIZADO', null, 'EN_PRODUCCION', 2)],
    }, 'entró a producción en la fase 2'],
    ['si el estado actual no es el del último registro', { estado: 'REUNION_AGENDADA', fase: null, historial: [alta] }, 'no coincide con el último registro'],
  ])('rechaza un historial %s', (_caso, pedido, motivo) => {
    expect(revisarTrazabilidad(pedido)).toContain(motivo);
  });
});

describe('Estadísticas', () => {
  it('promedio, mediana y p95 con interpolación lineal (como percentile_cont)', () => {
    expect(estadisticas([10, 2, 3, 1, 2])).toEqual({ n: 5, promedio: 3.6, mediana: 2, p95: expect.closeTo(8.6, 10), minimo: 1, maximo: 10 });
    expect(estadisticas([])).toMatchObject({ n: 0, promedio: null, mediana: null, p95: null });
  });
});

describeConBD('Indicadores de la tesis (npm run indicadores)', () => {
  const RANGO = { desde: '2026-01-01', hasta: '2099-12-31' };
  let usuarioAdmin;
  let a;
  let b;
  const codigos = {};
  let mensajes = 0;

  async function mensaje(cliente, direccion, hora, contenido) {
    mensajes += 1;
    await db.query(
      'INSERT INTO mensajes_whatsapp (wa_message_id, cliente_id, direccion, contenido, creado_en) VALUES ($1, $2, $3, $4, $5)',
      [`wamid.ind.${mensajes}`, cliente.id, direccion, contenido, `2026-11-20T${hora}-04:00`],
    );
  }
  const texto = (body) => ({ type: 'text', text: { body } });

  beforeAll(async () => {
    await reiniciarBD();
    usuarioAdmin = (await db.query("SELECT id, nombre, rol FROM usuarios WHERE rol = 'ADMIN' LIMIT 1")).rows[0];
    a = await crearCliente('59171111111', 'Ana');
    b = await crearCliente('59172222222', 'Beto');
    const cedro = await idCedro();
    const porton = { tipo_porton: 'CORREDIZO', madera_id: cedro, ancho_m: 4, alto_m: 2.2, accesorios: [], fuera_ciudad: false };

    // Ana: una conversación a las 9:40 y otra a las 10:00 (20 min después, otra persona con el mismo celular) que
    // termina en un pedido con proforma.
    await mensaje(a, 'IN', '09:40:00', texto('hola'));
    await mensaje(a, 'OUT', '09:40:02', texto('¡Hola! Soy el asistente virtual'));
    await mensaje(a, 'IN', '10:00:00', texto('quiero un portón'));
    await mensaje(a, 'OUT', '10:00:03', texto('¿Qué tipo de portón necesita?'));
    await mensaje(a, 'IN', '10:01:00', texto('xyzzy blorp'));
    await mensaje(a, 'OUT', '10:01:02', { type: 'interactive', interactive: { type: 'button', body: { text: 'Disculpe, no le entendí. Puedo cotizarle un portón…' } } });
    // Lo que registra el servidor de acciones al no entender (migración 11).
    await db.query(
      `INSERT INTO mensajes_no_entendidos (cliente_id, texto, intenciones, formulario, creado_en)
       VALUES ($1, 'xyzzy blorp', $2, 'formulario_cotizacion', '2026-11-20T10:01:01-04:00')`,
      [a.id, JSON.stringify([{ intencion: 'informar_medidas', confianza: 0.31 }, { intencion: 'saludar', confianza: 0.2 }, { intencion: 'negar', confianza: 0.1 }])],
    );
    codigos.p1 = (await pedidosService.crearPedido(porton, { clienteId: a.id, canal: 'WHATSAPP' })).codigo;
    await db.query("UPDATE pedidos SET creado_en = '2026-11-20T10:05:00-04:00' WHERE codigo = $1", [codigos.p1]);
    await mensaje(a, 'OUT', '10:05:04', { type: 'document', document: { filename: `Proforma ${codigos.p1}.pdf` } });
    // Un mensaje que solo recibió una plantilla: no cuenta como respondido.
    await mensaje(a, 'IN', '10:10:00', texto('gracias'));
    await mensaje(a, 'OUT', '10:10:05', { type: 'template', template: { name: 'machobol_aviso_cliente' } });

    // Beto: una conversación (10 min entre sus mensajes); la segunda respuesta es la del asistente caído. Su parque no
    // llegó a tener proforma.
    await mensaje(b, 'IN', '11:00:00', texto('cuánto cuesta'));
    await mensaje(b, 'OUT', '11:00:10', texto('Fabricamos en madera:'));
    await mensaje(b, 'IN', '11:10:00', texto('hola?'));
    await mensaje(b, 'OUT', '11:10:01', texto('Disculpe, en este momento no puedo responderle. Ya avisé a un asesor'));
    codigos.p2 = (await pedidosService.crearPedidoParque('MINI_KINDER', { clienteId: b.id, canal: 'WHATSAPP' })).codigo;
    await db.query("UPDATE pedidos SET creado_en = '2026-11-20T11:11:00-04:00' WHERE codigo = $1", [codigos.p2]);
    // Beto también pidió un portón (sin precio en el bot): Ventas le envió su propuesta a las 12:00, 1 h después del
    // inicio de su conversación. Si estaba fuera de las 24 h, la proforma sale recién cuando él toca «Ver proforma».
    codigos.p6 = (await pedidosService.crearSolicitudPorton(
      { ...porton, direccion: 'Barrio Hamacas, calle 5' },
      { clienteId: b.id, canal: 'WHATSAPP' },
    )).codigo;
    await db.query("UPDATE pedidos SET creado_en = '2026-11-20T11:12:00-04:00' WHERE codigo = $1", [codigos.p6]);
    await db.query(
      `UPDATE pedidos SET precio_cotizado = 22000, total_final = 22000, cotizado_en = '2026-11-20T12:00:00-04:00',
         madera_id = (SELECT id FROM inventario_madera WHERE especie = 'Cedro'), precio_m2_aplicado = 2470,
         estado_id = (SELECT id FROM estados_pedido WHERE codigo = 'COTIZADO')
       WHERE codigo = $1`,
      [codigos.p6],
    );

    // Producción: p3 entra directo; p4 queda sin madera (quiebre) y entra al reponerla; p5 se rompe a propósito.
    await fijarStockCedro(100);
    codigos.p3 = (await pedidosService.crearPedido(porton, { clienteId: a.id, canal: 'PANEL' })).codigo;
    await pagosService.registrar({ pedido: codigos.p3, monto: 10868, metodo: 'EFECTIVO' }, usuarioAdmin);
    await ventasService.iniciarProduccion(codigos.p3, usuarioAdmin);
    codigos.p4 = (await pedidosService.crearPedido(porton, { clienteId: b.id, canal: 'PANEL' })).codigo;
    await fijarStockCedro(1);
    await ventasService.iniciarProduccion(codigos.p4, usuarioAdmin, { motivo: 'Anticipo acordado en la reunión' });
    await fijarStockCedro(100);
    await ventasService.iniciarProduccion(codigos.p4, usuarioAdmin);
    codigos.p5 = (await pedidosService.crearPedido(porton, { clienteId: a.id, canal: 'PANEL' })).codigo;
    await ventasService.iniciarProduccion(codigos.p5, usuarioAdmin, { motivo: 'Anticipo acordado en la reunión' });
    // Un cambio de fase sin pasar por el trigger del historial (solo posible con acceso directo a la base).
    await db.query('ALTER TABLE pedidos DISABLE TRIGGER trg_pedidos_historial');
    await db.query('UPDATE pedidos SET fase_actual_id = (SELECT id FROM fases_produccion WHERE orden = 3) WHERE codigo = $1', [codigos.p5]);
    await db.query('ALTER TABLE pedidos ENABLE TRIGGER trg_pedidos_historial');
  });

  const calcularEnLectura = (rango = RANGO) => db.withReadOnlyTransaction((client) => calcular(client, rango));

  it('I2 (Tabla 3): de cada mensaje del cliente a la siguiente respuesta, sin contar las plantillas', async () => {
    const { respuesta } = await calcularEnLectura();
    // 2 s, 3 s, 2 s (Ana), 10 s y 1 s (Beto); "gracias" solo recibió una plantilla: sin respuesta.
    expect(respuesta).toMatchObject({ n: 5, promedio: 3.6, mediana: 2, minimo: 1, maximo: 10, mensajes: 6, sin_respuesta: 1 });
    expect(respuesta.p95).toBeCloseTo(8.6, 10);
  });

  it('I1 (Tabla 4): desde el inicio de la conversación hasta la proforma, o hasta la cotización de Ventas en un portón', async () => {
    const { cotizacion } = await calcularEnLectura();
    // La conversación de Ana empezó a las 10:00 (la de las 9:40 es otra: pasaron 20 min) y la proforma salió a las
    // 10:05:04: 304 s. La de Beto empezó a las 11:00 y Ventas le cotizó el portón a las 12:00: 3600 s. Su parque no tuvo proforma.
    expect(cotizacion).toMatchObject({ n: 2, mediana: 1952, minimo: 304, maximo: 3600, pedidos: 3, sin_proforma: 1, por_ventas: 1 });
  });

  it('I2 (Tabla 4): quiebres de stock entre los pedidos que intentaron iniciar la producción', async () => {
    const { quiebres } = await calcularEnLectura();
    expect(quiebres).toMatchObject({ intentos: 3, quiebres: 1, pedidos: [codigos.p4] });
    expect(quiebres.porcentaje).toBeCloseTo(33.33, 2);
  });

  it('I3 (Tabla 4): pedidos con trazabilidad completa; detecta un cambio que no pasó por el historial', async () => {
    const { trazabilidad } = await calcularEnLectura();
    expect(trazabilidad).toMatchObject({ pedidos: 6, completos: 5 });
    expect(trazabilidad.porcentaje).toBeCloseTo(83.33, 2);
    expect(trazabilidad.incompletos).toEqual([
      { codigo: codigos.p5, motivo: 'su estado actual (EN_PRODUCCION, fase 3) no coincide con el último registro (EN_PRODUCCION, fase 1)' },
    ]);
  });

  it('datos de contexto: conversaciones, clientes, mensajes y pedidos por producto', async () => {
    const { contexto } = await calcularEnLectura();
    // Salientes: los 7 de las conversaciones y 4 avisos de producción a Ana y Beto (p3, p4 dos veces y p5), que van en
    // plantilla porque los dos escribieron hace más de 24 h.
    expect(contexto).toMatchObject({ conversaciones: 3, clientes: 2, entrantes: 6, salientes: 11, plantillas: 5, no_entendidos: 1 });
    expect(contexto.tasa_no_entendidos).toBeCloseTo(16.67, 2);
    expect(contexto.pedidos).toEqual([
      { producto: 'Portón Corredizo', pedidos: 5, whatsapp: 2, anulados: 0 },
      { producto: 'Parque Mini Kinder', pedidos: 1, whatsapp: 1, anulados: 0 },
    ]);
    // Fuera del rango no hay mensajes de esas conversaciones.
    expect((await calcularEnLectura({ desde: '2026-11-21', hasta: '2026-11-22' })).respuesta.mensajes).toBe(0);
  });

  it('exporta los mensajes no entendidos (con lo que creyó el modelo) y sin asistente a CSV, sin teléfonos', async () => {
    const resultado = await calcularEnLectura();
    // El no entendido sale del registro del asistente (no de su respuesta); el "no disponible", de la respuesta.
    expect(resultado.fallas.map((f) => [f.texto, f.tipo])).toEqual([
      ['xyzzy blorp', 'No entendido'],
      ['hola?', 'Asistente no disponible'],
    ]);
    const csv = generarCsvFallas(resultado);
    expect(csv.startsWith('﻿Fecha;Cliente (id interno);Mensaje del cliente;Tipo;Intención detectada;Otras intenciones;Durante;Intención propuesta;Aprobada\r\n')).toBe(true);
    expect(csv).toContain(`;${a.id};xyzzy blorp;No entendido;informar_medidas (0,31);saludar (0,20), negar (0,10);cotización de portón;;\r\n`);
    expect(csv).toContain(`;${b.id};hola?;Asistente no disponible;;;;;\r\n`);
    expect(csv).not.toContain('59171111111');

    const informe = generarInforme(resultado, { base: 'localhost', archivoCsv: 'no-entendidos.csv' });
    expect(informe).toContain('## I2 (Tabla 3): tiempo de respuesta del agente');
    expect(informe).toContain('| 5 | 3,6 s | 2,0 s | 8,6 s | 1,0 s | 10,0 s |');
    expect(informe).toContain(`| 6 | 5 | 83,3 % |`);
    expect(informe).toContain('Pedidos por WhatsApp en el período: 3. Cotizados por Ventas: 1. Sin proforma registrada: 1.');
  });

  it('corre en una transacción de solo lectura: PostgreSQL rechaza cualquier escritura', async () => {
    await expect(db.withReadOnlyTransaction((client) => client.query("UPDATE clientes SET nombre = 'x'")))
      .rejects.toMatchObject({ code: '25006' });
    expect((await db.query('SELECT nombre FROM clientes WHERE id = $1', [a.id])).rows[0].nombre).toBe('Ana');
  });
});
