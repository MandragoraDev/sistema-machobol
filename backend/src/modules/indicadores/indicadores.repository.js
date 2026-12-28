// Consultas de los indicadores de la tesis. Todas reciben `client`: el script las corre dentro de una transacción
// READ ONLY, así ninguna puede escribir aunque se ejecute contra la base de producción. $1 y $2: fechas AAAA-MM-DD.
const { enRango } = require('../../utils/rangoBolivia');

// Una conversación termina tras 15 minutos sin mensajes del cliente. En la prueba piloto varias personas usan el mismo
// número, una tras otra; con las 2 h de la sesión de Rasa, el tiempo de cada una se sumaría al de la anterior.
const PAUSA_NUEVA_CONVERSACION = "interval '15 minutes'";
// Una salida cuenta como respuesta a un mensaje si llega dentro de este plazo; si no, el mensaje quedó sin respuesta.
const PLAZO_RESPUESTA = "interval '10 minutes'";

// Respuesta del asistente: un saliente al mismo cliente que no sea una plantilla (las plantillas son avisos iniciados
// por el sistema, fuera de la ventana de 24 h, no respuestas).
const ES_RESPUESTA = "o.direccion = 'OUT' AND COALESCE(o.contenido->>'type', '') <> 'template'";
// Texto de un mensaje de texto o del cuerpo de uno interactivo (botones o lista).
const TEXTO = (alias) => `COALESCE(${alias}.contenido->'text'->>'body', ${alias}.contenido->'interactive'->'body'->>'text')`;

/** Inicios de conversación: primer mensaje del cliente, o el primero tras 15 minutos sin escribir. */
const INICIOS = `
  inicios AS (
    SELECT cliente_id, creado_en AS inicio
    FROM (
      SELECT cliente_id, creado_en, lag(creado_en) OVER (PARTITION BY cliente_id ORDER BY creado_en) AS anterior
      FROM mensajes_whatsapp WHERE direccion = 'IN'
    ) entrantes
    WHERE anterior IS NULL OR creado_en - anterior >= ${PAUSA_NUEVA_CONVERSACION}
  )`;

/** I2 (Tabla 3): cada mensaje del cliente en el rango y su primera respuesta (null si no hubo en 10 minutos). */
async function tiemposDeRespuesta(client, desde, hasta) {
  const { rows } = await client.query(
    `SELECT i.id, EXTRACT(EPOCH FROM r.creado_en - i.creado_en)::float8 AS segundos
     FROM mensajes_whatsapp i
     LEFT JOIN LATERAL (
       SELECT o.creado_en FROM mensajes_whatsapp o
       WHERE o.cliente_id = i.cliente_id AND ${ES_RESPUESTA}
         AND o.creado_en > i.creado_en AND o.creado_en <= i.creado_en + ${PLAZO_RESPUESTA}
       ORDER BY o.creado_en LIMIT 1
     ) r ON true
     WHERE i.direccion = 'IN' AND ${enRango('i.creado_en')}
     ORDER BY i.creado_en`,
    [desde, hasta],
  );
  return rows;
}

/**
 * I1 (Tabla 4): pedidos de WhatsApp creados en el rango, con el inicio de la conversación en la que se pidieron (el
 * último inicio antes de crear el pedido) y el envío de su proforma (el documento "Proforma <código>.pdf").
 */
async function tiemposDeCotizacion(client, desde, hasta) {
  const { rows } = await client.query(
    `WITH ${INICIOS}
     SELECT p.codigo, p.creado_en, p.cotizado_en,
            (SELECT max(i.inicio) FROM inicios i WHERE i.cliente_id = p.cliente_id AND i.inicio <= p.creado_en) AS inicio,
            (SELECT min(o.creado_en) FROM mensajes_whatsapp o
             WHERE o.cliente_id = p.cliente_id AND o.direccion = 'OUT' AND o.contenido->>'type' = 'document'
               AND o.contenido->'document'->>'filename' = 'Proforma ' || p.codigo || '.pdf') AS proforma
     FROM pedidos p
     WHERE p.canal = 'WHATSAPP' AND ${enRango('p.creado_en')}
     ORDER BY p.creado_en`,
    [desde, hasta],
  );
  return rows;
}

/**
 * I2 (Tabla 4): pedidos cuyo primer intento de iniciar la producción cae en el rango. Un intento es el paso de la venta
 * a EN_PRODUCCION o a REVISION_STOCK; hay quiebre de stock si alguna vez quedó en REVISION_STOCK.
 */
async function intentosDeProduccion(client, desde, hasta) {
  const { rows } = await client.query(
    `WITH intentos AS (
       SELECT h.pedido_id, min(h.creado_en) AS primer_intento, bool_or(en.codigo = 'REVISION_STOCK') AS quiebre
       FROM historial_pedido h
       JOIN estados_pedido en ON en.id = h.estado_nuevo_id
       LEFT JOIN estados_pedido ea ON ea.id = h.estado_anterior_id
       WHERE en.codigo IN ('EN_PRODUCCION', 'REVISION_STOCK')
         AND ea.codigo IN ('COTIZADO', 'REUNION_SOLICITADA', 'REUNION_AGENDADA', 'REVISION_STOCK', 'PENDIENTE_PAGO')
         AND ea.codigo IS DISTINCT FROM en.codigo
       GROUP BY h.pedido_id
     )
     SELECT p.codigo, i.primer_intento, i.quiebre
     FROM intentos i JOIN pedidos p ON p.id = i.pedido_id
     WHERE ${enRango('i.primer_intento')}
     ORDER BY i.primer_intento`,
    [desde, hasta],
  );
  return rows;
}

