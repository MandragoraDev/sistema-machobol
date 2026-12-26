import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useApi } from '../../hooks/useApi.js';
import { EncabezadoPagina, ErrorApi, claseControl } from '../../components/ui.jsx';
import { formatearBs, formatearFechaHora } from '../../utils/formato.js';
import DetallePedido from '../logistica/DetallePedido.jsx';
import EstadoPedido from '../logistica/EstadoPedido.jsx';
import { describirProducto } from '../logistica/producto.js';

const FILTROS = [
  { valor: '', texto: 'Todas las etapas de venta' },
  { valor: 'COTIZACION_SOLICITADA', texto: 'Por cotizar' },
  { valor: 'REUNION_SOLICITADA', texto: 'Reunión por agendar' },
  { valor: 'REUNION_AGENDADA', texto: 'Reunión agendada' },
  { valor: 'COTIZADO', texto: 'Solo cotizados' },
  { valor: 'REVISION_STOCK', texto: 'Esperan madera' },
  { valor: 'CANCELADO', texto: 'Anulados' },
];

// Con la lista y la ficha lado a lado (pantallas de 64rem o más), elegir un pedido no necesita desplazar la página.
const ID_FICHA = 'ficha-pedido';
const LADO_A_LADO = '(min-width: 64rem)';

function Reunion({ reunion }) {
  if (reunion.fecha) return <span className="text-primary">Reunión: {formatearFechaHora(reunion.fecha)}</span>;
  if (reunion.preferencia) return <span className="text-amber-800">Prefiere: {reunion.preferencia}</span>;
  return <span className="text-stone-400">Sin reunión pedida</span>;
}

function TarjetaPedido({ pedido, activo, onElegir }) {
  return (
    <li>
      <button
        type="button"
        onClick={onElegir}
        aria-current={activo ? 'true' : undefined}
        className={`w-full rounded-lg border border-l-4 bg-white px-4 py-3 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
          activo
            ? 'border-primary/30 border-l-primary shadow-md'
            : 'border-stone-200 border-l-transparent hover:border-primary/30 hover:border-l-primary/40 hover:shadow-sm'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <span className="font-semibold text-primary">{pedido.codigo}</span>
          <EstadoPedido estado={pedido.estado} nombre={pedido.estado_nombre} />
        </div>
        <p className="mt-1 truncate text-sm text-stone-800">
          {pedido.cliente.nombre || 'Sin nombre'} <span className="text-stone-500">· +{pedido.cliente.wa_id}</span>
        </p>
        <p className="text-sm text-stone-600">
          {describirProducto(pedido.porton)}
          {pedido.porton.diseno && ` · ${pedido.porton.diseno}`}
          {pedido.fuera_ciudad && ' · fuera de la ciudad'}
        </p>
        <div className="mt-2 flex items-end justify-between gap-3">
          <p className="min-w-0 text-xs">
            {pedido.estado === 'COTIZACION_SOLICITADA'
              ? <span className="text-amber-800">Pedido {formatearFechaHora(pedido.creado_en)}: armar la propuesta</span>
              : <Reunion reunion={pedido.reunion} />}
          </p>
          <p className="whitespace-nowrap text-right text-sm font-medium tabular-nums text-stone-800">
            {pedido.precio_acordado === null ? <span className="text-amber-800">Por cotizar</span> : `${formatearBs(pedido.precio_acordado)} Bs`}
            {Number(pedido.pagado) > 0 && (
              <span className="block text-xs font-normal text-accent">Pagado {formatearBs(pedido.pagado)}</span>
            )}
          </p>
        </div>
      </button>
    </li>
  );
}

function SinSeleccion() {
  return (
    <div className="hidden rounded-lg border border-dashed border-stone-300 bg-white/60 p-10 text-center lg:block">
      <p className="font-medium text-primary">Elige un pedido de la lista</p>
      <p className="mt-1 text-sm text-stone-600">
        En su ficha se envía la cotización de un portón, se agenda la reunión, se registra el precio acordado y los pagos,
        y se inicia la producción.
      </p>
    </div>
  );
}

/**
 * Ventas: cotizaciones y reuniones con los clientes, antes de la producción. Como una bandeja de entrada: a la
 * izquierda los pedidos (primero los portones por cotizar y después las reuniones por agendar) y a la derecha la ficha.
 */
export default function VentasPage() {
  // Desde el Dashboard se llega con ?pedido=MCH-…: la ficha de ese pedido ya abierta.
  const [parametros] = useSearchParams();
  const [filtro, setFiltro] = useState('');
  const [seleccionado, setSeleccionado] = useState(() => parametros.get('pedido'));
  const lista = useApi('/ventas/pedidos', { estado: filtro || undefined });
  const pedidos = lista.datos;

  function elegir(codigo) {
    setSeleccionado(codigo);
    // En pantallas angostas la ficha queda debajo de la lista: se lleva la vista hasta ella.
    if (!window.matchMedia(LADO_A_LADO).matches) {
      requestAnimationFrame(() => document.getElementById(ID_FICHA)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  }

  return (
    <div className="space-y-6">
      <EncabezadoPagina
        titulo="Ventas"
        descripcion="Cotizaciones y reuniones con los clientes. Los portones pedidos por WhatsApp llegan aquí para que armes la propuesta (material, accesorios y precio); el bot nunca cobra: el anticipo y los pagos se acuerdan en la reunión."
        acciones={
          <select value={filtro} onChange={(e) => setFiltro(e.target.value)} className={claseControl} aria-label="Filtrar por etapa">
            {FILTROS.map((f) => <option key={f.valor} value={f.valor}>{f.texto}</option>)}
          </select>
        }
      />

      <ErrorApi error={lista.error} />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(18rem,24rem)_minmax(0,1fr)]">
        <section
          aria-label="Pedidos en etapa de venta"
          className="space-y-2 lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto lg:pr-1"
        >
          {!pedidos ? (
            !lista.error && <p className="text-sm text-stone-500">Cargando…</p>
          ) : pedidos.length === 0 ? (
            <p className="rounded-lg border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-600">
              No hay pedidos en esta etapa.
            </p>
          ) : (
            <>
              <p className="px-1 text-xs text-stone-500">
                {pedidos.length === 1 ? '1 pedido' : `${pedidos.length} pedidos`}
                {!filtro && ' · primero los portones por cotizar y las reuniones por agendar'}
              </p>
              <ul className="space-y-2">
                {pedidos.map((p) => (
                  <TarjetaPedido key={p.codigo} pedido={p} activo={seleccionado === p.codigo} onElegir={() => elegir(p.codigo)} />
                ))}
              </ul>
            </>
          )}
        </section>

        {seleccionado ? (
          <DetallePedido
            key={seleccionado}
            id={ID_FICHA}
            codigo={seleccionado}
            onCambio={lista.recargar}
            onCerrar={() => setSeleccionado(null)}
          />
        ) : (
          <SinSeleccion />
        )}
      </div>
    </div>
  );
}
