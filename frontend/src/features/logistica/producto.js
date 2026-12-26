const METROS = new Intl.NumberFormat('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const TIPO = { CORREDIZO: 'Corredizo', BATIENTE: 'Batiente', ELEVADIZO: 'Elevadizo' };

/**
 * Qué se pidió, en una línea: "Corredizo · Cedro 1″ · 4,00 × 2,20 m" para un portón (se cotiza por medidas) o
 * "Parque Mini Kinder" para un parque del catálogo (precio fijo, sin medidas).
 */
export function describirProducto({ producto, tipo_porton, madera, ancho_m, alto_m }) {
  if (!tipo_porton) return [producto, madera].filter(Boolean).join(' · ');
  return [TIPO[tipo_porton] ?? tipo_porton, madera, `${METROS.format(ancho_m)} × ${METROS.format(alto_m)} m`]
    .filter(Boolean)
    .join(' · ');
}
