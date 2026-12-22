import { useId, useState } from 'react';
import { api } from '../../api/client.js';
import Dialogo from '../../components/Dialogo.jsx';
import { Boton, ErrorApi, claseEnlace, claseInput } from '../../components/ui.jsx';
import { formatearBs, formatearFechaHora, formatearM2 } from '../../utils/formato.js';

const HORA_MS = 3_600_000;
// El cliente espera la cotización en menos de 24 h; desde las 20 h se resalta la espera.
const HORAS_ALERTA = 20;
const PRECIO = /^\d+(\.\d{1,2})?$/;

function Espera({ desde }) {
  const horas = Math.floor((Date.now() - new Date(desde).getTime()) / HORA_MS);
  const texto = horas < 1 ? 'hace menos de 1 hora' : horas === 1 ? 'hace 1 hora' : `hace ${horas} horas`;
  return (
    <p className={`text-sm ${horas >= HORAS_ALERTA ? 'font-medium text-red-700' : 'text-stone-700'}`}>
      Solicitud recibida el {formatearFechaHora(desde)} ({texto}). El cliente espera la respuesta en menos de 24 horas.
    </p>
  );
}

/**
 * Cotización de un portón pedido por WhatsApp (Admin y Ventas). Muestra el precio sugerido interno (el cálculo por m² con
 * los precios del catálogo, que el cliente no ve) y envía el precio de Ventas con una nota opcional. Como le llega al
 * cliente, se confirma antes: recibe la proforma por WhatsApp con la pregunta para agendar la reunión.
 */
export default function EnviarCotizacion({ pedido, onHecho }) {
  const [precio, setPrecio] = useState('');
  const [nota, setNota] = useState('');
  const [confirmando, setConfirmando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const ids = { precio: useId(), nota: useId(), ayudaPrecio: useId(), ayudaNota: useId() };
  const valido = PRECIO.test(precio) && Number(precio) > 0;
  const accesorios = pedido.adicionales.filter((a) => a.tipo_adicional === 'ACCESORIO');

  async function enviar() {
    setError(null);
    setEnviando(true);
    try {
      await api(`/ventas/pedidos/${pedido.codigo}/cotizar`, {
        method: 'POST',
        body: { precio: Number(precio), nota: nota.trim() || undefined, desde: { estado: pedido.estado } },
      });
      setConfirmando(false);
      onHecho(`Cotización enviada: ${pedido.cliente.nombre || 'el cliente'} recibe la proforma por WhatsApp.`);
    } catch (err) {
      setError(err);
      setEnviando(false);
    }
  }

  return (
    <div className="space-y-4">
      <Espera desde={pedido.creado_en} />

      <div className="rounded-md border border-amber-200 bg-amber-50/60 p-3">
        <p className="text-xs uppercase tracking-wide text-amber-900">Precio sugerido (interno)</p>
        <p className="text-lg font-semibold tabular-nums text-primary">{formatearBs(pedido.total_exacto)} Bs</p>
        <ul className="mt-1 space-y-0.5 text-xs text-stone-700">
          <li>
            Portón: {formatearM2(pedido.area_m2)} × {formatearBs(pedido.precio_m2)} Bs/m² = {formatearBs(pedido.subtotal_base)} Bs
          </li>
          {accesorios.map((a) => <li key={a.codigo}>{a.nombre}: {formatearBs(a.precio)} Bs</li>)}
        </ul>
        <p className="mt-1 text-xs text-stone-500">
          Con los precios del catálogo y las medidas referenciales del cliente. El cliente no lo ve.
        </p>
        <button type="button" className={`${claseEnlace} mt-1 text-xs`} onClick={() => setPrecio(Number(pedido.total_exacto).toFixed(2))}>
          Usar el sugerido
        </button>
      </div>

      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          setConfirmando(true);
        }}
      >
        <div>
          <label htmlFor={ids.precio} className="mb-1 block text-sm font-medium text-stone-700">Precio a cotizar (Bs)</label>
          <input
            id={ids.precio}
            type="number"
            required
            min="0.01"
            step="0.01"
            inputMode="decimal"
            value={precio}
            onChange={(e) => setPrecio(e.target.value)}
            aria-describedby={ids.ayudaPrecio}
            className={`${claseInput} tabular-nums @md:max-w-xs`}
          />
          <p id={ids.ayudaPrecio} className="mt-1 text-xs text-stone-500">
            El precio que verá el cliente en la proforma, con el portón y sus accesorios.
          </p>
        </div>
        <div>
          <label htmlFor={ids.nota} className="mb-1 block text-sm font-medium text-stone-700">Nota para el cliente (opcional)</label>
          <textarea
            id={ids.nota}
            rows={2}
            maxLength={500}
            placeholder="Ej.: incluye la instalación y el traslado"
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            aria-describedby={ids.ayudaNota}
            className={claseInput}
          />
          <p id={ids.ayudaNota} className="mt-1 text-xs text-stone-500">Sale en la proforma y en el mensaje de WhatsApp.</p>
        </div>
        <div className="flex justify-end">
          <Boton type="submit" variante="exito" disabled={!valido || enviando}>Enviar cotización</Boton>
        </div>
      </form>

      <Dialogo abierto={confirmando} titulo={`Enviar la cotización del pedido ${pedido.codigo}`} onCerrar={() => setConfirmando(false)}>
        <p className="text-sm text-stone-700">
          {pedido.cliente.nombre || 'El cliente'} (+{pedido.cliente.wa_id}) recibe por WhatsApp la proforma con el precio
          de <strong className="tabular-nums">{formatearBs(precio || 0)} Bs</strong>
          {nota.trim() && ' y tu nota'}, y la pregunta para agendar la reunión con un asesor.
        </p>
        <p className="text-sm text-stone-600">
          Se envía una sola vez. Si después cambia el precio (por ejemplo, en la reunión), el Admin lo registra como precio
          acordado.
        </p>
        <ErrorApi error={error} />
        <div className="flex flex-wrap justify-end gap-2">
          <Boton variante="secundario" onClick={() => setConfirmando(false)} disabled={enviando}>Volver</Boton>
          <Boton variante="exito" onClick={enviar} disabled={enviando}>Enviar al cliente</Boton>
        </div>
      </Dialogo>
    </div>
  );
}
