const { query } = require('../../config/db');

const DETALLE = `
  SELECT p.id, p.codigo, p.ancho_m, p.alto_m, p.area_m2, p.precio_m2_aplicado, p.subtotal_base, p.total_adicionales,
         p.total_exacto, p.total_final, p.madera_id, p.madera_requerida_m2, p.canal, p.observaciones, p.creado_en,
         p.fuera_ciudad, p.fecha_reunion, p.preferencia_reunion,
         to_char(p.fecha_instalacion, 'YYYY-MM-DD') AS fecha_instalacion,
         p.direccion_instalacion, p.ubicacion_lat, p.ubicacion_lng,
         p.precio_cotizado, p.nota_cotizacion, p.cotizado_en, u.nombre AS cotizado_por_nombre,
         e.codigo AS estado, e.nombre AS estado_nombre, f.orden AS fase_orden, f.nombre AS fase_nombre,
         pr.nombre AS producto, pr.tipo_porton, pr.codigo AS producto_codigo, pr.linea AS producto_linea,
         d.codigo AS diseno_codigo, d.nombre AS diseno_nombre, d.fotos AS diseno_fotos, d.material AS diseno_material,
         c.id AS cliente_id, c.wa_id, c.nombre AS cliente_nombre, c.ci_nit,
         m.especie AS madera_especie, m.espesor_pulg AS madera_espesor_pulg, m.material AS madera_material
  FROM pedidos p
  JOIN estados_pedido e ON e.id = p.estado_id
  JOIN productos pr ON pr.id = p.producto_id
  JOIN clientes c ON c.id = p.cliente_id
  LEFT JOIN fases_produccion f ON f.id = p.fase_actual_id
  LEFT JOIN inventario_madera m ON m.id = p.madera_id
  LEFT JOIN disenos_porton d ON d.id = p.diseno_id
  LEFT JOIN usuarios u ON u.id = p.cotizado_por`;

async function obtenerPorCodigo(codigo) {
  const { rows: [pedido] } = await query(`${DETALLE} WHERE p.codigo = $1`, [codigo]);
  if (!pedido) return null;
  const { rows: adicionales } = await query(
    `SELECT a.codigo, a.nombre, a.tipo_adicional, pa.precio_aplicado AS precio
     FROM pedido_accesorios pa
     JOIN accesorios a ON a.id = pa.accesorio_id
     WHERE pa.pedido_id = $1
     ORDER BY a.tipo_adicional, a.id`,
    [pedido.id],
  );
  return { ...pedido, adicionales };
}

/**
 * Siguiente código MCH-AAAA-NNNN (año de Bolivia). El candado de transacción serializa a quienes
 * crean pedidos a la vez; el índice único uq_pedidos_codigo queda como red de seguridad.
 */
async function siguienteCodigo(client) {
  await client.query("SELECT pg_advisory_xact_lock(hashtext('pedidos.codigo'))");
  const { rows: [{ anio, ultimo }] } = await client.query(
    `SELECT to_char(now() AT TIME ZONE 'America/La_Paz', 'YYYY') AS anio,
            max(substring(codigo FROM 10)::int) AS ultimo
     FROM pedidos
     WHERE codigo LIKE 'MCH-' || to_char(now() AT TIME ZONE 'America/La_Paz', 'YYYY') || '-%'`,
  );
  return `MCH-${anio}-${String((ultimo ?? 0) + 1).padStart(4, '0')}`;
}

/**
 * Nuevo pedido en `p.estado`: COTIZADO (con precio) o COTIZACION_SOLICITADA (un portón pedido por WhatsApp, que espera
 * el precio de Ventas).
 */
async function insertar(client, p) {
  const { rows: [{ id }] } = await client.query(
    `INSERT INTO pedidos
       (codigo, cliente_id, producto_id, ancho_m, alto_m, precio_m2_aplicado, subtotal_base, total_adicionales,
        total_exacto, total_final, madera_id, madera_requerida_m2, estado_id, canal, creado_por, observaciones, fuera_ciudad,
        diseno_id, direccion_instalacion, ubicacion_lat, ubicacion_lng)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
             (SELECT id FROM estados_pedido WHERE codigo = $17), $13, $14, $15, $16, $18, $19, $20, $21)
     RETURNING id`,
    [p.codigo, p.cliente_id, p.producto_id, p.ancho_m, p.alto_m, p.precio_m2_aplicado, p.subtotal_base,
      p.total_adicionales, p.total_exacto, p.total_final, p.madera_id, p.madera_requerida_m2, p.canal,
      p.creado_por, p.observaciones, p.fuera_ciudad, p.estado ?? 'COTIZADO', p.diseno_id ?? null,
      p.direccion_instalacion ?? null, p.ubicacion_lat ?? null, p.ubicacion_lng ?? null],
  );
  return id;
}

