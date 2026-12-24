const { query } = require('../../config/db');
const { enRango } = require('../../utils/rangoBolivia');

/** Pagos registrados en el rango (por la fecha en que se registraron), con su estado actual de anulación. */
async function cobros(desde, hasta) {
  const { rows } = await query(
    `SELECT pg.id, pg.creado_en, p.codigo AS pedido, c.nombre AS cliente, c.wa_id, pg.metodo, pg.monto, pg.referencia,
            u.nombre AS registrado_por, pg.anulado_en, pg.motivo_anulacion
     FROM pagos pg
     JOIN pedidos p ON p.id = pg.pedido_id
     JOIN clientes c ON c.id = p.cliente_id
     LEFT JOIN usuarios u ON u.id = pg.registrado_por
     WHERE ${enRango('pg.creado_en')}
     ORDER BY pg.creado_en, pg.id`,
    [desde, hasta],
  );
  return rows;
}

/** Pedidos creados en el rango, con su estado, precios y lo pagado hasta hoy (pagos vigentes). */
async function pedidos(desde, hasta) {
  const { rows } = await query(
    `SELECT p.codigo, p.creado_en, c.nombre AS cliente, c.wa_id, pr.nombre AS producto, pr.tipo_porton, p.ancho_m, p.alto_m,
            m.especie AS madera_especie, m.espesor_pulg AS madera_espesor_pulg, m.material AS madera_material,
            e.codigo AS estado, e.nombre AS estado_nombre, p.total_exacto, p.total_final,
            COALESCE((SELECT sum(pg.monto) FROM pagos pg WHERE pg.pedido_id = p.id AND pg.anulado_en IS NULL), 0)::numeric(12,2)::text AS pagado
     FROM pedidos p
     JOIN clientes c ON c.id = p.cliente_id
     JOIN productos pr ON pr.id = p.producto_id
     JOIN estados_pedido e ON e.id = p.estado_id
     LEFT JOIN inventario_madera m ON m.id = p.madera_id
     WHERE ${enRango('p.creado_en')}
     ORDER BY p.creado_en, p.id`,
    [desde, hasta],
  );
  return rows;
}

/**
 * Madera que salió del inventario en el rango, por tipo de madera. Los descuentos de los pedidos quedan en
 * movimientos_inventario como SALIDA (con pedido_id, al iniciar la producción); los ajustes manuales que restaron stock,
 * como AJUSTE con cantidad negativa. Las cantidades se devuelven en positivo.
 */
async function madera(desde, hasta) {
  const { rows } = await query(
    `SELECT m.id, m.especie, m.espesor_pulg, m.material,
            COALESCE(sum(-mv.cantidad_m2) FILTER (WHERE mv.tipo = 'SALIDA'), 0)::numeric(12,4)::text AS salidas_m2,
            count(DISTINCT mv.pedido_id) FILTER (WHERE mv.tipo = 'SALIDA')::int AS pedidos,
            COALESCE(sum(-mv.cantidad_m2) FILTER (WHERE mv.tipo = 'AJUSTE'), 0)::numeric(12,4)::text AS ajustes_m2
     FROM movimientos_inventario mv
     JOIN inventario_madera m ON m.id = mv.madera_id
     WHERE ${enRango('mv.creado_en')}
       AND (mv.tipo = 'SALIDA' OR (mv.tipo = 'AJUSTE' AND mv.cantidad_m2 < 0))
     GROUP BY m.id
     ORDER BY m.especie, m.espesor_pulg`,
    [desde, hasta],
  );
  return rows;
}

module.exports = { cobros, pedidos, madera };
