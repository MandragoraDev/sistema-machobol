import { Link } from 'react-router';
import { useApi } from '../../hooks/useApi.js';
import { ErrorApi, Tarjeta, claseEnlace } from '../../components/ui.jsx';
import { describirProducto } from '../logistica/producto.js';

const DIA_SEMANA = new Intl.DateTimeFormat('es-BO', { weekday: 'short' });
const DIA_MES = new Intl.DateTimeFormat('es-BO', { day: 'numeric', month: 'short' });
const HORA = new Intl.DateTimeFormat('es-BO', { hour: 'numeric', minute: '2-digit' });
const MAXIMO = 4;
const claseFila = '-mx-2 flex items-center gap-3 rounded-md px-2 py-1.5 hover:bg-surface/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40';

function inicioDelDia(fecha) {
  const dia = new Date(fecha);
  dia.setHours(0, 0, 0, 0);
  return dia;
}

/** "Hoy", "Mañana" o el día de la semana ("jue."). */
function cuando(fecha, hoy) {
  const dias = Math.round((inicioDelDia(fecha) - hoy) / 86_400_000);
  if (dias === 0) return 'Hoy';
  if (dias === 1) return 'Mañana';
  return DIA_SEMANA.format(fecha);
}

function Lista({ titulo, vacio, cantidad, children }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-500">
        {titulo} {cantidad > 0 && <span className="font-normal normal-case tracking-normal">({cantidad})</span>}
      </h3>
      {cantidad === 0 ? <p className="text-sm text-stone-600">{vacio}</p> : <ul className="space-y-1">{children}</ul>}
      {cantidad > MAXIMO && <p className="mt-2 text-xs text-stone-500">y {cantidad - MAXIMO} más en Ventas.</p>}
    </section>
  );
}

/**
 * Agenda de Ventas para el Dashboard: las reuniones agendadas desde hoy, en orden, y las que los clientes pidieron por
 * WhatsApp y todavía no tienen fecha. Cada una abre la ficha del pedido en Ventas.
 */
export default function AgendaReuniones({ className = '' }) {
  const { datos, error } = useApi('/ventas/pedidos');
  const hoy = inicioDelDia(new Date());
  const pedidos = datos ?? [];
  const proximas = pedidos
    .filter((p) => p.estado === 'REUNION_AGENDADA' && p.reunion.fecha && new Date(p.reunion.fecha) >= hoy)
    .sort((a, b) => new Date(a.reunion.fecha) - new Date(b.reunion.fecha));
  const porAgendar = pedidos.filter((p) => p.estado === 'REUNION_SOLICITADA');

  return (
    <Tarjeta
      titulo="Reuniones con clientes"
      acciones={<Link to="/ventas" className={claseEnlace}>Ir a Ventas</Link>}
      className={className}
    >
      {error ? (
        <ErrorApi error={error} />
      ) : !datos ? (
        <p className="text-sm text-stone-500">Cargando…</p>
      ) : (
        <div className="@container">
          <div className="grid grid-cols-1 gap-6 @2xl:grid-cols-2">
            <Lista titulo="Próximas" vacio="No hay reuniones agendadas." cantidad={proximas.length}>
              {proximas.slice(0, MAXIMO).map((p) => {
                const fecha = new Date(p.reunion.fecha);
                return (
                  <li key={p.codigo}>
                    <Link to={`/ventas?pedido=${p.codigo}`} className={claseFila}>
                      <span className="w-16 shrink-0 rounded-md bg-primary/10 py-1 text-center text-primary">
                        <span className="block text-[0.65rem] font-semibold uppercase tracking-wide">{cuando(fecha, hoy)}</span>
                        <span className="block text-sm font-semibold">{DIA_MES.format(fecha)}</span>
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-stone-800">
                          {HORA.format(fecha)} · {p.cliente.nombre || 'Sin nombre'}
                        </span>
                        <span className="block truncate text-xs text-stone-500">{p.codigo} · {describirProducto(p.porton)}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </Lista>

            <Lista titulo="Por agendar" vacio="Ningún cliente espera que le agenden una reunión." cantidad={porAgendar.length}>
              {porAgendar.slice(0, MAXIMO).map((p) => (
                <li key={p.codigo}>
                  <Link to={`/ventas?pedido=${p.codigo}`} className={claseFila}>
                    <span className="min-w-0 border-l-2 border-amber-400 pl-3">
                      <span className="block truncate text-sm font-medium text-stone-800">
                        {p.cliente.nombre || 'Sin nombre'} <span className="font-normal text-stone-500">· {p.codigo}</span>
                      </span>
                      <span className="block truncate text-xs text-amber-800">
                        {p.reunion.preferencia ? `Prefiere: ${p.reunion.preferencia}` : 'Sin preferencia de horario'}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </Lista>
          </div>
        </div>
      )}
    </Tarjeta>
  );
}
