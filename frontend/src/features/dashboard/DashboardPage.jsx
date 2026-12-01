import { Link } from 'react-router';
import { useAuth } from '../auth/AuthContext.jsx';
import { useApi } from '../../hooks/useApi.js';
import { EncabezadoPagina, ErrorApi } from '../../components/ui.jsx';
import AgendaReuniones from './AgendaReuniones.jsx';
import PedidosEnCurso from './PedidosEnCurso.jsx';
import ResumenMadera from './ResumenMadera.jsx';
import ResumenVentas from './ResumenVentas.jsx';
import UltimosMovimientos from './UltimosMovimientos.jsx';

const DESCRIPCION_POR_ROL = {
  ADMIN: 'Ventas, pedidos en curso y madera de un vistazo.',
  TALLER: 'Pedidos del taller, stock de madera y registro de trocas.',
  VENTAS: 'Reuniones con clientes, pedidos en curso y madera disponible.',
};

const FECHA_LARGA = new Intl.DateTimeFormat('es-BO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

function hoyEnLetras() {
  const texto = FECHA_LARGA.format(new Date());
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/**
 * Cada rol ve un Dashboard distinto (el rol sale del token de la sesión). En pantallas anchas las tarjetas se ordenan
 * en dos columnas (7 + 5 de 12) para que el panel no quede como una tira angosta; en pantallas chicas se apilan.
 */
export default function DashboardPage() {
  const { usuario } = useAuth();
  const { rol } = usuario;
  const vende = rol !== 'TALLER';
  const inventario = useApi('/inventario');
  const movimientos = useApi(rol === 'VENTAS' ? null : '/inventario/movimientos', { limite: 5 });

  return (
    <div className="space-y-6">
      <EncabezadoPagina
        titulo={`Hola, ${usuario.nombre.split(' ')[0]}`}
        descripcion={`${hoyEnLetras()} · ${DESCRIPCION_POR_ROL[rol]}`}
        acciones={
          rol !== 'VENTAS' && (
            <Link to="/inventario" className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent/90">
              Registrar ingreso de troca
            </Link>
          )
        }
      />

      <ErrorApi error={inventario.error} />

      <div className="@container">
        <div className="grid grid-cols-1 gap-6 @6xl:grid-cols-12">
          {vende && <ResumenVentas className="@6xl:col-span-7" />}
          <PedidosEnCurso className={vende ? '@6xl:col-span-5' : '@6xl:col-span-7'} />
          {vende && <AgendaReuniones className="@6xl:col-span-7" />}
          <ResumenMadera inventario={inventario.datos} className="@6xl:col-span-5" />
          {rol !== 'VENTAS' && <UltimosMovimientos movimientos={movimientos.datos?.datos} className="@6xl:col-span-12" />}
        </div>
      </div>
    </div>
  );
}
