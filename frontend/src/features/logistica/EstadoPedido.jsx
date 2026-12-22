import { Insignia } from '../../components/ui.jsx';

const TONOS = {
  // Espera el precio de Ventas: el cliente quiere respuesta en menos de 24 h.
  COTIZACION_SOLICITADA: 'alerta',
  REUNION_SOLICITADA: 'alerta',
  REUNION_AGENDADA: 'primario',
  REVISION_STOCK: 'peligro',
  EN_PRODUCCION: 'primario',
  EN_RUTA: 'alerta',
  ENTREGADO: 'exito',
  CANCELADO: 'neutro',
};

export default function EstadoPedido({ estado, nombre }) {
  return <Insignia tono={TONOS[estado] ?? 'neutro'}>{nombre}</Insignia>;
}
