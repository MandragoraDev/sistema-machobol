import { useState } from 'react';
import { api } from '../../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useApi } from '../../hooks/useApi.js';
import { Boton, Campo, EncabezadoPagina, ErrorApi, Insignia, claseEnlace, claseInput } from '../../components/ui.jsx';
import { formatearBs } from '../../utils/formato.js';

/** Agrupa los parques por línea (gama), en el orden de la lista de precios. */
function porLinea(parques) {
  const grupos = new Map();
  for (const parque of parques) {
    const linea = parque.linea || 'Otros modelos';
    if (!grupos.has(linea)) grupos.set(linea, []);
    grupos.get(linea).push(parque);
  }
  return [...grupos];
}

function Fotos({ parque }) {
  const [actual, setActual] = useState(0);
  if (parque.fotos.length === 0) {
    return (
      <div className="flex aspect-[4/3] items-center justify-center rounded-t-lg bg-surface/60 px-6 text-center text-sm text-stone-500">
        Sin fotos todavía. El asistente lo ofrece solo con el precio.
      </div>
    );
  }
  return (
    <div>
      <a href={parque.fotos[actual]} target="_blank" rel="noopener noreferrer" title="Ver la foto en tamaño completo">
        <img
          src={parque.fotos[actual]}
          alt={`${parque.nombre}, foto ${actual + 1} de ${parque.fotos.length}`}
          className="aspect-[4/3] w-full rounded-t-lg bg-stone-100 object-cover"
          loading="lazy"
        />
      </a>
      {parque.fotos.length > 1 && (
        <div className="flex gap-2 px-4 pt-3">
          {parque.fotos.map((foto, i) => (
            <button
              key={foto}
              type="button"
              onClick={() => setActual(i)}
              aria-label={`Ver foto ${i + 1}`}
              aria-pressed={i === actual}
              className={`size-12 overflow-hidden rounded-md ring-2 transition ${i === actual ? 'ring-primary' : 'ring-transparent hover:ring-primary/30'}`}
            >
              <img src={foto} alt="" className="size-full object-cover" loading="lazy" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function FormParque({ parque, onCancelar, onGuardado }) {
  const [form, setForm] = useState({
    precio_fijo: String(Number(parque.precio_fijo)),
    descripcion: parque.descripcion ?? '',
    activo: parque.activo,
  });
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);

  async function guardar(e) {
    e.preventDefault();
    setError(null);
    setEnviando(true);
    try {
      await api(`/catalogo/parques/${parque.id}`, {
        method: 'PUT',
        body: { precio_fijo: Number(form.precio_fijo), descripcion: form.descripcion, activo: form.activo },
      });
      onGuardado();
    } catch (err) {
      setError(err);
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={guardar} className="space-y-3 border-t border-stone-200 pt-4">
      <Campo etiqueta="Precio referencial (Bs)">
        <input
          type="number"
          required
          min="0.01"
          step="0.01"
          value={form.precio_fijo}
          onChange={(e) => setForm({ ...form, precio_fijo: e.target.value })}
          className={claseInput}
        />
      </Campo>
      <Campo etiqueta="Descripción" ayuda="Opcional. El asistente la envía junto con las fotos.">
        <textarea
          rows={3}
          maxLength={500}
          value={form.descripcion}
          onChange={(e) => setForm({ ...form, descripcion: e.target.value })}
          className={claseInput}
          placeholder="Ej.: torre con techo, resbalín, rampa de escalada y columpios"
        />
      </Campo>
      <label className="flex items-center gap-2 text-sm text-stone-700">
        <input type="checkbox" checked={form.activo} onChange={(e) => setForm({ ...form, activo: e.target.checked })} className="size-4 accent-primary" />
        El asistente lo ofrece por WhatsApp
      </label>
      <ErrorApi error={error} />
      <div className="flex justify-end gap-2">
        <Boton variante="secundario" onClick={onCancelar} disabled={enviando}>Cancelar</Boton>
        <Boton type="submit" disabled={enviando}>Guardar</Boton>
      </div>
    </form>
  );
}

function TarjetaParque({ parque, editable, onGuardado }) {
  const [editando, setEditando] = useState(false);
  return (
    <li className={`flex flex-col overflow-hidden rounded-lg border border-primary/15 bg-white shadow-sm ${parque.activo ? '' : 'opacity-75'}`}>
      <Fotos parque={parque} />
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-semibold text-primary">{parque.nombre}</h3>
          {!parque.activo && <Insignia>No se ofrece</Insignia>}
        </div>
        <p className="text-lg font-semibold tabular-nums text-stone-800">{formatearBs(parque.precio_fijo)} Bs</p>
        {parque.descripcion && <p className="text-sm text-stone-600">{parque.descripcion}</p>}
        {editable && !editando && (
          <div className="mt-auto pt-1">
            <button type="button" onClick={() => setEditando(true)} className={claseEnlace}>Editar precio y descripción</button>
          </div>
        )}
        {editando && (
          <FormParque
            parque={parque}
            onCancelar={() => setEditando(false)}
            onGuardado={() => {
              setEditando(false);
              onGuardado();
            }}
          />
        )}
      </div>
    </li>
  );
}

/**
 * Catálogo de parques infantiles: los modelos que el asistente ofrece por WhatsApp, con sus fotos y su precio
 * referencial. Todos los roles lo ven (Ventas lo muestra en las reuniones); solo el Admin cambia precios y descripciones.
 */
export default function ParquesPage() {
  const { usuario } = useAuth();
  const parques = useApi('/catalogo/parques');
  const editable = usuario.rol === 'ADMIN';

  return (
    <div className="space-y-6">
      <EncabezadoPagina
        titulo="Parques infantiles"
        descripcion="Modelos que el asistente muestra por WhatsApp, con sus fotos y su precio referencial. Los parques con accesorios de fibra y los miradores los cotiza un asesor."
      />
      <ErrorApi error={parques.error} />
      {!parques.datos ? (
        !parques.error && <p className="text-sm text-stone-500">Cargando…</p>
      ) : parques.datos.length === 0 ? (
        <p className="rounded-lg border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-600">
          No hay parques en el catálogo.
        </p>
      ) : (
        porLinea(parques.datos).map(([linea, grupo]) => (
          <section key={linea} aria-labelledby={`linea-${linea}`} className="space-y-3">
            <h2 id={`linea-${linea}`} className="text-sm font-semibold uppercase tracking-wide text-stone-500">{linea}</h2>
            <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {grupo.map((parque) => (
                <TarjetaParque key={parque.id} parque={parque} editable={editable} onGuardado={parques.recargar} />
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
