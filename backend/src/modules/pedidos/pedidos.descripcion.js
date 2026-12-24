const { formatearDecimal, nombreMadera } = require('../../utils/formato');

const conY = (partes) => (partes.length > 1 ? `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}` : partes[0]);

/**
 * Qué se cotizó, en una línea, para los avisos al encargado y la cotización que envía Ventas:
 * "Portón Corredizo «Clásico» de 4,00 × 2,20 m en Cedro 1″, con motor corredizo, fuera de la ciudad".
 * `pedido` es el detalle de pedidosRepository.obtenerPorCodigo (con sus adicionales).
 */
function describirPedido(pedido) {
  let texto = pedido.producto;
  if (pedido.diseno_nombre) {
    texto += ` «${pedido.diseno_nombre}»`;
  }
  if (pedido.ancho_m && pedido.alto_m) {
    texto += ` de ${formatearDecimal(pedido.ancho_m)} × ${formatearDecimal(pedido.alto_m)} m`;
  }
  if (pedido.madera_especie) {
    texto += ` en ${nombreMadera({ especie: pedido.madera_especie, espesor_pulg: pedido.madera_espesor_pulg, material: pedido.madera_material })}`;
  }
  const accesorios = (pedido.adicionales ?? [])
    .filter((a) => a.tipo_adicional === 'ACCESORIO')
    .map((a) => `${a.nombre.charAt(0).toLowerCase()}${a.nombre.slice(1)}`);
  if (accesorios.length) texto += `, con ${conY(accesorios)}`;
  if (pedido.fuera_ciudad) texto += ', fuera de la ciudad';
  return texto;
}

module.exports = { describirPedido };
