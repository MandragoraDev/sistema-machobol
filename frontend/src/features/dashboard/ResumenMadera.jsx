import { Link } from 'react-router';
import { Indicador, Tarjeta, claseEnlace } from '../../components/ui.jsx';
import { formatearM2, nombreMadera } from '../../utils/formato.js';
import EstadoMadera from '../inventario/EstadoMadera.jsx';

/** Madera para todos los roles: el stock total, cuántas están bajo su mínimo y el estado de cada una. */
export default function ResumenMadera({ inventario, className = '' }) {
  const maderas = inventario?.maderas.filter((m) => m.activo) ?? [];
  const resumen = inventario?.resumen;

  return (
    <Tarjeta titulo="Madera" acciones={<Link to="/inventario" className={claseEnlace}>Ver inventario</Link>} className={className}>
      {!inventario ? (
        <p className="text-sm text-stone-500">Cargando…</p>
      ) : (
        <>
          <div className="@container">
            <dl className="grid grid-cols-2 gap-3 @md:grid-cols-3">
              <Indicador etiqueta="Stock total" valor={formatearM2(resumen.stock_total_m2)} className="col-span-2 @md:col-span-1" />
              <Indicador etiqueta="Tipos activos" valor={resumen.maderas} />
              <Indicador etiqueta="Bajo el mínimo" valor={resumen.bajo_minimo} tono={resumen.bajo_minimo > 0 ? 'peligro' : 'neutro'} />
            </dl>
          </div>
          {maderas.length === 0 ? (
            <p className="mt-4 text-sm text-stone-600">No hay maderas registradas.</p>
          ) : (
            <ul className="mt-3 divide-y divide-stone-200">
              {maderas.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-stone-800">{nombreMadera(m)}</p>
                    <p className="text-xs text-stone-500">
                      {formatearM2(m.stock_actual_m2)} · mínimo {formatearM2(m.stock_minimo_m2)}
                    </p>
                  </div>
                  <EstadoMadera madera={m} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Tarjeta>
  );
}