/**
 * Ventas envió su propuesta: el pedido pasa a COTIZADO con el material, las medidas y el cálculo por m² (el precio
 * sugerido interno queda en total_exacto, y la madera que se descontará al iniciar la producción) y con el precio de
 * Ventas, que también es el precio acordado hasta la reunión. Un solo UPDATE: el trigger deja en el historial el cambio
 * de estado y de precio, con el motivo. Los accesorios se guardan aparte (reemplazarAdicionales).
 */
async function registrarPropuesta(client, id, { cotizacion, precio, nota, usuarioId }) {
  await client.query(
    `UPDATE pedidos
     SET madera_id = $2, ancho_m = $3, alto_m = $4, precio_m2_aplicado = $5, subtotal_base = $6, total_adicionales = $7,
         total_exacto = $8, madera_requerida_m2 = $9,
         precio_cotizado = $10, total_final = $10, nota_cotizacion = $11, cotizado_por = $12, cotizado_en = now(),
         estado_id = (SELECT id FROM estados_pedido WHERE codigo = 'COTIZADO')
     WHERE id = $1`,
    [id, cotizacion.madera.id, cotizacion.ancho_m, cotizacion.alto_m, cotizacion.precio_m2, cotizacion.subtotal_base,
      cotizacion.total_adicionales, cotizacion.total_exacto, cotizacion.madera_requerida_m2, precio, nota, usuarioId],
  );
}

/**
 * Accesorios y recargos con su precio congelado (NULL si no tiene precio fijo): si el catálogo cambia después, la
 * cotización no se altera.
 */
async function insertarAdicionales(client, pedidoId, adicionales) {
  for (const adicional of adicionales) {
    await client.query(
      'INSERT INTO pedido_accesorios (pedido_id, accesorio_id, precio_aplicado) VALUES ($1, $2, $3)',
      [pedidoId, adicional.id, adicional.precio],
    );
  }
}

/** Los accesorios que eligió Ventas en su propuesta reemplazan a los que tuviera el pedido. */
async function reemplazarAdicionales(client, pedidoId, adicionales) {
  await client.query('DELETE FROM pedido_accesorios WHERE pedido_id = $1', [pedidoId]);
  await insertarAdicionales(client, pedidoId, adicionales);
}

/**
 * Bloquea el pedido (FOR UPDATE) y devuelve lo necesario para registrar pagos, iniciar la producción, anularlo o moverlo
 * de fase. Primero el candado, solo sobre `pedidos`; después la lectura con sus joins. Si otra transacción cambió el
 * estado o la fase mientras se esperaba el candado, así se lee la versión nueva: con FOR UPDATE sobre la consulta con
 * joins, PostgreSQL vuelve a evaluar el join con la fila vieja del estado y descarta el pedido (parecería no existir).
 */
async function bloquear(client, { id, codigo }) {
  const { rows: [bloqueado] } = await client.query(
    `SELECT id FROM pedidos WHERE ${id ? 'id = $1' : 'codigo = $1'} FOR UPDATE`,
    [id ?? codigo],
  );
  if (!bloqueado) return null;
  const { rows } = await client.query(
    `SELECT p.id, p.codigo, p.cliente_id, c.wa_id, c.nombre AS cliente_nombre, p.total_final, p.producto_id, p.madera_id,
            p.madera_requerida_m2, p.creado_en, p.fecha_reunion,
            e.codigo AS estado, e.nombre AS estado_nombre, f.orden AS fase_orden,
            pr.tipo_porton, d.nombre AS diseno_nombre, d.material AS diseno_material
     FROM pedidos p
     JOIN estados_pedido e ON e.id = p.estado_id
     JOIN clientes c ON c.id = p.cliente_id
     JOIN productos pr ON pr.id = p.producto_id
     LEFT JOIN fases_produccion f ON f.id = p.fase_actual_id
     LEFT JOIN disenos_porton d ON d.id = p.diseno_id
     WHERE p.id = $1`,
    [bloqueado.id],
  );
  return rows[0];
}

