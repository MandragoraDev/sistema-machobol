// Indicadores de la tesis (Tablas 3 y 4) calculados con los datos reales del sistema, y las frases que el asistente
// no entendió (para reentrenarlo). Solo lee: el script npm run indicadores lo corre dentro de una transacción READ ONLY.
const { formatearFechaHora } = require('../../utils/formato');
const { aCsv } = require('../reportes/reportes.csv');
const repo = require('./indicadores.repository');

// Primeras palabras de la respuesta con la que se reconoce que el asistente no estuvo disponible
// (whatsapp.service.js). Si ese texto cambia, hay que cambiarlo aquí. Los mensajes no entendidos, en cambio, se
// registran en el momento en mensajes_no_entendidos (migración 11).
const NO_DISPONIBLE = 'Disculpe, en este momento no puedo responderle';

const NOMBRE_FORMULARIO = {
  formulario_cotizacion: 'cotización de portón',
  formulario_confirmar_pedido: 'confirmación del pedido',
};

/** [{ intencion, confianza }] → "consultar_parques (0,31)". */
const conConfianza = (intenciones) => intenciones
  .map((i) => `${i.intencion} (${Number(i.confianza).toFixed(2).replace('.', ',')})`)
  .join(', ');

/** Percentil con interpolación lineal (igual que percentile_cont de PostgreSQL) sobre valores ordenados. */
function percentil(ordenados, p) {
  if (ordenados.length === 0) return null;
  const posicion = (ordenados.length - 1) * p;
  const abajo = Math.floor(posicion);
  const arriba = Math.ceil(posicion);
  return ordenados[abajo] + (ordenados[arriba] - ordenados[abajo]) * (posicion - abajo);
}

/** n, promedio, mediana y p95 de una lista de valores. */
function estadisticas(valores) {
  const ordenados = [...valores].sort((a, b) => a - b);
  const n = ordenados.length;
  return {
    n,
    promedio: n ? ordenados.reduce((s, v) => s + v, 0) / n : null,
    mediana: percentil(ordenados, 0.5),
    p95: percentil(ordenados, 0.95),
    minimo: n ? ordenados[0] : null,
    maximo: n ? ordenados[n - 1] : null,
  };
}

/**
 * Revisa que el historial de un pedido sea completo y sin saltos. Devuelve null si lo es, o qué falla:
 * tiene el registro de alta; cada registro parte de donde quedó el anterior (estado y fase); las fases cambian de a
 * una (al entrar a producción, a la fase 1); y el último registro coincide con el estado y la fase actuales.
 */
function revisarTrazabilidad({ estado, fase, historial }) {
  if (historial.length === 0) return 'no tiene registros en el historial';
  if (historial[0].estado_anterior !== null) return 'falta el registro de alta (creación del pedido)';
  for (let i = 0; i < historial.length; i += 1) {
    const h = historial[i];
    const anterior = historial[i - 1];
    if (anterior && (h.estado_anterior !== anterior.estado_nuevo || h.fase_anterior !== anterior.fase_nueva)) {
      return `falta un registro entre ${anterior.estado_nuevo} (fase ${anterior.fase_nueva ?? '-'}) y ${h.estado_anterior} (fase ${h.fase_anterior ?? '-'})`;
    }
    if (h.fase_anterior !== null && h.fase_nueva !== null && Math.abs(h.fase_nueva - h.fase_anterior) > 1) {
      return `salto de la fase ${h.fase_anterior} a la ${h.fase_nueva}`;
    }
    if (h.fase_anterior === null && h.fase_nueva !== null && h.fase_nueva !== 1) {
      return `entró a producción en la fase ${h.fase_nueva}`;
    }
  }
  const ultimo = historial.at(-1);
  if (ultimo.estado_nuevo !== estado || ultimo.fase_nueva !== fase) {
    return `su estado actual (${estado}, fase ${fase ?? '-'}) no coincide con el último registro (${ultimo.estado_nuevo}, fase ${ultimo.fase_nueva ?? '-'})`;
  }
  return null;
}

const porcentaje = (parte, total) => (total ? (100 * parte) / total : null);

