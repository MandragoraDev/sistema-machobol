import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../../api/client.js';
import Dialogo from '../../components/Dialogo.jsx';
import { Alerta, Boton, Campo, ErrorApi, claseEnlace, claseInput } from '../../components/ui.jsx';
import { useApi } from '../../hooks/useApi.js';
import { formatearBs, formatearFechaHora, formatearM2, formatearTelefono } from '../../utils/formato.js';

const HORA_MS = 3_600_000;
// El cliente espera la cotización en menos de 24 h; desde las 20 h se resalta la espera.
const HORAS_ALERTA = 20;
const PRECIO = /^\d+(\.\d{1,2})?$/;
// Medidas en metros con hasta 2 decimales, entre 0,30 m y 20 m (las del cotizador).
const MEDIDA = /^\d{1,2}(\.\d{1,2})?$/;
const medidaValida = (texto) => MEDIDA.test(texto) && Number(texto) >= 0.3 && Number(texto) <= 20;
const MAX_DETALLE = 1000;
const MATERIALES = { MADERA: 'Madera', ALUMINIO: 'Aluminio' };

function Espera({ desde }) {
  const horas = Math.floor((Date.now() - new Date(desde).getTime()) / HORA_MS);
  const texto = horas < 1 ? 'hace menos de 1 hora' : horas === 1 ? 'hace 1 hora' : `hace ${horas} horas`;
  return (
    <p className={`text-sm ${horas >= HORAS_ALERTA ? 'font-medium text-red-700' : 'text-stone-700'}`}>
      Solicitud recibida el {formatearFechaHora(desde)} ({texto}). El cliente espera la respuesta en menos de 24 horas.
    </p>
  );
}

/** Lo que eligió el cliente por WhatsApp: el diseño (con su foto), sus medidas y lo que mencionó por su cuenta. */
function Solicitud({ pedido }) {
  const foto = pedido.diseno?.fotos?.[0];
  return (
    <div className="flex gap-3 rounded-md border border-stone-200 bg-white p-3">
      {foto && <img src={foto} alt={`Diseño ${pedido.diseno.nombre}`} className="h-20 w-28 shrink-0 rounded object-cover" />}
      <div className="min-w-0 text-sm text-stone-700">
        <p className="font-medium text-stone-800">
          {pedido.producto.nombre}{pedido.diseno ? ` «${pedido.diseno.nombre}»` : ''}
        </p>
        <p>
          {formatearBs(pedido.ancho_m)} m × {formatearBs(pedido.alto_m)} m ({formatearM2(pedido.area_m2)}), medidas referenciales
        </p>
        {pedido.observaciones && <p className="text-stone-600">{pedido.observaciones}</p>}
      </div>
    </div>
  );
}

/**
 * Precio sugerido (interno) con el material y las medidas: el cliente no lo ve. Los accesorios sin precio fijo (desde el
 * 2026-12-27) no se suman: su costo lo agrega la encargada al precio que cotiza.
 */
