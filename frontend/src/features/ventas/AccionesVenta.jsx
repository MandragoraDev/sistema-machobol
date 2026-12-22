import { useId, useState } from 'react';
import { api } from '../../api/client.js';
import { Boton, ErrorApi, claseInput } from '../../components/ui.jsx';
import { aFechaHoraLocal, formatearBs } from '../../utils/formato.js';

/** Un paso de la venta, con su número (o ✓ si ya está hecho). */
function Paso({ numero, titulo, hecho, children }) {
  return (
    <li className="flex gap-3">
      <span
        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
          hecho ? 'bg-accent text-white' : 'bg-primary/10 text-primary'
        }`}
        aria-hidden="true"
      >
        {hecho ? '✓' : numero}
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm font-medium text-stone-800">
          {titulo}
          {hecho && <span className="sr-only"> (hecho)</span>}
        </p>
        {children}
      </div>
    </li>
  );
}

// Los montos llegan como texto exacto ("10868.00"); en centavos se restan sin errores de redondeo.
const centavos = (texto) => Math.round(Number(texto) * 100);
const aMonto = (cent) => (cent / 100).toFixed(2);

function Ayuda({ id, children }) {
  return <p id={id} className="text-xs text-stone-500">{children}</p>;
}

/**
 * Acciones de la venta, antes de la producción, en el orden en que ocurren: agendar la reunión con el cliente
 * (Admin y Ventas), registrar el precio acordado e iniciar la producción (Admin): con el anticipo cubierto, o sin él
 * si en la reunión se acordó otro monto, explicando el motivo.
 */
export default function AccionesVenta({ pedido, rol, onHecho }) {
  const esAdmin = rol === 'ADMIN';
  const ruta = `/ventas/pedidos/${pedido.codigo}`;
  const { cuenta } = pedido;
  const faltaAnticipo = Math.max(0, centavos(cuenta.anticipo_requerido) - centavos(cuenta.pagado));
  const [fecha, setFecha] = useState(pedido.reunion.fecha ? aFechaHoraLocal(pedido.reunion.fecha) : '');
  const [precio, setPrecio] = useState(pedido.total_final);
  const [motivo, setMotivo] = useState('');
  const [motivoInicio, setMotivoInicio] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const ids = {
    fecha: useId(), precio: useId(), motivo: useId(), inicio: useId(), ayudaFecha: useId(), ayudaPrecio: useId(), ayudaInicio: useId(),
  };

  async function ejecutar(sufijo, method, body, mensaje) {
    setError(null);
    setEnviando(true);
    try {
      const respuesta = await api(`${ruta}/${sufijo}`, { method, body });
      // Iniciar producción puede terminar en "revisión de stock" (falta madera): se muestra como advertencia.
      const sinMadera = respuesta?.resultado === 'REVISION_STOCK';
      onHecho(respuesta?.mensaje ?? mensaje, sinMadera ? 'error' : 'exito');
    } catch (err) {
      setError(err);
      setEnviando(false);
    }
  }

  return (
    <div className="space-y-4">
      <ErrorApi error={error} />

      <ol className="space-y-5">
        <Paso numero={1} titulo="Reunión con el cliente" hecho={Boolean(pedido.reunion.fecha)}>
          <form
            className="flex flex-col gap-2 @md:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              ejecutar('reunion', 'PATCH', { fecha_reunion: new Date(fecha).toISOString() }, 'Reunión agendada: el cliente recibió la fecha por WhatsApp.');
            }}
          >
            <label htmlFor={ids.fecha} className="sr-only">Fecha y hora de la reunión</label>
            <input
              id={ids.fecha}
              type="datetime-local"
              required
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
              aria-describedby={ids.ayudaFecha}
              className={`${claseInput} @md:flex-1`}
            />
            <Boton type="submit" variante="secundario" disabled={enviando || !fecha} className="shrink-0">
              {pedido.reunion.fecha ? 'Cambiar fecha' : 'Agendar reunión'}
            </Boton>
          </form>
          <Ayuda id={ids.ayudaFecha}>
            {pedido.reunion.preferencia ? `El cliente prefiere: «${pedido.reunion.preferencia}». ` : ''}
            Recibe la fecha y la hora por WhatsApp.
          </Ayuda>
        </Paso>

        {esAdmin && (
          <Paso numero={2} titulo="Precio final acordado" hecho={Boolean(pedido.precio_acordado)}>
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                ejecutar('precio', 'PATCH', { total_final: Number(precio), motivo: motivo.trim() }, `Precio acordado: ${formatearBs(precio)} Bs.`);
              }}
            >
              <div className="grid gap-2 @md:grid-cols-[11rem_minmax(0,1fr)]">
                <div>
                  <label htmlFor={ids.precio} className="mb-1 block text-xs font-medium text-stone-600">Precio (Bs)</label>
                  <input
                    id={ids.precio}
                    type="number"
                    required
                    min="0.01"
                    step="0.01"
                    value={precio}
                    onChange={(e) => setPrecio(e.target.value)}
                    aria-describedby={ids.ayudaPrecio}
                    className={`${claseInput} tabular-nums`}
                  />
                </div>
                <div>
                  <label htmlFor={ids.motivo} className="mb-1 block text-xs font-medium text-stone-600">Motivo del cambio</label>
                  <input
                    id={ids.motivo}
                    type="text"
                    required
                    minLength={5}
                    maxLength={500}
                    placeholder="Ej.: descuento acordado en la reunión"
                    value={motivo}
                    onChange={(e) => setMotivo(e.target.value)}
                    className={claseInput}
                  />
                </div>
              </div>
              <div className="flex flex-col gap-2 @md:flex-row @md:items-center @md:justify-between">
                <Ayuda id={ids.ayudaPrecio}>
                  {pedido.cotizacion
                    ? `Cotizado por Ventas: ${formatearBs(pedido.cotizacion.precio)} Bs.`
                    : `Referencial de la cotización: ${formatearBs(pedido.total_exacto)} Bs.`} El cambio queda en el historial.
                </Ayuda>
                <Boton
                  type="submit"
                  variante="secundario"
                  disabled={enviando || motivo.trim().length < 5 || Number(precio) === Number(pedido.total_final)}
                  className="shrink-0"
                >
                  Guardar precio
                </Boton>
              </div>
            </form>
          </Paso>
        )}

        {esAdmin && (
          <Paso numero={3} titulo="Iniciar la producción" hecho={false}>
            {cuenta.anticipo_cubierto ? (
              <div className="flex flex-col gap-2 @md:flex-row @md:items-center @md:justify-between">
                <p className="text-sm text-stone-700">Anticipo cubierto: se descuenta la madera y el pedido entra a la fase 1.</p>
                <Boton
                  variante="exito"
                  disabled={enviando}
                  className="shrink-0"
                  onClick={() => ejecutar('iniciar-produccion', 'POST', undefined, 'Producción iniciada.')}
                >
                  Iniciar producción
                </Boton>
              </div>
            ) : (
              <form
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  ejecutar('iniciar-produccion', 'POST', { motivo: motivoInicio.trim() }, 'Producción iniciada.');
                }}
              >
                <p id={ids.ayudaInicio} className="text-sm text-stone-700">
                  Faltan {formatearBs(aMonto(faltaAnticipo))} Bs para el anticipo del {cuenta.anticipo_pct} %. Si en la reunión se
                  acordó otro monto, puedes iniciarla igual explicando el motivo: queda en el historial.
                </p>
                <div className="flex flex-col gap-2 @md:flex-row">
                  <label htmlFor={ids.inicio} className="sr-only">Motivo para iniciar sin el anticipo completo</label>
                  <input
                    id={ids.inicio}
                    type="text"
                    required
                    minLength={5}
                    maxLength={500}
                    placeholder="Ej.: se acordó un anticipo de 25.000 Bs"
                    value={motivoInicio}
                    onChange={(e) => setMotivoInicio(e.target.value)}
                    aria-describedby={ids.ayudaInicio}
                    className={`${claseInput} @md:flex-1`}
                  />
                  <Boton type="submit" variante="exito" disabled={enviando || motivoInicio.trim().length < 5} className="shrink-0">
                    Iniciar producción
                  </Boton>
                </div>
              </form>
            )}
          </Paso>
        )}
      </ol>
    </div>
  );
}