/**
 * Quién hace el próximo cambio de estado y por qué. El trigger trg_pedidos_historial lo copia al historial
 * inmutable. Vale hasta el final de la transacción: se llama antes de cada cambio.
 */
async function anotarCambio(client, { usuarioId = null, motivo = null }) {
  await client.query(
    "SELECT set_config('machobol.usuario_id', $1, true), set_config('machobol.motivo', $2, true)",
    [usuarioId ? String(usuarioId) : '', motivo ?? ''],
  );
}

async function cambiarEstado(client, id, estado) {
  await client.query(
    'UPDATE pedidos SET estado_id = (SELECT id FROM estados_pedido WHERE codigo = $2) WHERE id = $1',
    [id, estado],
  );
}

/** Lleva el pedido a un estado y una fase (por su orden, 1 a 11). Devuelve el nombre de la fase. */
async function moverA(client, id, { estado, fase }) {
  const { rows: [resultado] } = await client.query(
    `WITH fase AS (SELECT id, nombre FROM fases_produccion WHERE orden = $3)
     UPDATE pedidos
     SET estado_id = (SELECT id FROM estados_pedido WHERE codigo = $2),
         fase_actual_id = (SELECT id FROM fase)
     WHERE id = $1
     RETURNING fase_actual_id AS id, (SELECT nombre FROM fase) AS nombre`,
    [id, estado, fase],
  );
  return resultado;
}

/** Anticipo cubierto y madera descontada: el pedido pasa a EN_PRODUCCION y entra a la fase 1. */
function iniciarProduccion(client, id) {
  return moverA(client, id, { estado: 'EN_PRODUCCION', fase: 1 });
}

async function programarInstalacion(codigo, fecha) {
  await query('UPDATE pedidos SET fecha_instalacion = $2 WHERE codigo = $1', [codigo, fecha]);
}

/**
 * Pedidos de un cliente para el bot ("¿cómo va mi pedido?"): los más recientes primero, sin los cancelados.
 * Con `codigo`, solo ese pedido y solo si es del cliente.
 */
async function resumenDelCliente(waId, codigo = null) {
  const { rows } = await query(
    `SELECT p.codigo, e.codigo AS estado, e.nombre AS estado_nombre, f.orden AS fase_orden, f.nombre AS fase_nombre,
            p.total_final, p.fecha_reunion, to_char(p.fecha_instalacion, 'YYYY-MM-DD') AS fecha_instalacion,
            COALESCE((SELECT sum(pg.monto) FROM pagos pg WHERE pg.pedido_id = p.id AND pg.anulado_en IS NULL), 0)::numeric(12,2)::text AS pagado
     FROM pedidos p
     JOIN clientes c ON c.id = p.cliente_id
     JOIN estados_pedido e ON e.id = p.estado_id
     LEFT JOIN fases_produccion f ON f.id = p.fase_actual_id
     WHERE c.wa_id = $1 AND ($2::text IS NULL OR p.codigo = $2) AND e.codigo <> 'CANCELADO'
     ORDER BY p.id DESC
     LIMIT 3`,
    [waId, codigo],
  );
  return rows;
}

/** El cliente pidió una reunión con un asesor (con el día y horario que le convienen). */
async function solicitarReunion(client, id, preferencia) {
  await client.query(
    `UPDATE pedidos
     SET preferencia_reunion = $2, estado_id = (SELECT id FROM estados_pedido WHERE codigo = 'REUNION_SOLICITADA')
     WHERE id = $1`,
    [id, preferencia],
  );
}

/** El asesor fijó (o cambió) la fecha de la reunión. */
async function agendarReunion(client, id, fecha) {
  await client.query(
    `UPDATE pedidos
     SET fecha_reunion = $2, estado_id = (SELECT id FROM estados_pedido WHERE codigo = 'REUNION_AGENDADA')
     WHERE id = $1`,
    [id, fecha],
  );
}

/** Precio final acordado en persona (el trigger lo deja en el historial con el precio anterior y el motivo). */
async function acordarPrecio(client, id, total) {
  await client.query('UPDATE pedidos SET total_final = $2 WHERE id = $1', [id, total]);
}

module.exports = {
  obtenerPorCodigo,
  siguienteCodigo,
  insertar,
  insertarAdicionales,
  reemplazarAdicionales,
  registrarPropuesta,
  bloquear,
  anotarCambio,
  cambiarEstado,
  moverA,
  iniciarProduccion,
  programarInstalacion,
  resumenDelCliente,
  solicitarReunion,
  agendarReunion,
  acordarPrecio,
};
