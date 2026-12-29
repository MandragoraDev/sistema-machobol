import { formatearNumero } from '../../utils/formato.js';

/** Detalle de un movimiento de inventario: la troca de un ingreso, el pedido de una salida o el motivo de un ajuste. */
export function detalleMovimiento(m) {
  if (m.tipo === 'INGRESO') {
    const troca = `${m.piezas} × ${formatearNumero(m.ancho_pulg)}″ × ${formatearNumero(m.largo_pies)}′`;
    return m.motivo ? `${troca} · ${m.motivo}` : troca;
  }
  if (m.tipo === 'SALIDA') return `Pedido ${m.pedido_codigo ?? `#${m.pedido_id}`}`;
  return m.motivo;
}
