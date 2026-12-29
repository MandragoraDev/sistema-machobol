import { useState } from 'react';
import { api } from '../../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useApi } from '../../hooks/useApi.js';
import { Boton, Campo, EncabezadoPagina, ErrorApi, Insignia, claseEnlace, claseInput } from '../../components/ui.jsx';
import { formatearBs } from '../../utils/formato.js';
import Fotos from './Fotos.jsx';
import { FormMovimientoParque, MovimientosParques } from './InventarioParques.jsx';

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

function Stock({ unidades }) {
  return unidades > 0
    ? <p className="text-sm text-stone-700">En stock: <span className="font-semibold tabular-nums">{unidades}</span></p>
    : <p className="text-sm text-stone-500">Sin stock</p>;
}

/** `accion`: null, 'editar' (precio y descripción, Admin) o el tipo de movimiento que se registra (Admin y Taller). */
function TarjetaParque({ parque, editable, registraStock, onGuardado }) {
  const [accion, setAccion] = useState(null);
  const terminar = () => {
    setAccion(null);
    onGuardado();
  };
  return (
    <li className={`flex flex-col overflow-hidden rounded-lg border border-primary/15 bg-white shadow-sm ${parque.activo ? '' : 'opacity-75'}`}>
      <Fotos fotos={parque.fotos} nombre={parque.nombre} vacio="Sin fotos todavía. El asistente lo ofrece solo con el precio." />
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-semibold text-primary">{parque.nombre}</h3>
          {!parque.activo && <Insignia>No se ofrece</Insignia>}
        </div>
        <p className="text-lg font-semibold tabular-nums text-stone-800">{formatearBs(parque.precio_fijo)} Bs</p>
        <Stock unidades={parque.stock_unidades} />
        {parque.descripcion && <p className="text-sm text-stone-600">{parque.descripcion}</p>}
        {!accion && (editable || registraStock) && (
          <div className="mt-auto flex flex-wrap gap-x-4 gap-y-1 pt-1">
            {registraStock && <button type="button" onClick={() => setAccion('INGRESO')} className={claseEnlace}>Registrar llegada</button>}
            {registraStock && parque.stock_unidades > 0 && (
              <button type="button" onClick={() => setAccion('SALIDA')} className={claseEnlace}>Registrar salida</button>
            )}
            {editable && <button type="button" onClick={() => setAccion('editar')} className={claseEnlace}>Editar precio y descripción</button>}
          </div>
        )}
        {accion === 'editar' && <FormParque parque={parque} onCancelar={() => setAccion(null)} onGuardado={terminar} />}
        {(accion === 'INGRESO' || accion === 'SALIDA') && (
          <FormMovimientoParque parque={parque} tipo={accion} onCancelar={() => setAccion(null)} onGuardado={terminar} />
        )}
      </div>
    </li>
  );
}

/**
 * Catálogo de parques infantiles: los modelos que el asistente ofrece por WhatsApp, con sus fotos y su precio
 * referencial, y su inventario (interno: el asistente no lo muestra). Todos los roles lo ven (Ventas lo muestra en las
 * reuniones); solo el Admin cambia precios y descripciones, y el Admin y el Taller registran las llegadas y salidas.
 */
export default function ParquesPage() {
  const { usuario } = useAuth();
  const parques = useApi('/catalogo/parques');
  const movimientos = useApi('/catalogo/parques/movimientos');
  const editable = usuario.rol === 'ADMIN';
  const registraStock = usuario.rol === 'ADMIN' || usuario.rol === 'TALLER';
  const recargar = () => {
    parques.recargar();
    movimientos.recargar();
  };
  const enStock = parques.datos?.reduce((total, p) => total + p.stock_unidades, 0);

  return (
    <div className="space-y-6">
      <EncabezadoPagina
        titulo="Parques infantiles"
        descripcion="Modelos que el asistente muestra por WhatsApp, con sus fotos, su precio referencial y cuántos hay en stock. El stock es interno: el cliente no lo ve, y cada venta descuenta uno al iniciar su producción."
        acciones={
          parques.datos && (
            <p className="text-sm text-stone-700">
              En stock: <span className="font-semibold tabular-nums">{enStock}</span> {enStock === 1 ? 'parque' : 'parques'}
              {' · '}<a href="#movimientos-parques" className={claseEnlace}>Ver movimientos</a>
            </p>
          )
        }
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
                <TarjetaParque key={parque.id} parque={parque} editable={editable} registraStock={registraStock} onGuardado={recargar} />
              ))}
            </ul>
          </section>
        ))
      )}
      <div id="movimientos-parques" className="scroll-mt-6">
        <MovimientosParques resultado={movimientos} />
      </div>
    </div>
  );
}
