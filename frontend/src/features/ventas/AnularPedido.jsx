import { useState } from 'react';
import { api } from '../../api/client.js';
import Dialogo from '../../components/Dialogo.jsx';
import { Alerta, Boton, Campo, ErrorApi, claseInput } from '../../components/ui.jsx';
import { formatearBs } from '../../utils/formato.js';

// Se anula hasta antes de la producción (R-22), también una solicitud que espera la cotización. La API vuelve a comprobarlo.
export const ESTADOS_ANULABLES = ['COTIZACION_SOLICITADA', 'COTIZADO', 'REUNION_SOLICITADA', 'REUNION_AGENDADA', 'REVISION_STOCK'];

/**
 * Botón "Anular pedido" (solo Admin) con un diálogo que exige el motivo. Envía el estado que se ve en la ficha: si el
 * pedido cambió entretanto, la API rechaza la anulación. Con pagos vigentes no se puede: primero se anulan los pagos.
 */
export default function AnularPedido({ pedido, onHecho }) {
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const tienePagos = Number(pedido.cuenta.pagado) > 0;

  function cerrar() {
    setAbierto(false);
    setMotivo('');
    setError(null);
  }

  async function anular(e) {
    e.preventDefault();
    setError(null);
    setEnviando(true);
    try {
      await api(`/ventas/pedidos/${pedido.codigo}/anular`, {
        method: 'POST',
        body: { motivo: motivo.trim(), desde: { estado: pedido.estado } },
      });
      cerrar();
      onHecho(`Pedido ${pedido.codigo} anulado. El motivo quedó en el historial.`);
    } catch (err) {
      setError(err);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <>
      <button type="button" onClick={() => setAbierto(true)} className="text-sm text-red-700 underline-offset-2 hover:underline">
        Anular pedido
      </button>
      <Dialogo abierto={abierto} titulo={`Anular el pedido ${pedido.codigo}`} onCerrar={cerrar}>
        <p className="text-sm text-stone-600">
          El pedido pasa a <strong>Cancelado</strong> y ya no se puede retomar: no recibe pagos ni reuniones y no entra a
          producción. La anulación queda en el historial con tu nombre y el motivo.
        </p>
        {tienePagos ? (
          <Alerta tipo="error">
            Tiene pagos registrados por {formatearBs(pedido.cuenta.pagado)} Bs. Primero anula esos pagos en la sección
            Pagos de la ficha, cada uno con su motivo, y después anula el pedido.
          </Alerta>
        ) : (
          <form onSubmit={anular} className="space-y-4">
            <Campo etiqueta="Motivo de la anulación" ayuda="Obligatorio, mínimo 5 caracteres. Ej.: el cliente desistió de la compra.">
              <textarea
                required
                minLength={5}
                maxLength={500}
                rows={3}
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                className={claseInput}
                autoFocus
              />
            </Campo>
            <ErrorApi error={error} />
            <div className="flex flex-wrap justify-end gap-2">
              <Boton variante="secundario" onClick={cerrar} disabled={enviando}>Volver</Boton>
              <Boton type="submit" variante="peligro" disabled={enviando || motivo.trim().length < 5}>Anular pedido</Boton>
            </div>
          </form>
        )}
        {tienePagos && (
          <div className="flex justify-end">
            <Boton variante="secundario" onClick={cerrar}>Volver</Boton>
          </div>
        )}
      </Dialogo>
    </>
  );
}