function Sugerido({ calculo, error, onUsar }) {
  if (error) return <ErrorApi error={error} />;
  if (!calculo) {
    return <p className="text-xs text-stone-500">Elige el material para ver el precio sugerido (interno).</p>;
  }
  return (
    <div className="rounded-md border border-amber-200 bg-amber-50/60 p-3">
      <p className="text-xs uppercase tracking-wide text-amber-900">Precio sugerido (interno)</p>
      <p className="text-lg font-semibold tabular-nums text-primary">{formatearBs(calculo.total_exacto)} Bs</p>
      <ul className="mt-1 space-y-0.5 text-xs text-stone-700">
        <li>
          Portón: {formatearM2(calculo.area_m2)} × {formatearBs(calculo.precio_m2)} Bs/m² = {formatearBs(calculo.subtotal_base)} Bs
        </li>
        {calculo.adicionales.map((a) => (
          <li key={a.codigo}>{a.nombre}: {a.precio == null ? 'sin precio fijo, no está sumado' : `${formatearBs(a.precio)} Bs`}</li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-stone-500">
        Con los precios del catálogo{calculo.adicionales.some((a) => a.precio == null) ? ', sin los accesorios' : ''}. El cliente no lo ve.
      </p>
      <button type="button" className={`${claseEnlace} mt-1 text-xs`} onClick={() => onUsar(Number(calculo.total_exacto).toFixed(2))}>
        Usar el sugerido
      </button>
    </div>
  );
}

/**
 * Propuesta para un portón pedido por WhatsApp (Admin y Ventas, 2026-12-23). El cliente eligió el tipo, el diseño y sus
 * medidas referenciales, y los accesorios que quiere (desde el 2026-12-28 se los pregunta el asistente: vienen marcados);
 * aquí la encargada elige el material (con un diseño del catálogo, solo los de su material), corrige las medidas si hace
 * falta, ajusta los accesorios (sin precio fijo: su costo lo pone ella) y ve el precio sugerido
 * interno. Envía su precio con el detalle de la propuesta (qué incluye, plazos, otras opciones): el cliente recibe la
 * proforma por WhatsApp, con la pregunta para agendar la reunión. Como le llega al cliente, se confirma antes.
 */
export default function EnviarCotizacion({ pedido, onHecho }) {
  const tipo = pedido.producto.tipo_porton;
  const delCliente = pedido.adicionales.filter((a) => a.tipo_adicional === 'ACCESORIO');
  const [form, setForm] = useState({
    madera_id: '',
    ancho_m: String(Number(pedido.ancho_m)),
    alto_m: String(Number(pedido.alto_m)),
    accesorios: delCliente.map((a) => a.codigo),
    precio: '',
    nota: '',
  });
  const [calculo, setCalculo] = useState(null);
  const [errorCalculo, setErrorCalculo] = useState(null);
  const [confirmando, setConfirmando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const ultimoCalculo = useRef(0);
  const idDetalle = useId();

  const medidasValidas = medidaValida(form.ancho_m) && medidaValida(form.alto_m);
  const { datos: maderas, error: errorMaderas } = useApi(
    '/cotizaciones/maderas',
    { tipo_porton: tipo, ...(medidasValidas && { ancho_m: form.ancho_m, alto_m: form.alto_m }) },
  );
  const { datos: accesorios, error: errorAccesorios } = useApi('/cotizaciones/accesorios', { tipo_porton: tipo });

  // Con un diseño del catálogo, solo los materiales del diseño: uno de aluminio no se propone en madera (2026-12-23).
  const materialDiseno = pedido.diseno?.material;
  const opciones = (maderas ?? []).filter((m) => !materialDiseno || m.material === materialDiseno);
  const grupos = Object.entries(MATERIALES)
    .map(([material, nombre]) => ({ nombre, maderas: opciones.filter((m) => m.material === material) }))
    .filter((g) => g.maderas.length > 0);
  const elegida = opciones.find((m) => m.id === Number(form.madera_id));

  // El precio sugerido se recalcula al cambiar el material, las medidas o los accesorios (el último pedido gana).
  useEffect(() => {
    const id = ++ultimoCalculo.current;
    if (!form.madera_id || !medidasValidas) {
      setCalculo(null);
      setErrorCalculo(null);
      return undefined;
    }
    const espera = setTimeout(async () => {
      try {
        const resultado = await api('/cotizaciones/calcular', {
          method: 'POST',
          body: {
            tipo_porton: tipo,
            madera_id: Number(form.madera_id),
            ancho_m: Number(form.ancho_m),
            alto_m: Number(form.alto_m),
            accesorios: form.accesorios,
          },
        });
        if (id === ultimoCalculo.current) {
          setCalculo(resultado);
          setErrorCalculo(null);
        }
      } catch (err) {
        if (id === ultimoCalculo.current) {
          setCalculo(null);
          setErrorCalculo(err);
        }
      }
    }, 250);
    return () => clearTimeout(espera);
  }, [tipo, form.madera_id, form.ancho_m, form.alto_m, form.accesorios, medidasValidas]);

  const cambiar = (campo) => (e) => setForm((actual) => ({ ...actual, [campo]: e.target.value }));
  const alternarAccesorio = (codigo) => setForm((actual) => ({
    ...actual,
    accesorios: actual.accesorios.includes(codigo) ? actual.accesorios.filter((c) => c !== codigo) : [...actual.accesorios, codigo],
  }));
  const valido = Boolean(elegida) && medidasValidas && PRECIO.test(form.precio) && Number(form.precio) > 0;
  const nombresAccesorios = (accesorios ?? []).filter((a) => form.accesorios.includes(a.codigo)).map((a) => a.nombre.toLowerCase());

  async function enviar() {
    setError(null);
    setEnviando(true);
    try {
      await api(`/ventas/pedidos/${pedido.codigo}/cotizar`, {
        method: 'POST',
        body: {
          madera_id: Number(form.madera_id),
          ancho_m: Number(form.ancho_m),
          alto_m: Number(form.alto_m),
          accesorios: form.accesorios,
          precio: Number(form.precio),
          nota: form.nota.trim() || undefined,
          desde: { estado: pedido.estado },
        },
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
      <Solicitud pedido={pedido} />

      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          setConfirmando(true);
        }}
      >
        <ErrorApi error={errorMaderas || errorAccesorios} />
        {maderas && opciones.length === 0 ? (
          <Alerta tipo="error">
            No hay {materialDiseno === 'ALUMINIO' ? 'aluminio' : 'materiales'} con precio para un {pedido.producto.nombre.toLowerCase()}.
            El Admin lo carga en Inventario, con su precio por m² para este tipo de portón.
          </Alerta>
        ) : (
          <Campo
            etiqueta="Material"
            ayuda={materialDiseno
              ? `El diseño «${pedido.diseno.nombre}» es de ${MATERIALES[materialDiseno].toLowerCase()}: solo se proponen esos materiales.`
              : 'Con su precio por m² para este tipo de portón. El stock es información interna.'}
          >
            <select required value={form.madera_id} onChange={cambiar('madera_id')} className={claseInput} disabled={!maderas}>
              <option value="">{maderas ? 'Elige el material' : 'Cargando…'}</option>
              {grupos.map((g) => (
                <optgroup key={g.nombre} label={g.nombre}>
                  {g.maderas.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.nombre} · {formatearBs(m.precio_m2)} Bs/m²{m.stock_suficiente === false ? ' · stock insuficiente' : ''}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </Campo>
        )}

        <div className="grid grid-cols-2 gap-3 @md:max-w-sm">
          <Campo etiqueta="Ancho (m)">
            <input type="number" required min="0.3" max="20" step="0.01" inputMode="decimal"
              value={form.ancho_m} onChange={cambiar('ancho_m')} className={`${claseInput} tabular-nums`} />
          </Campo>
          <Campo etiqueta="Alto (m)">
            <input type="number" required min="0.3" max="20" step="0.01" inputMode="decimal"
              value={form.alto_m} onChange={cambiar('alto_m')} className={`${claseInput} tabular-nums`} />
          </Campo>
        </div>
        <p className="-mt-1 text-xs text-stone-500">Las del cliente; cámbialas si ya las conversaste con él.</p>

        {accesorios?.length > 0 && (
          <fieldset>
            <legend className="mb-1 text-sm font-medium text-stone-700">Accesorios</legend>
            <p className="mb-1 text-xs text-stone-500">
              {delCliente.length > 0
                ? `El cliente pidió ${delCliente.map((a) => a.nombre.toLowerCase()).join(' y ')}: vienen marcados.`
                : 'El cliente no pidió accesorios.'}
              {accesorios.some((a) => a.precio == null) && ' Su precio varía: el costo de los que marques lo incluyes en el precio a cotizar.'}
            </p>
            <div className="flex flex-wrap gap-x-5 gap-y-1">
              {accesorios.map((a) => (
                <label key={a.codigo} className="flex items-center gap-2 text-sm text-stone-700">
                  <input type="checkbox" checked={form.accesorios.includes(a.codigo)} onChange={() => alternarAccesorio(a.codigo)} />
                  {a.nombre}
                  {a.precio != null && <span className="tabular-nums text-stone-500">({formatearBs(a.precio)} Bs)</span>}
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <Sugerido calculo={calculo} error={errorCalculo} onUsar={(precio) => setForm((actual) => ({ ...actual, precio }))} />

        <Campo etiqueta="Precio a cotizar (Bs)" ayuda="El precio que verá el cliente en la proforma, con el portón y sus accesorios.">
          <input type="number" required min="0.01" step="0.01" inputMode="decimal"
            value={form.precio} onChange={cambiar('precio')} className={`${claseInput} tabular-nums @md:max-w-xs`} />
        </Campo>
        <div>
          <label htmlFor={idDetalle} className="mb-1 block text-sm font-medium text-stone-700">Detalle de la propuesta (opcional)</label>
          <textarea
            id={idDetalle}
            rows={4}
            maxLength={MAX_DETALLE}
            placeholder="Ej.: Incluye la instalación y la pintura. Garantía de 1 año. En curupau sale 21.000 Bs."
            value={form.nota}
            onChange={cambiar('nota')}
            aria-describedby={`${idDetalle}-ayuda`}
            className={claseInput}
          />
          <p id={`${idDetalle}-ayuda`} className="mt-1 text-xs text-stone-500">
            Sale en la proforma y, si no es muy largo, también en el mensaje de WhatsApp ({form.nota.length}/{MAX_DETALLE}).
          </p>
        </div>
        <div className="flex justify-end">
          <Boton type="submit" variante="exito" disabled={!valido || enviando}>Enviar cotización</Boton>
        </div>
      </form>

      <Dialogo abierto={confirmando} titulo={`Enviar la cotización del pedido ${pedido.codigo}`} onCerrar={() => setConfirmando(false)}>
        <p className="text-sm text-stone-700">
          {pedido.cliente.nombre || 'El cliente'} ({formatearTelefono(pedido.cliente.wa_id)}) recibe por WhatsApp la proforma con esta propuesta
          y la pregunta para agendar la reunión con un asesor:
        </p>
        <ul className="list-disc space-y-0.5 pl-5 text-sm text-stone-700">
          <li>
            {pedido.producto.nombre}{pedido.diseno ? ` «${pedido.diseno.nombre}»` : ''} de {formatearBs(form.ancho_m || 0)} ×{' '}
            {formatearBs(form.alto_m || 0)} m en {elegida?.nombre}
            {nombresAccesorios.length > 0 && `, con ${nombresAccesorios.join(' y ')}`}
          </li>
          <li>Precio: <strong className="tabular-nums">{formatearBs(form.precio || 0)} Bs</strong></li>
          {form.nota.trim() && <li className="whitespace-pre-line">{form.nota.trim()}</li>}
        </ul>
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
