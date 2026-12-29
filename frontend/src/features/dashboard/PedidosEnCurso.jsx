import { Link } from 'react-router';
import { useApi } from '../../hooks/useApi.js';
import { ErrorApi, Indicador, Tarjeta, claseEnlace } from '../../components/ui.jsx';
import { formatearDia, hoyIso } from '../../utils/formato.js';

/** Resumen del tablero logístico para el Dashboard: cuántos pedidos hay en cada etapa y la próxima instalación. */
export default function PedidosEnCurso({ className = '' }) {
  const { datos, error } = useApi('/logistica/tablero');
  const pedidos = datos?.pedidos ?? [];
  const contar = (estado) => pedidos.filter((p) => p.estado === estado).length;
  const esperanMadera = contar('REVISION_STOCK');
  const proxima = pedidos.find((p) => p.fecha_instalacion && p.fecha_instalacion >= hoyIso() && p.estado !== 'ENTREGADO');

  return (
    <Tarjeta
      titulo="Pedidos en curso"
      acciones={<Link to="/logistica" className={claseEnlace}>Ver logística</Link>}
      className={className}
    >
      {error ? (
        <ErrorApi error={error} />
      ) : !datos ? (
        <p className="text-sm text-stone-500">Cargando…</p>
      ) : (
        <>
          <dl className="grid grid-cols-3 gap-3">
            <Indicador etiqueta="En producción" valor={contar('EN_PRODUCCION')} />
            <Indicador etiqueta="En ruta / instalación" valor={contar('EN_RUTA')} />
            <Indicador etiqueta="Esperan madera" valor={esperanMadera} tono={esperanMadera > 0 ? 'alerta' : 'neutro'} />
          </dl>
          <p className="mt-3 text-sm text-stone-600">
            {proxima ? (
              <>Próxima instalación: <span className="font-medium text-stone-800">{formatearDia(proxima.fecha_instalacion)}</span> ({proxima.codigo}).</>
            ) : (
              'No hay instalaciones programadas.'
            )}
          </p>
        </>
      )}
    </Tarjeta>
  );
}