/** I3 (Tabla 4): pedidos creados en el rango con su estado y fase actuales y todo su historial, en orden. */
async function historiales(client, desde, hasta) {
  const { rows } = await client.query(
    `SELECT p.codigo, e.codigo AS estado, f.orden AS fase,
            COALESCE(json_agg(json_build_object(
              'estado_anterior', ea.codigo, 'estado_nuevo', en.codigo, 'fase_anterior', fa.orden, 'fase_nueva', fn.orden
            ) ORDER BY h.id) FILTER (WHERE h.id IS NOT NULL), '[]') AS historial
     FROM pedidos p
     JOIN estados_pedido e ON e.id = p.estado_id
     LEFT JOIN fases_produccion f ON f.id = p.fase_actual_id
     LEFT JOIN historial_pedido h ON h.pedido_id = p.id
     LEFT JOIN estados_pedido ea ON ea.id = h.estado_anterior_id
     LEFT JOIN estados_pedido en ON en.id = h.estado_nuevo_id
     LEFT JOIN fases_produccion fa ON fa.id = h.fase_anterior_id
     LEFT JOIN fases_produccion fn ON fn.id = h.fase_nueva_id
     WHERE ${enRango('p.creado_en')}
     GROUP BY p.id, e.codigo, f.orden
     ORDER BY p.creado_en`,
    [desde, hasta],
  );
  return rows;
}

/** Datos de contexto del período. */
async function contexto(client, desde, hasta) {
  const { rows: [mensajes] } = await client.query(
    `WITH ${INICIOS}
     SELECT (SELECT count(*) FROM inicios WHERE ${enRango('inicio')})::int AS conversaciones,
            count(DISTINCT cliente_id) FILTER (WHERE direccion = 'IN')::int AS clientes,
            count(*) FILTER (WHERE direccion = 'IN')::int AS entrantes,
            count(*) FILTER (WHERE direccion = 'OUT')::int AS salientes,
            count(*) FILTER (WHERE direccion = 'OUT' AND contenido->>'type' = 'template')::int AS plantillas,
            (SELECT count(*) FROM mensajes_no_entendidos WHERE ${enRango('creado_en')})::int AS no_entendidos
     FROM mensajes_whatsapp
     WHERE ${enRango('creado_en')}`,
    [desde, hasta],
  );
  const { rows: pedidos } = await client.query(
    `SELECT pr.nombre AS producto, count(*)::int AS pedidos,
            count(*) FILTER (WHERE p.canal = 'WHATSAPP')::int AS whatsapp,
            count(*) FILTER (WHERE e.codigo = 'CANCELADO')::int AS anulados
     FROM pedidos p
     JOIN productos pr ON pr.id = p.producto_id
     JOIN estados_pedido e ON e.id = p.estado_id
     WHERE ${enRango('p.creado_en')}
     GROUP BY pr.id, pr.nombre
     ORDER BY count(*) DESC, pr.nombre`,
    [desde, hasta],
  );
  return { ...mensajes, pedidos };
}

/**
 * Mensajes que el asistente no entendió, registrados en el momento por el servidor de acciones (migración 11), con las
 * intenciones que el modelo consideró más probables y el formulario activo.
 */
async function noEntendidos(client, desde, hasta) {
  const { rows } = await client.query(
    `SELECT creado_en, cliente_id, texto, intenciones, formulario
     FROM mensajes_no_entendidos
     WHERE ${enRango('creado_en')}
     ORDER BY creado_en, id`,
    [desde, hasta],
  );
  return rows;
}

/**
 * Mensajes de texto del cliente cuya primera respuesta (en 10 minutos) empieza con uno de los `prefijos`: así se
 * reconocen las veces que el asistente no estuvo disponible (Rasa no respondió). Sin teléfonos: el
 * cliente va con su id interno.
 */
async function respondidosCon(client, desde, hasta, prefijos) {
  const { rows } = await client.query(
    `SELECT i.creado_en, i.cliente_id, i.contenido->'text'->>'body' AS texto, r.respuesta
     FROM mensajes_whatsapp i
     JOIN LATERAL (
       SELECT ${TEXTO('o')} AS respuesta FROM mensajes_whatsapp o
       WHERE o.cliente_id = i.cliente_id AND ${ES_RESPUESTA}
         AND o.creado_en > i.creado_en AND o.creado_en <= i.creado_en + ${PLAZO_RESPUESTA}
       ORDER BY o.creado_en LIMIT 1
     ) r ON true
     WHERE i.direccion = 'IN' AND i.contenido->>'type' = 'text' AND ${enRango('i.creado_en')}
       AND r.respuesta LIKE ANY ($3::text[])
     ORDER BY i.creado_en`,
    [desde, hasta, prefijos.map((p) => `${p}%`)],
  );
  return rows;
}

module.exports = { tiemposDeRespuesta, tiemposDeCotizacion, intentosDeProduccion, historiales, contexto, noEntendidos, respondidosCon };
