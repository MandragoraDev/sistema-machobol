import { useState } from 'react';
import { useAuth } from '../auth/AuthContext.jsx';
import { useApi } from '../../hooks/useApi.js';
import { Alerta, ErrorApi } from '../../components/ui.jsx';
import { formatearBs, formatearDia, formatearFechaHora, formatearTelefono } from '../../utils/formato.js';
import AccionesVenta from '../ventas/AccionesVenta.jsx';
import AnularPedido, { ESTADOS_ANULABLES } from '../ventas/AnularPedido.jsx';
import CuentaPedido from '../ventas/CuentaPedido.jsx';
import DescargarProforma from '../ventas/DescargarProforma.jsx';
import EnviarCotizacion from '../ventas/EnviarCotizacion.jsx';
import AccionesPedido from './AccionesPedido.jsx';
import EstadoPedido from './EstadoPedido.jsx';
import HistorialPedido from './HistorialPedido.jsx';
import ProgresoFases from './ProgresoFases.jsx';
import { describirProducto } from './producto.js';

function Dato({ etiqueta, children }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs uppercase tracking-wide text-stone-500">{etiqueta}</dt>
      <dd className="text-sm text-stone-800">{children}</dd>
    </div>
  );
}

// Antes de la producción: la venta (reunión, precio acordado, anticipo). Después: la logística (fases, instalación).
const ESTADOS_VENTA = ['COTIZADO', 'REUNION_SOLICITADA', 'REUNION_AGENDADA'];
// Un portón pedido por WhatsApp que espera el precio de Ventas: antes de la venta.
const POR_COTIZAR = 'COTIZACION_SOLICITADA';

/** Precio del pedido: por cotizar (Ventas arma la propuesta), cotizado por Ventas, referencial o acordado. */
function Precio({ pedido }) {
  if (pedido.estado === POR_COTIZAR) {
    return (
      <Dato etiqueta="Precio">
        <span className="font-medium text-amber-800">Por cotizar</span>
        <span className="block text-xs text-stone-500">Falta la propuesta de Ventas</span>
      </Dato>
    );
  }
  const base = pedido.cotizacion ? 'Precio cotizado' : 'Precio referencial';
  return (
    <Dato etiqueta={pedido.precio_acordado ? 'Precio acordado' : base}>
      <span className="font-medium tabular-nums">{formatearBs(pedido.total_final)} Bs</span>
      {pedido.precio_acordado && (
        <span className="block text-xs text-stone-500">
          Cotizado: {formatearBs(pedido.cotizacion?.precio ?? pedido.total_exacto)} Bs
        </span>
      )}
      {pedido.cotizacion && !pedido.precio_acordado && (
        <span className="block text-xs text-stone-500">
          Por {pedido.cotizacion.por ?? 'Ventas'}, el {formatearFechaHora(pedido.cotizacion.en)}
        </span>
      )}
    </Dato>
  );
}

/** Dónde se instala: la dirección que escribió el cliente y el enlace a la ubicación que envió por WhatsApp. */
function Lugar({ instalacion }) {
  if (!instalacion.direccion && !instalacion.ubicacion) return null;
  return (
    <span className="block text-xs text-stone-600">
      {instalacion.direccion}
      {instalacion.ubicacion && (
        <>
          {instalacion.direccion && ' · '}
          <a href={instalacion.ubicacion.maps_url} target="_blank" rel="noopener noreferrer" className="text-primary underline-offset-2 hover:underline">
            Ver en Google Maps
          </a>
        </>
      )}
    </span>
  );
}

/** Bloque de la ficha. Es un contenedor de consulta (@container): su contenido se acomoda al ancho del bloque. */
function Seccion({ titulo, children }) {
  return (
    <section className="@container rounded-lg border border-stone-200 bg-stone-50/70 p-4">
      <h3 className="mb-3 text-sm font-semibold text-primary">{titulo}</h3>
      {children}
    </section>
  );
}

/**
 * Ficha de un pedido: datos, venta, pagos, etapa, acciones según el rol y su historial completo (trazabilidad).
 * Se adapta al ancho que le da la página (container queries): en Ventas, con espacio, venta y pagos van lado a lado;
 * en la columna angosta de Logística, uno debajo del otro.
 */
