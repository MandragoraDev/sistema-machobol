import { Link } from 'react-router';
import { useApi } from '../../hooks/useApi.js';
import { Indicador, Tarjeta, claseEnlace } from '../../components/ui.jsx';
import { formatearBs } from '../../utils/formato.js';

/** Ventas para Admin y Ventas: reuniones por agendar, reuniones próximas y lo cobrado en el mes. */
export default function ResumenVentas({ className = '' }) {
  const { datos } = useApi('/ventas/resumen');

  return (
    <Tarjeta titulo="Ventas" acciones={<Link to="/ventas" className={claseEnlace}>Ver ventas</Link>} className={className}>
      {!datos ? (
        <p className="text-sm text-stone-500">Cargando…</p>
      ) : (
        <div className="@container">
          <dl className="grid grid-cols-2 gap-3 @lg:grid-cols-3">
            <Indicador
              etiqueta="Reuniones por agendar"
              valor={datos.reuniones_por_agendar}
              detalle="Pedidas por WhatsApp"
              tono={datos.reuniones_por_agendar > 0 ? 'alerta' : 'neutro'}
            />
            <Indicador etiqueta="Reuniones próximas" valor={datos.reuniones_proximas} detalle="Ya agendadas" />
            <Indicador
              etiqueta="Cobrado este mes"
              valor={`${formatearBs(datos.ventas_mes.total)} Bs`}
              detalle={datos.ventas_mes.pagos === 1 ? '1 pago' : `${datos.ventas_mes.pagos} pagos`}
              className="col-span-2 @lg:col-span-1"
            />
          </dl>
        </div>
      )}
    </Tarjeta>
  );
}
