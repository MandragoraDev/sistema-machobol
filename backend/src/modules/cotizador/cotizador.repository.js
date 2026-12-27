const { query } = require('../../config/db');

async function productoPorTipo(tipoPorton) {
  const { rows } = await query(
    `SELECT id, nombre, tipo_porton, modo_precio, factor_consumo, merma_pct
     FROM productos
     WHERE activo AND modo_precio = 'POR_M2' AND tipo_porton = $1
     ORDER BY id
     LIMIT 1`,
    [tipoPorton],
  );
  return rows[0] || null;
}

/** La madera y su precio por m² para ese producto (precio_m2 es null si el Admin no lo definió). */
async function maderaConPrecio(productoId, maderaId) {
  const { rows } = await query(
    `SELECT m.id, m.especie, m.espesor_pulg, m.material, m.stock_actual_m2, m.activo, pp.precio_m2
     FROM inventario_madera m
     LEFT JOIN precios_porton pp ON pp.madera_id = m.id AND pp.producto_id = $1
     WHERE m.id = $2`,
    [productoId, maderaId],
  );
  return rows[0] || null;
}

/** Maderas activas (y el aluminio) que tienen precio para ese producto: las que Ventas puede proponer. */
async function maderasConPrecio(productoId) {
  const { rows } = await query(
    `SELECT m.id, m.especie, m.espesor_pulg, m.material, m.stock_actual_m2, pp.precio_m2
     FROM precios_porton pp
     JOIN inventario_madera m ON m.id = pp.madera_id
     WHERE pp.producto_id = $1 AND m.activo
     ORDER BY m.material, m.especie, m.espesor_pulg`,
    [productoId],
  );
  return rows;
}

async function accesoriosActivosPorCodigo(codigos) {
  const { rows } = await query(
    `SELECT id, codigo, nombre, tipo_adicional, precio, tipo_porton_compatible
     FROM accesorios
     WHERE activo AND codigo = ANY($1::text[])
     ORDER BY id`,
    [codigos],
  );
  return rows;
}

/** Accesorios activos compatibles con un tipo de portón (los de cualquier tipo y los propios), con su precio o NULL. */
async function accesoriosCompatibles(tipoPorton) {
  const { rows } = await query(
    `SELECT codigo, nombre, precio
     FROM accesorios
     WHERE activo AND tipo_adicional = 'ACCESORIO' AND (tipo_porton_compatible IS NULL OR tipo_porton_compatible = $1)
     ORDER BY tipo_porton_compatible NULLS LAST, id`,
    [tipoPorton],
  );
  return rows;
}

/** Parque activo del catálogo (precio fijo) por su código, o null. */
async function parquePorCodigo(codigo) {
  const { rows } = await query(
    `SELECT id, codigo, nombre, linea, precio_fijo
     FROM productos
     WHERE activo AND modo_precio = 'FIJO' AND codigo = $1`,
    [codigo],
  );
  return rows[0] || null;
}

module.exports = { productoPorTipo, parquePorCodigo, maderaConPrecio, maderasConPrecio, accesoriosActivosPorCodigo, accesoriosCompatibles };