export default function DetallePedido({ codigo, onCambio, onCerrar, id }) {
  const { usuario } = useAuth();
  const { datos: pedido, error, recargar } = useApi(`/logistica/pedidos/${codigo}`);
  const [aviso, setAviso] = useState(null);

  const alTerminar = (mensaje, tipo = 'exito') => {
    setAviso({ mensaje, tipo });
    recargar();
    onCambio();
  };
  const enVenta = pedido && ESTADOS_VENTA.includes(pedido.estado);
  const porCotizar = pedido?.estado === POR_COTIZAR;
  const vendeOAdministra = ['ADMIN', 'VENTAS'].includes(usuario.rol);
  const anulable = pedido && usuario.rol === 'ADMIN' && ESTADOS_ANULABLES.includes(pedido.estado);
  // La proforma existe desde que hay cotización; la de un pedido anulado ya no sirve.
  const conProforma = pedido && vendeOAdministra && !porCotizar && pedido.estado !== 'CANCELADO';
  // Quién anuló el pedido, cuándo y por qué (la última entrada del historial que lo dejó cancelado).
  const anulacion = pedido?.estado === 'CANCELADO' ? pedido.historial.findLast((h) => h.estado_nuevo === 'CANCELADO') : null;

  return (
    <article id={id} className="@container min-w-0 scroll-mt-6 rounded-lg border border-primary/15 bg-white p-5 shadow-sm">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-lg font-semibold text-primary">Pedido {codigo}</h2>
          {pedido && <EstadoPedido estado={pedido.estado} nombre={pedido.estado_nombre} />}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
          {conProforma && <DescargarProforma codigo={codigo} />}
          {anulable && <AnularPedido key={pedido.estado} pedido={pedido} onHecho={alTerminar} />}
          <button type="button" onClick={onCerrar} className="text-sm text-stone-500 hover:text-primary" aria-label="Cerrar la ficha del pedido">
            Cerrar ✕
          </button>
        </div>
      </header>

      <ErrorApi error={error} />
      {!pedido ? (
        !error && <p className="mt-4 text-sm text-stone-500">Cargando…</p>
      ) : (
        <div className="mt-4 space-y-5">
          <ProgresoFases estado={pedido.estado} fase={pedido.fase} />

          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 @3xl:grid-cols-3 @6xl:grid-cols-6">
            <Dato etiqueta="Cliente">{pedido.cliente.nombre || 'Sin nombre'}</Dato>
            <Dato etiqueta="WhatsApp">
              <a
                href={`https://wa.me/${pedido.cliente.wa_id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline-offset-2 hover:underline"
                title="Abrir el chat con el cliente en WhatsApp"
              >
                {formatearTelefono(pedido.cliente.wa_id)}
              </a>
            </Dato>
            <Dato etiqueta={pedido.producto.tipo_porton ? 'Portón' : 'Parque'}>
              {describirProducto({
                producto: pedido.producto.nombre,
                tipo_porton: pedido.producto.tipo_porton,
                madera: pedido.madera?.nombre,
                ancho_m: pedido.ancho_m,
                alto_m: pedido.alto_m,
              })}
              {pedido.producto.linea && <span className="block text-xs text-stone-500">{pedido.producto.linea}</span>}
              {pedido.diseno && <span className="block text-xs text-stone-500">Diseño: {pedido.diseno.nombre}</span>}
              {pedido.adicionales.some((a) => a.tipo_adicional === 'ACCESORIO') && (
                <span className="block text-xs text-stone-500">
                  Con {pedido.adicionales.filter((a) => a.tipo_adicional === 'ACCESORIO').map((a) => a.nombre.toLowerCase()).join(' y ')}
                </span>
              )}
            </Dato>
            <Precio pedido={pedido} />
            <Dato etiqueta="Reunión">
              {pedido.reunion.fecha ? formatearFechaHora(pedido.reunion.fecha) : pedido.reunion.preferencia ? 'Por agendar' : '—'}
              {pedido.reunion.preferencia && <span className="block text-xs text-stone-500">Prefiere: {pedido.reunion.preferencia}</span>}
            </Dato>
            <Dato etiqueta="Instalación">
              {pedido.fecha_instalacion ? formatearDia(pedido.fecha_instalacion) : 'Sin programar'}
              {pedido.fuera_ciudad && <span className="block text-xs text-stone-500">Fuera de la ciudad: traslado a acordar</span>}
              <Lugar instalacion={pedido.instalacion} />
            </Dato>
          </dl>

          {aviso && <Alerta tipo={aviso.tipo}>{aviso.mensaje}</Alerta>}
          {anulacion && (
            <Alerta>
              Pedido anulado el {formatearFechaHora(anulacion.creado_en)}{anulacion.usuario && ` por ${anulacion.usuario}`}.{' '}
              {anulacion.motivo?.replace(/^Pedido anulado\.\s*/, '')}
            </Alerta>
          )}

          <div className="grid items-start gap-5 @4xl:grid-cols-2">
            {porCotizar && vendeOAdministra && (
              <Seccion titulo="Cotización">
                <EnviarCotizacion pedido={pedido} onHecho={alTerminar} />
              </Seccion>
            )}
            {enVenta && vendeOAdministra && (
              <Seccion titulo="Venta">
                <AccionesVenta key={`${pedido.estado}-${pedido.total_final}-${pedido.reunion.fecha}-${pedido.cuenta.pagado}`} pedido={pedido} rol={usuario.rol} onHecho={alTerminar} />
              </Seccion>
            )}
            {!enVenta && !porCotizar && !anulacion && (
              <Seccion titulo="Etapa">
                <AccionesPedido
                  key={`${pedido.estado}-${pedido.fase?.orden}-${pedido.fecha_instalacion}`}
                  pedido={pedido}
                  rol={usuario.rol}
                  onHecho={alTerminar}
                />
              </Seccion>
            )}
            {/* Sin precio todavía no hay pagos: los registra el Admin después de la cotización. */}
            {!porCotizar && (
              <Seccion titulo="Pagos">
                <CuentaPedido key={`${pedido.cuenta.pagado}-${pedido.cuenta.pagos.length}-${pedido.total_final}`} pedido={pedido} rol={usuario.rol} onHecho={alTerminar} />
              </Seccion>
            )}
          </div>

          <Seccion titulo="Historial (trazabilidad)">
            <HistorialPedido entradas={pedido.historial} />
          </Seccion>
        </div>
      )}
    </article>
  );
}
