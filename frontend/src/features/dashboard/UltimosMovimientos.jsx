import { Link } from 'react-router';
import { ErrorApi, Tarjeta, claseEnlace } from '../../components/ui.jsx';
import { formatearDeltaM2, formatearFechaHora, formatearM2, nombreMadera } from '../../utils/formato.js';
import InsigniaMovimiento from '../inventario/InsigniaMovimiento.jsx';
import { detalleMovimiento } from '../inventario/movimientos.js';

/** Los últimos movimientos del kardex, en una tabla compacta (el kardex completo está en Inventario). */
export default function UltimosMovimientos({ movimientos, error, className = '' }) {
  return (
    <Tarjeta
      titulo="Últimos movimientos de madera"
      acciones={<Link to="/inventario" className={claseEnlace}>Ver todos</Link>}
      className={className}
    >
      {error ? (
        <ErrorApi error={error} />
      ) : !movimientos ? (
        <p className="text-sm text-stone-500">Cargando…</p>
      ) : movimientos.length === 0 ? (
        <p className="text-sm text-stone-600">Aún no hay movimientos de inventario.</p>
      ) : (
        <>
        {/* En el celular, una lista: madera, tipo y cantidad; debajo, la fecha y el detalle. */}
        <ul className="divide-y divide-stone-200 md:hidden">
          {movimientos.map((m) => (
            <li key={m.id} className="py-2.5 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate font-medium">{nombreMadera(m)}</span>
                  <InsigniaMovimiento tipo={m.tipo} />
                </span>
                <span className="whitespace-nowrap tabular-nums">{formatearDeltaM2(m.cantidad_m2)}</span>
              </div>
              <p className="mt-0.5 truncate text-xs text-stone-500">{formatearFechaHora(m.creado_en)} · {detalleMovimiento(m)}</p>
            </li>
          ))}
        </ul>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-stone-500">
              <tr>
                <th className="py-2 pr-4 font-medium">Fecha</th>
                <th className="py-2 pr-4 font-medium">Madera</th>
                <th className="py-2 pr-4 font-medium">Tipo</th>
                <th className="py-2 pr-4 text-right font-medium">Cantidad</th>
                <th className="py-2 pr-4 text-right font-medium">Stock resultante</th>
                <th className="py-2 pr-4 font-medium">Detalle</th>
                <th className="py-2 font-medium">Usuario</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {movimientos.map((m) => (
                <tr key={m.id}>
                  <td className="whitespace-nowrap py-2.5 pr-4">{formatearFechaHora(m.creado_en)}</td>
                  <td className="whitespace-nowrap py-2.5 pr-4 font-medium">{nombreMadera(m)}</td>
                  <td className="py-2.5 pr-4"><InsigniaMovimiento tipo={m.tipo} /></td>
                  <td className="whitespace-nowrap py-2.5 pr-4 text-right tabular-nums">{formatearDeltaM2(m.cantidad_m2)}</td>
                  <td className="whitespace-nowrap py-2.5 pr-4 text-right tabular-nums">{formatearM2(m.stock_resultante_m2)}</td>
                  <td className="py-2.5 pr-4 text-stone-600">{detalleMovimiento(m)}</td>
                  <td className="whitespace-nowrap py-2.5">{m.usuario ?? 'Sistema'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </Tarjeta>
  );
}
