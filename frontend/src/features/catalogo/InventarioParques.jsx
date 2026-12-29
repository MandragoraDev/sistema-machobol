import { useState } from 'react';
import { api } from '../../api/client.js';
import { Boton, Campo, ErrorApi, Insignia, Tarjeta, claseInput } from '../../components/ui.jsx';
import { formatearFechaHora } from '../../utils/formato.js';

// Inventario de parques: interno, el asistente no lo muestra. Llegadas y salidas las registran el Admin y el Taller;
// la venta descuenta uno sola, al iniciar la producción del pedido.

/** Llegaron (INGRESO) o salieron (SALIDA) parques de un modelo. La salida pide el motivo. */
export function FormMovimientoParque({ parque, tipo, onCancelar, onGuardado }) {
  const llegada = tipo === 'INGRESO';
  const [form, setForm] = useState({ cantidad: '1', motivo: '' });
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);

  async function guardar(e) {
    e.preventDefault();
    setError(null);
    setEnviando(true);
    try {
      const motivo = form.motivo.trim();
      await api(`/catalogo/parques/${parque.id}/movimientos`, {
        method: 'POST',
        body: { tipo, cantidad: Number(form.cantidad), ...(motivo && { motivo }) },
      });
      onGuardado();
    } catch (err) {
      setError(err);
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={guardar} className="space-y-3 border-t border-stone-200 pt-4">
      <p className="text-sm font-medium text-stone-700">{llegada ? 'Registrar llegada' : 'Registrar salida'}</p>
      <Campo etiqueta={llegada ? '¿Cuántos llegaron?' : '¿Cuántos salen?'}>
        <input
          type="number"
          required
          min="1"
          max={llegada ? 999 : parque.stock_unidades}
          step="1"
          value={form.cantidad}
          onChange={(e) => setForm({ ...form, cantidad: e.target.value })}
          className={claseInput}
        />
      </Campo>
      <Campo etiqueta={llegada ? 'Nota (opcional)' : 'Motivo'}>
        <input
          type="text"
          required={!llegada}
          maxLength={300}
          value={form.motivo}
          onChange={(e) => setForm({ ...form, motivo: e.target.value })}
          className={claseInput}
          placeholder={llegada ? 'Ej.: llegaron del taller' : 'Ej.: entregado a un cliente, dañado'}
        />
      </Campo>
      <ErrorApi error={error} />
      <div className="flex justify-end gap-2">
        <Boton variante="secundario" onClick={onCancelar} disabled={enviando}>Cancelar</Boton>
        <Boton type="submit" disabled={enviando}>Guardar</Boton>
      </div>
    </form>
  );
}

/** "Llegada", "Venta" (la registró un pedido) o "Salida" (a mano). */
function TipoMovimiento({ movimiento: m }) {
  if (m.tipo === 'INGRESO') return <Insignia tono="exito">Llegada</Insignia>;
  return m.pedido_codigo ? <Insignia tono="primario">Venta</Insignia> : <Insignia>Salida</Insignia>;
}

/** Últimos movimientos de parques: qué llegó, qué salió y quién lo registró. */
export function MovimientosParques({ resultado }) {
  const { datos, error } = resultado;
  return (
    <Tarjeta titulo="Movimientos de parques">
      <ErrorApi error={error} />
      {!datos ? (
        !error && <p className="text-sm text-stone-500">Cargando…</p>
      ) : datos.length === 0 ? (
        <p className="text-sm text-stone-600">Todavía no hay movimientos. Registra la llegada de parques en la tarjeta de cada modelo.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-stone-500">
              <tr>
                <th className="py-2 pr-4 font-medium">Fecha</th>
                <th className="py-2 pr-4 font-medium">Parque</th>
                <th className="py-2 pr-4 font-medium">Tipo</th>
                <th className="py-2 pr-4 text-right font-medium">Cantidad</th>
                <th className="py-2 pr-4 text-right font-medium">Quedan</th>
                <th className="py-2 pr-4 font-medium">Detalle</th>
                <th className="py-2 font-medium">Usuario</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {datos.map((m) => (
                <tr key={m.id}>
                  <td className="whitespace-nowrap py-3 pr-4">{formatearFechaHora(m.creado_en)}</td>
                  <td className="min-w-40 py-3 pr-4">{m.parque}</td>
                  <td className="py-3 pr-4"><TipoMovimiento movimiento={m} /></td>
                  <td className="whitespace-nowrap py-3 pr-4 text-right tabular-nums">{m.cantidad > 0 ? `+${m.cantidad}` : `−${-m.cantidad}`}</td>
                  <td className="whitespace-nowrap py-3 pr-4 text-right tabular-nums">{m.stock_resultante}</td>
                  <td className="min-w-40 py-3 pr-4 text-stone-600">{m.motivo ?? '—'}</td>
                  <td className="whitespace-nowrap py-3">{m.usuario ?? 'Sistema'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Tarjeta>
  );
}