/** Calcula todos los indicadores del rango [desde, hasta] (hora de Bolivia) con el `client` de la transacción. */
async function calcular(client, { desde, hasta }) {
  // Una tras otra: comparten la conexión (y la foto de los datos) de la transacción de solo lectura.
  const respuestas = await repo.tiemposDeRespuesta(client, desde, hasta);
  const cotizaciones = await repo.tiemposDeCotizacion(client, desde, hasta);
  const intentos = await repo.intentosDeProduccion(client, desde, hasta);
  const historiales = await repo.historiales(client, desde, hasta);
  const contexto = await repo.contexto(client, desde, hasta);
  const noEntendidos = await repo.noEntendidos(client, desde, hasta);
  const noDisponibles = await repo.respondidosCon(client, desde, hasta, [NO_DISPONIBLE]);

  const conRespuesta = respuestas.filter((r) => r.segundos !== null).map((r) => r.segundos);
  // Fin de la cotización: el envío de la proforma o, en un portón que cotiza Ventas, el envío de su cotización (si el
  // cliente no había escrito en 24 h, la proforma sale recién cuando toca «Ver proforma»: eso ya no es tiempo del sistema).
  const finDe = (c) => c.cotizado_en ?? c.proforma;
  const conProforma = cotizaciones.filter((c) => c.inicio && finDe(c));
  const quiebres = intentos.filter((i) => i.quiebre);
  const incompletos = historiales
    .map((p) => ({ codigo: p.codigo, motivo: revisarTrazabilidad(p) }))
    .filter((p) => p.motivo);

  return {
    desde,
    hasta,
    generado_en: new Date(),
    respuesta: { ...estadisticas(conRespuesta), sin_respuesta: respuestas.length - conRespuesta.length, mensajes: respuestas.length },
    cotizacion: {
      ...estadisticas(conProforma.map((c) => (finDe(c) - c.inicio) / 1000)),
      pedidos: cotizaciones.length,
      sin_proforma: cotizaciones.length - conProforma.length,
      por_ventas: conProforma.filter((c) => c.cotizado_en).length,
    },
    quiebres: { intentos: intentos.length, quiebres: quiebres.length, porcentaje: porcentaje(quiebres.length, intentos.length), pedidos: quiebres.map((q) => q.codigo) },
    trazabilidad: {
      pedidos: historiales.length,
      completos: historiales.length - incompletos.length,
      porcentaje: porcentaje(historiales.length - incompletos.length, historiales.length),
      incompletos,
    },
    contexto: { ...contexto, tasa_no_entendidos: porcentaje(contexto.no_entendidos, contexto.entrantes) },
    fallas: [
      ...noEntendidos.map((n) => ({
        fecha: n.creado_en, cliente: n.cliente_id, texto: n.texto, tipo: 'No entendido', intenciones: n.intenciones, formulario: n.formulario,
      })),
      ...noDisponibles.map((f) => ({
        fecha: f.creado_en, cliente: f.cliente_id, texto: f.texto, tipo: 'Asistente no disponible', intenciones: [], formulario: null,
      })),
    ].sort((x, y) => x.fecha - y.fecha),
  };
}

// --- Informe -------------------------------------------------------------------------------------

const dia = (iso) => iso.split('-').reverse().join('/');
const num = (x, decimales = 1) => (x === null || x === undefined ? '—' : x.toFixed(decimales).replace('.', ','));
const pct = (x) => (x === null ? '— (sin datos)' : `${num(x)} %`);

function tablaEstadisticas(e, unidad, divisor = 1) {
  const v = (x) => (x === null ? '—' : num(x / divisor));
  return [
    `| n | Promedio | Mediana | p95 | Mínimo | Máximo |`,
    '|---|---|---|---|---|---|',
    `| ${e.n} | ${v(e.promedio)} ${unidad} | ${v(e.mediana)} ${unidad} | ${v(e.p95)} ${unidad} | ${v(e.minimo)} ${unidad} | ${v(e.maximo)} ${unidad} |`,
  ];
}

