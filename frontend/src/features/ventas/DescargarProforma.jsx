import { useState } from 'react';
import { descargar } from '../../api/client.js';
import { ErrorApi } from '../../components/ui.jsx';

/**
 * Descarga la proforma PDF del pedido (Admin y Ventas), la misma que recibió el cliente por WhatsApp: para revisarla o
 * imprimirla para la reunión. Una solicitud de portón todavía no tiene proforma (la API responde 409).
 */
export default function DescargarProforma({ codigo }) {
  const [descargando, setDescargando] = useState(false);
  const [error, setError] = useState(null);

  async function bajar() {
    setError(null);
    setDescargando(true);
    try {
      await descargar(`/pedidos/${codigo}/proforma`);
    } catch (err) {
      setError(err);
    } finally {
      setDescargando(false);
    }
  }

  return (
    <>
      <button type="button" onClick={bajar} disabled={descargando} className="text-sm text-primary underline-offset-2 hover:underline disabled:opacity-50">
        {descargando ? 'Descargando…' : 'Descargar proforma'}
      </button>
      {error && <div className="basis-full"><ErrorApi error={error} /></div>}
    </>
  );
}
