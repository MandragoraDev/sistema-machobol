import { useState } from 'react';
import { descargar } from '../../api/client.js';
import { useApi } from '../../hooks/useApi.js';
import { Boton, Campo, EncabezadoPagina, ErrorApi, Tarjeta, claseInput } from '../../components/ui.jsx';
import { formatearBs, formatearFechaHora, formatearM2, hoyIso } from '../../utils/formato.js';

const REPORTES = [
  { tipo: 'cobros', nombre: 'Cobros', descripcion: 'Pagos registrados, por método. Los anulados aparecen marcados y no suman.' },
  { tipo: 'pedidos', nombre: 'Pedidos', descripcion: 'Pedidos creados, con su estado, precios, lo pagado y el saldo.' },
  { tipo: 'madera', nombre: 'Consumo de madera', descripcion: 'Metros cuadrados que salieron del inventario, por tipo de madera.' },
];

const NUMERICOS = ['bs', 'm2', 'entero'];

/** Primer y último día del mes de `fecha` (AAAA-MM-DD). */
function mesDe(fecha) {
  const [anio, mes] = fecha.split('-').map(Number);
  const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  const mm = String(mes).padStart(2, '0');
  return { desde: `${anio}-${mm}-01`, hasta: `${anio}-${mm}-${String(ultimo).padStart(2, '0')}` };
}

function mesAnterior(fecha) {
  const [anio, mes] = fecha.split('-').map(Number);
  return mesDe(mes === 1 ? `${anio - 1}-12-01` : `${anio}-${String(mes - 1).padStart(2, '0')}-01`);
}

function valor(v, tipo) {
  if (v === null || v === undefined || v === '') return '';
  if (tipo === 'bs') return formatearBs(v);
  if (tipo === 'm2') return formatearM2(v).replace(' m²', '');
  if (tipo === 'fecha') return formatearFechaHora(v);
  return String(v);
}

/** Tabla de un reporte: alinea los números a la derecha, resalta los totales y atenúa lo anulado. */
function TablaReporte({ columnas, filas }) {
  if (filas.length === 0) {
    return <p className="text-sm text-stone-500">Sin registros en el período.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs uppercase tracking-wide text-stone-500">
          <tr>
            {columnas.map((c) => (
              <th key={c.clave} scope="col" className={`whitespace-nowrap py-2 pr-4 font-medium ${NUMERICOS.includes(c.tipo) ? 'text-right' : ''}`}>
                {c.titulo}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-200">
          {filas.map((fila, i) => (
            <tr key={i} className={`${fila._total ? 'border-t-2 border-primary/40 font-semibold' : ''} ${fila._tenue ? 'text-stone-400' : 'text-stone-800'}`}>
              {columnas.map((c) => (
                <td key={c.clave} className={`py-2 pr-4 ${NUMERICOS.includes(c.tipo) ? 'whitespace-nowrap text-right tabular-nums' : ''} ${c.tipo === 'fecha' ? 'whitespace-nowrap' : ''}`}>
                  {valor(fila[c.clave], c.tipo)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Reportes del Administrador (R-16): cobros, pedidos y consumo de madera en un rango de fechas (por defecto, el mes
 * actual), con vista previa y exportación a CSV (Excel en español) y PDF. Lo que se ve es lo mismo que se exporta.
 */
export default function ReportesPage() {
  const [tipo, setTipo] = useState('cobros');
  const [rango, setRango] = useState(() => mesDe(hoyIso()));
  const [exportando, setExportando] = useState(null);
  const [errorExportar, setErrorExportar] = useState(null);
  const rangoValido = rango.desde && rango.hasta && rango.desde <= rango.hasta;
  const reporte = useApi(rangoValido ? `/reportes/${tipo}` : null, rango);
  const datos = reporte.datos?.reporte === tipo ? reporte.datos : null;
  const actual = REPORTES.find((r) => r.tipo === tipo);

  async function exportar(formato) {
    setErrorExportar(null);
    setExportando(formato);
    try {
      await descargar(`/reportes/${tipo}/${formato}`, { query: rango });
    } catch (err) {
      setErrorExportar(err);
    } finally {
      setExportando(null);
    }
  }

  return (
    <div className="space-y-6">
      <EncabezadoPagina
        titulo="Reportes"
        descripcion="Cobros, pedidos y consumo de madera en un rango de fechas (hora de Bolivia). Se exportan a Excel (CSV) y a PDF."
      />

      <Tarjeta>
        <div className="flex flex-wrap items-end gap-4">
          <div role="tablist" aria-label="Reporte" className="flex flex-wrap gap-1 rounded-lg bg-surface/70 p-1">
            {REPORTES.map((r) => (
              <button
                key={r.tipo}
                type="button"
                role="tab"
                aria-selected={tipo === r.tipo}
                onClick={() => setTipo(r.tipo)}
                className={`rounded-md px-3 py-1.5 text-sm transition ${tipo === r.tipo ? 'bg-white font-medium text-primary shadow-sm' : 'text-stone-600 hover:text-primary'}`}
              >
                {r.nombre}
              </button>
            ))}
          </div>
          <div className="w-40">
            <Campo etiqueta="Desde">
              <input type="date" value={rango.desde} max={rango.hasta} onChange={(e) => setRango({ ...rango, desde: e.target.value })} className={claseInput} />
            </Campo>
          </div>
          <div className="w-40">
            <Campo etiqueta="Hasta">
              <input type="date" value={rango.hasta} min={rango.desde} onChange={(e) => setRango({ ...rango, hasta: e.target.value })} className={claseInput} />
            </Campo>
          </div>
          <div className="flex gap-2">
            <Boton variante="secundario" onClick={() => setRango(mesDe(hoyIso()))}>Este mes</Boton>
            <Boton variante="secundario" onClick={() => setRango(mesAnterior(hoyIso()))}>Mes anterior</Boton>
          </div>
          <div className="flex gap-2 sm:ml-auto">
            <Boton onClick={() => exportar('csv')} disabled={!rangoValido || exportando !== null}>
              {exportando === 'csv' ? 'Exportando…' : 'Exportar a Excel (CSV)'}
            </Boton>
            <Boton variante="secundario" onClick={() => exportar('pdf')} disabled={!rangoValido || exportando !== null}>
              {exportando === 'pdf' ? 'Exportando…' : 'Exportar a PDF'}
            </Boton>
          </div>
        </div>
        <p className="mt-3 text-sm text-stone-600">{actual.descripcion}</p>
        {!rangoValido && <p className="mt-2 text-sm text-red-700">La fecha inicial no puede ser posterior a la final.</p>}
        <div className="mt-3 space-y-2">
          <ErrorApi error={reporte.error} />
          <ErrorApi error={errorExportar} />
        </div>
      </Tarjeta>

      {!datos ? (
        rangoValido && !reporte.error && <p className="text-sm text-stone-500">Cargando…</p>
      ) : (
        <>
          <Tarjeta titulo={datos.resumen.titulo}>
            <TablaReporte columnas={datos.resumen.columnas} filas={datos.resumen.filas} />
          </Tarjeta>
          <Tarjeta titulo={`Detalle (${datos.filas.length} ${datos.filas.length === 1 ? 'registro' : 'registros'})`}>
            <TablaReporte columnas={datos.columnas} filas={datos.filas} />
          </Tarjeta>
          <section aria-label="Cómo se calcula" className="text-xs text-stone-500">
            <ul className="list-disc space-y-1 pl-5">
              {datos.notas.map((nota) => <li key={nota}>{nota}</li>)}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