/** Informe en Markdown: cada indicador con su definición (para copiarla a la tesis) y su resultado. */
function generarInforme(r, { base, archivoCsv }) {
  const { respuesta, cotizacion, quiebres, trazabilidad, contexto } = r;
  const noEntendidos = r.fallas.filter((f) => f.tipo === 'No entendido').length;
  return [
    `# Indicadores de MACHOBOL — del ${dia(r.desde)} al ${dia(r.hasta)}`,
    '',
    `Generado el ${formatearFechaHora(r.generado_en)} con \`npm run indicadores\`, en una transacción de solo lectura sobre ${base}.`,
    'El rango toma los días completos en hora de Bolivia (America/La_Paz).',
    '',
    '## Datos de contexto',
    '',
    '| Dato | Valor |',
    '|---|---|',
    `| Conversaciones iniciadas | ${contexto.conversaciones} |`,
    `| Clientes únicos que escribieron | ${contexto.clientes} |`,
    `| Mensajes entrantes (de los clientes) | ${contexto.entrantes} |`,
    `| Mensajes salientes (del sistema) | ${contexto.salientes}, de ellos ${contexto.plantillas} plantillas de aviso |`,
    `| Mensajes que el asistente no entendió | ${contexto.no_entendidos} (${pct(contexto.tasa_no_entendidos)} de los entrantes) |`,
    `| Pedidos creados | ${contexto.pedidos.reduce((s, p) => s + p.pedidos, 0)} |`,
    '',
    'Una **conversación** empieza con el primer mensaje de un cliente o con el primero tras 15 minutos sin escribir. En la prueba piloto varias personas usaron el mismo número, una tras otra.',
    '',
    '| Producto | Pedidos | Por WhatsApp | Anulados |',
    '|---|---|---|---|',
    ...(contexto.pedidos.length ? contexto.pedidos.map((p) => `| ${p.producto} | ${p.pedidos} | ${p.whatsapp} | ${p.anulados} |`) : ['| — | 0 | 0 | 0 |']),
    '',
    '## I2 (Tabla 3): tiempo de respuesta del agente',
    '',
    '**Definición.** Para cada mensaje que un cliente envía por WhatsApp, el tiempo en segundos desde que el sistema lo recibe hasta la siguiente respuesta saliente al mismo cliente. Se excluyen las plantillas de aviso, que el sistema inicia por su cuenta y no responden a un mensaje.',
    '',
    '**Cálculo.**',
    '- La hora de llegada es la del registro del mensaje entrante en `mensajes_whatsapp`. Se registra antes de responder 200 a Meta.',
    '- La hora de respuesta es la del registro del primer saliente al mismo cliente que no sea una plantilla. Se registra después de que Meta acepta el envío, así que incluye el tiempo del asistente y el de la API de Meta.',
    '- Si no hay respuesta en 10 minutos, el mensaje cuenta como **sin respuesta** y no entra en el promedio.',
    '- Se informan el promedio, la mediana, el percentil 95 y n.',
    '',
    ...tablaEstadisticas(respuesta, 's'),
    '',
    `Mensajes entrantes en el período: ${respuesta.mensajes}. Sin respuesta en 10 minutos: ${respuesta.sin_respuesta}.`,
    '',
    '## I1 (Tabla 4): tiempo de generación de una cotización con el sistema',
    '',
    '**Definición.** Para cada pedido cotizado por WhatsApp, el tiempo desde el inicio de la conversación que terminó en ese pedido hasta que el cliente recibió su cotización: la proforma en PDF de un parque (precio fijo, al instante) o la cotización que Ventas envía de un portón (desde el 2026-12-22, el bot no da precios de portones).',
    '',
    '**Cálculo.**',
    '- El **inicio de la conversación** es el primer mensaje del cliente en esa sesión: el último inicio (primer mensaje, o el primero tras 15 minutos sin escribir) anterior a la creación del pedido.',
    '- El **fin** es el envío de la proforma: el registro del documento «Proforma <código>.pdf» que se le mandó al cliente. En un portón que cotiza Ventas, el momento en que Ventas envió la cotización desde el panel (`pedidos.cotizado_en`).',
    '- Los pedidos sin proforma registrada (o que todavía esperan la cotización de Ventas) no entran en el cálculo, y se informan aparte.',
    '',
    ...tablaEstadisticas(cotizacion, 'min', 60),
    '',
    `Pedidos por WhatsApp en el período: ${cotizacion.pedidos}. Cotizados por Ventas: ${cotizacion.por_ventas}. Sin proforma registrada: ${cotizacion.sin_proforma}.`,
    '',
    '## I2 (Tabla 4): índice de quiebres de stock',
    '',
    '**Definición.** Porcentaje de los pedidos que intentaron iniciar la producción y quedaron en revisión de stock por falta de madera.',
    '',
    '**Cálculo.**',
    '- Un intento es el paso de la etapa de venta a «En producción» o a «Revisión de stock», según el historial del pedido (`historial_pedido`).',
    '- Cuenta como quiebre si el pedido pasó alguna vez por «Revisión de stock», aunque después se repusiera la madera y entrara a producción.',
    '- Cada pedido cuenta una vez, en el período de su primer intento.',
    '- Índice = pedidos con quiebre / pedidos con algún intento × 100.',
    '',
    `| Pedidos con intento | Con quiebre de stock | Índice |`,
    '|---|---|---|',
    `| ${quiebres.intentos} | ${quiebres.quiebres} | ${pct(quiebres.porcentaje)} |`,
    '',
    ...(quiebres.pedidos.length ? [`Pedidos con quiebre: ${quiebres.pedidos.join(', ')}.`, ''] : []),
    '## I3 (Tabla 4): pedidos con trazabilidad completa',
    '',
    '**Definición.** Porcentaje de los pedidos creados en el período cuyo historial registra cada cambio de estado y de fase, sin saltos.',
    '',
    '**Cálculo.** Un pedido tiene trazabilidad completa si su historial (`historial_pedido`, ordenado) cumple las cuatro condiciones:',
    '1. Empieza con el registro de alta (la creación del pedido).',
    '2. Cada registro parte del estado y la fase en que terminó el anterior: no falta ningún cambio en medio.',
    '3. Las fases cambian de a una (avanzar o retroceder un paso), y al entrar a producción el pedido empieza en la fase 1.',
    '4. El último registro coincide con el estado y la fase actuales del pedido.',
    '',
    'Índice = pedidos que cumplen las cuatro / pedidos creados en el período × 100.',
    '',
    `| Pedidos creados | Con trazabilidad completa | Índice |`,
    '|---|---|---|',
    `| ${trazabilidad.pedidos} | ${trazabilidad.completos} | ${pct(trazabilidad.porcentaje)} |`,
    '',
    ...(trazabilidad.incompletos.length
      ? ['Pedidos con trazabilidad incompleta:', '', ...trazabilidad.incompletos.map((p) => `- ${p.codigo}: ${p.motivo}.`), '']
      : []),
    '## Mensajes que el asistente no entendió',
    '',
    `Exportados a \`${archivoCsv}\`: ${noEntendidos} no entendidos y ${r.fallas.length - noEntendidos} en que el asistente no estuvo disponible.`,
    '',
    '**Cómo se registran.**',
    '- **No entendido:** cuando la confianza de la intención queda bajo el umbral (`nlu_fallback`), el asistente registra la frase en el momento (tabla `mensajes_no_entendidos`, desde la migración 11).',
    '  - Junto con la frase guarda las tres intenciones que el modelo consideró más probables, con su confianza, y si ocurrió dentro de un formulario.',
    '  - Así el CSV muestra qué creyó entender el modelo, lo que ayuda a proponer la intención correcta.',
    `- **Asistente no disponible:** los mensajes que recibieron «${NO_DISPONIBLE}», cuando Rasa no respondió. No sirven para entrenar.`,
    '- **Limitación:** las frases clasificadas con confianza alta pero en la intención equivocada no se detectan.',
    '- El CSV no lleva teléfonos: identifica al cliente con su número interno.',
    '',
  ].join('\n');
}

/** CSV de las frases no entendidas, con columnas vacías para proponer y aprobar la intención (reentrenamiento). */
function generarCsvFallas(r) {
  return aCsv([
    ['Fecha', 'Cliente (id interno)', 'Mensaje del cliente', 'Tipo', 'Intención detectada', 'Otras intenciones', 'Durante', 'Intención propuesta', 'Aprobada'],
    ...r.fallas.map((f) => [
      formatearFechaHora(new Date(f.fecha)),
      f.cliente,
      f.texto,
      f.tipo,
      conConfianza(f.intenciones.slice(0, 1)),
      conConfianza(f.intenciones.slice(1)),
      NOMBRE_FORMULARIO[f.formulario] ?? f.formulario ?? '',
      '',
      '',
    ]),
  ]);
}

module.exports = { calcular, generarInforme, generarCsvFallas, revisarTrazabilidad, estadisticas, NO_DISPONIBLE };
