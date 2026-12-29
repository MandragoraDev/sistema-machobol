import { useState } from 'react';
import { claseControl } from '../../components/ui.jsx';
import { formatearDia, formatearFechaHora, formatearTelefono, haceDias } from '../../utils/formato.js';
import EstadoPedido from './EstadoPedido.jsx';
import { describirProducto } from './producto.js';

const FILTROS = [
  { valor: '', texto: 'Todos los estados' },
  { valor: 'EN_PRODUCCION', texto: 'En producción' },
  { valor: 'EN_RUTA', texto: 'En ruta / instalación' },
  { valor: 'ENTREGADO', texto: 'Entregados / instalados' },
  { valor: 'REVISION_STOCK', texto: 'Esperan madera' },
];

function inicioDeHoy() {
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  return hoy;
}

/** Una reunión: fecha, pedido (abre la ficha), cliente y producto; con `conEtapa`, también la etapa actual del pedido. */
function FilaReunion({ reunion: r, conEtapa, seleccionado, onSeleccionar }) {
  return (
    <li className={`flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2 ${seleccionado === r.codigo ? 'bg-surface' : ''}`}>
      <span className="w-36 font-medium tabular-nums">{formatearFechaHora(r.reunion.fecha)}</span>
      <button type="button" onClick={() => onSeleccionar(r.codigo)} className="font-medium text-primary underline-offset-2 hover:underline">
        {r.codigo}
      </button>
      <span>{r.cliente.nombre || formatearTelefono(r.cliente.wa_id)}</span>
      <span className="text-stone-600">{describirProducto(r.porton)}</span>
      {conEtapa && <EstadoPedido estado={r.estado} nombre={r.estado_nombre} />}
    </li>
  );
}

/**
 * Reuniones con clientes: las próximas (desde hoy), de la más cercana a la más lejana; y, plegadas, las pasadas, de la
 * más reciente a la más antigua, con la etapa en la que está ahora el pedido (también las de pedidos ya entregados o
 * anulados), para revisar con quién y cuándo fue cada una.
 */
function Reuniones({ reuniones, seleccionado, onSeleccionar }) {
  const [busqueda, setBusqueda] = useState('');
  const hoy = inicioDeHoy();
  // La API las devuelve de la más reciente a la más antigua.
  const proximas = reuniones.filter((r) => new Date(r.reunion.fecha) >= hoy).reverse();
  const pasadas = reuniones.filter((r) => new Date(r.reunion.fecha) < hoy);
  const texto = busqueda.trim().toLowerCase();
  const encontradas = texto
    ? pasadas.filter((r) => `${r.codigo} ${r.cliente.nombre ?? ''} ${r.cliente.wa_id}`.toLowerCase().includes(texto))
    : pasadas;
  const fila = (r, conEtapa) => (
    <FilaReunion key={r.codigo} reunion={r} conEtapa={conEtapa} seleccionado={seleccionado} onSeleccionar={onSeleccionar} />
  );

  return (
    <div className="mb-6">
      <h2 className="mb-2 font-semibold text-primary">Reuniones con clientes</h2>
      {proximas.length === 0 ? (
        <p className="text-sm text-stone-600">No hay reuniones agendadas desde hoy.</p>
      ) : (
        <ul className="divide-y divide-stone-200 text-sm">
          {proximas.map((r) => fila(r, r.estado !== 'REUNION_AGENDADA'))}
        </ul>
      )}
      {pasadas.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-stone-700">Reuniones pasadas ({pasadas.length})</summary>
          <input
            type="search"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por cliente, teléfono o pedido"
            aria-label="Buscar en las reuniones pasadas"
            className={`${claseControl} mt-3 w-full max-w-sm`}
          />
          {encontradas.length === 0 ? (
            <p className="mt-2 text-stone-600">Ninguna reunión pasada coincide con la búsqueda.</p>
          ) : (
            <ul className="mt-2 max-h-96 divide-y divide-stone-200 overflow-y-auto">{encontradas.map((r) => fila(r, true))}</ul>
          )}
        </details>
      )}
    </div>
  );
}

/** Calendario logístico en tabla: primero las instalaciones programadas, por fecha; luego las que no tienen fecha. */
export default function CalendarioLogistico({ pedidos, reuniones, seleccionado, onSeleccionar }) {
  const [filtro, setFiltro] = useState('');
  const filas = filtro ? pedidos.filter((p) => p.estado === filtro) : pedidos;

  return (
    <div className="rounded-lg border border-primary/15 bg-white p-5 shadow-sm">
      {/* `reuniones` es null para el Taller (no tiene acceso a Ventas) y mientras se cargan. */}
      {reuniones && <Reuniones reuniones={reuniones} seleccionado={seleccionado} onSeleccionar={onSeleccionar} />}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-primary">Instalaciones y etapas</h2>
        <select value={filtro} onChange={(e) => setFiltro(e.target.value)} className={claseControl} aria-label="Filtrar por estado">
          {FILTROS.map((f) => <option key={f.valor} value={f.valor}>{f.texto}</option>)}
        </select>
      </div>
      {filas.length === 0 ? (
        <p className="text-sm text-stone-600">
          {pedidos.length === 0 ? 'Todavía no hay pedidos en producción.' : 'No hay pedidos con este filtro.'}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-stone-500">
              <tr>
                <th className="py-2 pr-4 font-medium">Instalación</th>
                <th className="py-2 pr-4 font-medium">Pedido</th>
                <th className="py-2 pr-4 font-medium">Cliente</th>
                <th className="py-2 pr-4 font-medium">Producto</th>
                <th className="py-2 pr-4 font-medium">Etapa</th>
                <th className="py-2 pr-4 font-medium">En la etapa</th>
                <th className="py-2 font-medium">Primer pago</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {filas.map((p) => (
                <tr key={p.codigo} className={seleccionado === p.codigo ? 'bg-surface' : ''}>
                  <td className="whitespace-nowrap py-3 pr-4 font-medium">
                    {p.fecha_instalacion ? formatearDia(p.fecha_instalacion) : <span className="text-stone-400">Sin programar</span>}
                  </td>
                  <td className="whitespace-nowrap py-3 pr-4">
                    <button type="button" onClick={() => onSeleccionar(p.codigo)} className="font-medium text-primary underline-offset-2 hover:underline">
                      {p.codigo}
                    </button>
                  </td>
                  <td className="min-w-36 py-3 pr-4">{p.cliente.nombre || formatearTelefono(p.cliente.wa_id)}</td>
                  <td className="min-w-44 py-3 pr-4 text-stone-600">{describirProducto(p.porton)}</td>
                  <td className="py-3 pr-4">
                    <EstadoPedido estado={p.estado} nombre={p.estado_nombre} />
                    {p.fase && p.estado === 'EN_PRODUCCION' && <span className="ml-2 text-xs text-stone-600">Fase {p.fase.orden}: {p.fase.nombre}</span>}
                  </td>
                  <td className="whitespace-nowrap py-3 pr-4 text-stone-600">{p.en_etapa_desde ? haceDias(p.en_etapa_desde) : '—'}</td>
                  <td className="whitespace-nowrap py-3 text-stone-600">{p.pagado_en ? formatearFechaHora(p.pagado_en) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
