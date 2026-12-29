const { query } = require('../../config/db');

// Etapas de la venta, antes de la producción. COTIZACION_SOLICITADA: un portón pedido por WhatsApp que espera el precio.
const ESTADOS_VENTA = ['COTIZACION_SOLICITADA', 'COTIZADO', 'REUNION_SOLICITADA', 'REUNION_AGENDADA', 'REVISION_STOCK'];

/**
 * Pedidos en etapa de venta, con lo pagado. Primero las cotizaciones por enviar (la más antigua primero: el cliente
 * espera respuesta en menos de 24 h), después las reuniones por agendar y luego por fecha de reunión.
 */
// Un pedido de la venta con su cliente, su producto y lo pagado: la lista de Ventas y la de reuniones.
const PEDIDO_DE_VENTA = `
  SELECT p.codigo, e.codigo AS estado, e.nombre AS estado_nombre, c.nombre AS cliente, c.wa_id, p.canal,
         pr.nombre AS producto, pr.tipo_porton, p.ancho_m, p.alto_m, p.total_exacto, p.total_final, p.fuera_ciudad,
         d.nombre AS diseno,
         p.preferencia_reunion, p.fecha_reunion, p.creado_en,
         COALESCE((SELECT sum(pg.monto) FROM pagos pg WHERE pg.pedido_id = p.id AND pg.anulado_en IS NULL), 0)::numeric(12,2)::text AS pagado
  FROM pedidos p
  JOIN estados_pedido e ON e.id = p.estado_id
  JOIN clientes c ON c.id = p.cliente_id
  JOIN productos pr ON pr.id = p.producto_id
  LEFT JOIN disenos_porton d ON d.id = p.diseno_id`;

async function listar({ estados = ESTADOS_VENTA } = {}) {
  const { rows } = await query(
    `${PEDIDO_DE_VENTA}
     WHERE e.codigo = ANY($1)
     ORDER BY CASE e.codigo WHEN 'COTIZACION_SOLICITADA' THEN 0 WHEN 'REUNION_SOLICITADA' THEN 1 WHEN 'REVISION_STOCK' THEN 2
                            WHEN 'REUNION_AGENDADA' THEN 3 ELSE 4 END,
              CASE WHEN e.codigo = 'COTIZACION_SOLICITADA' THEN p.id END,
              p.fecha_reunion NULLS LAST, p.id DESC
     LIMIT 200`,
    [estados],
  );
  return rows;
}

/**
 * Todas las reuniones agendadas, en cualquier etapa del pedido (también las de pedidos que ya están en producción,
 * entregados o anulados), de la más reciente a la más antigua: para revisar con quién y cuándo fue cada una.
 */
async function reuniones() {
  const { rows } = await query(
    `${PEDIDO_DE_VENTA}
     WHERE p.fecha_reunion IS NOT NULL
     ORDER BY p.fecha_reunion DESC, p.id DESC
     LIMIT 300`,
  );
  return rows;
}

/** Contadores del Dashboard: cotizaciones por enviar, reuniones por agendar y próximas, y pedidos que esperan madera. */
async function contadores() {
  const { rows: [resultado] } = await query(
    `SELECT count(*) FILTER (WHERE e.codigo = 'COTIZACION_SOLICITADA')::int AS por_cotizar,
            count(*) FILTER (WHERE e.codigo = 'REUNION_SOLICITADA')::int AS reuniones_por_agendar,
            count(*) FILTER (WHERE e.codigo = 'REUNION_AGENDADA' AND p.fecha_reunion >= now())::int AS reuniones_proximas,
            count(*) FILTER (WHERE e.codigo = 'REVISION_STOCK')::int AS sin_madera
     FROM pedidos p
     JOIN estados_pedido e ON e.id = p.estado_id`,
  );
  return resultado;
}

/** Datos de la madera después de un descuento, para avisar si quedó por debajo del mínimo. */
async function madera(client, id) {
  const { rows } = await client.query(
    'SELECT id, especie, espesor_pulg, material, stock_actual_m2, stock_minimo_m2 FROM inventario_madera WHERE id = $1',
    [id],
  );
  return rows[0] || null;
}

/** ¿El pedido ya descontó madera? (una salida de inventario a su nombre). */
async function descontoMadera(client, pedidoId) {
  const { rows: [fila] } = await client.query(
    "SELECT EXISTS (SELECT 1 FROM movimientos_inventario WHERE pedido_id = $1 AND tipo = 'SALIDA') AS desconto",
    [pedidoId],
  );
  return fila.desconto;
}

module.exports = { ESTADOS_VENTA, listar, reuniones, contadores, madera, descontoMadera };
