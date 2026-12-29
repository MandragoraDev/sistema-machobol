import { Link } from 'react-router';
import { useAuth } from '../auth/AuthContext.jsx';
import { useApi } from '../../hooks/useApi.js';
import { EncabezadoPagina, ErrorApi, Insignia, Tarjeta, claseEnlace } from '../../components/ui.jsx';
import { formatearBs, nombreMadera } from '../../utils/formato.js';
import Fotos from './Fotos.jsx';

const TIPOS = [
  { tipo: 'CORREDIZO', titulo: 'Corredizos' },
  { tipo: 'BATIENTE', titulo: 'Batientes' },
  { tipo: 'ELEVADIZO', titulo: 'Elevadizos' },
];
const MATERIAL = { MADERA: 'Madera', ALUMINIO: 'Aluminio' };

function TarjetaDiseno({ diseno }) {
  return (
    <li className="flex flex-col overflow-hidden rounded-lg border border-primary/15 bg-white shadow-sm">
      <Fotos fotos={diseno.fotos} nombre={diseno.nombre} vacio="Sin fotos todavía." />
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-semibold text-primary">{diseno.nombre}</h3>
          {MATERIAL[diseno.material] && <Insignia tono="primario">{MATERIAL[diseno.material]}</Insignia>}
        </div>
        {diseno.descripcion && <p className="text-sm text-stone-600">{diseno.descripcion}</p>}
      </div>
    </li>
  );
}

/** Precio por m² de cada material para cada tipo de portón; "—" si no se ofrece para ese tipo. */
function TablaPrecios({ maderas, editable }) {
  const conPrecio = maderas.filter((m) => TIPOS.some(({ tipo }) => m.precios?.[tipo]));
  return (
    <Tarjeta
      titulo="Precio por m²"
      acciones={editable && <Link to="/inventario" className={claseEnlace}>Editar en Inventario</Link>}
    >
      {conPrecio.length === 0 ? (
        <p className="text-sm text-stone-600">Todavía no hay materiales con precio.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-stone-500">
              <tr>
                <th className="py-2 pr-4 font-medium">Material</th>
                {TIPOS.map(({ tipo, titulo }) => <th key={tipo} className="py-2 pr-4 text-right font-medium">{titulo} (Bs)</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {conPrecio.map((m) => (
                <tr key={m.id}>
                  <td className="whitespace-nowrap py-2.5 pr-4 font-medium">{nombreMadera(m)}</td>
                  {TIPOS.map(({ tipo }) => (
                    <td key={tipo} className="py-2.5 pr-4 text-right tabular-nums">
                      {m.precios?.[tipo] ? formatearBs(m.precios[tipo]) : <span className="text-stone-400">—</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-stone-500">
        Precio sugerido de un portón: ancho × alto × precio por m² del material. Ventas lo ajusta en la propuesta; los
        accesorios no tienen precio fijo.
      </p>
    </Tarjeta>
  );
}

/**
 * Catálogo de portones: los diseños que el asistente muestra con foto por WhatsApp, por tipo, y el precio por m² de
 * cada material. Todos los roles lo ven (Ventas lo muestra en las reuniones); los precios los cambia el Admin en
 * Inventario, junto con cada material.
 */
export default function PortonesPage() {
  const { usuario } = useAuth();
  const disenos = useApi('/catalogo/portones');
  const inventario = useApi('/inventario');

  return (
    <div className="space-y-6">
      <EncabezadoPagina
        titulo="Portones"
        descripcion="Diseños que el asistente muestra por WhatsApp, con sus fotos, y el precio por m² de cada material. Las medidas, el material y los accesorios se acuerdan en la propuesta de Ventas."
      />
      <ErrorApi error={disenos.error} />
      {!disenos.datos ? (
        !disenos.error && <p className="text-sm text-stone-500">Cargando…</p>
      ) : disenos.datos.length === 0 ? (
        <p className="rounded-lg border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-600">
          No hay diseños de portón en el catálogo.
        </p>
      ) : (
        TIPOS.map(({ tipo, titulo }) => {
          const grupo = disenos.datos.filter((d) => d.tipo_porton === tipo);
          if (grupo.length === 0) return null;
          return (
            <section key={tipo} aria-labelledby={`tipo-${tipo}`} className="space-y-3">
              <h2 id={`tipo-${tipo}`} className="text-sm font-semibold uppercase tracking-wide text-stone-500">{titulo}</h2>
              <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                {grupo.map((diseno) => <TarjetaDiseno key={diseno.id} diseno={diseno} />)}
              </ul>
            </section>
          );
        })
      )}
      <ErrorApi error={inventario.error} />
      {inventario.datos && <TablaPrecios maderas={inventario.datos.maderas} editable={usuario.rol === 'ADMIN'} />}
    </div>
  );
}
