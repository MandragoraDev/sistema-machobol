const AppError = require('../../utils/AppError');
const { enSegundoPlano } = require('../../utils/segundoPlano');
const catalogoRepository = require('../catalogo/catalogo.repository');
const catalogoService = require('../catalogo/catalogo.service');
const clientesRepository = require('../clientes/clientes.repository');
const configuracionService = require('../configuracion/configuracion.service');
const pedidosRepository = require('../pedidos/pedidos.repository');
const pedidosService = require('../pedidos/pedidos.service');
const { aEntero, aTexto } = require('../cotizador/cotizador.calculo');
const ventasService = require('../ventas/ventas.service');
const whatsappRepository = require('../whatsapp/whatsapp.repository');

/**
 * Catálogo vigente para el bot: productos activos por categoría (los portones; los parques, con su precio fijo, su gama
 * y los enlaces públicos de sus fotos), los diseños de portón con sus fotos y los accesorios. Sin precios de portones
 * ni de accesorios, y sin maderas: la propuesta de un portón (material, accesorios y precio) la arma Ventas (2026-12-23).
 */
async function catalogo() {
  const [categorias, productos, accesorios, disenos] = await Promise.all([
    catalogoRepository.listarCategorias(),
    catalogoRepository.listarProductosActivos(),
    catalogoRepository.listarAccesoriosActivos(),
    catalogoRepository.listarDisenosActivos(),
  ]);
  return {
    categorias: categorias.map((c) => ({
      nombre: c.nombre,
      productos: productos
        .filter((p) => p.categoria_id === c.id)
        .map(({ id, categoria_id, fotos, ...p }) => ({ ...p, fotos: fotos.map(catalogoService.urlFoto) })),
    })),
    disenos: disenos.map(({ id, fotos, ...d }) => ({ ...d, fotos: fotos.map(catalogoService.urlFoto) })),
    accesorios: accesorios.map(({ precio, ...a }) => a),
  };
}

/**
 * El cliente pide la cotización de un portón: tipo, diseño, medidas referenciales y lugar de la instalación. La
 * solicitud queda para Ventas, que arma la propuesta (material, accesorios y precio) y le envía la proforma; al bot no se
 * le devuelve ningún precio. La encargada de ventas recibe un aviso por WhatsApp.
 */
async function solicitarCotizacionPorton({ wa_id, ...solicitud }) {
  const cliente = await clientesRepository.buscarPorWaId(wa_id);
  if (!cliente) {
    throw new AppError(404, 'El cliente no está registrado.');
  }
  const pedido = await pedidosService.crearSolicitudPorton(solicitud, { clienteId: cliente.id, canal: 'WHATSAPP' });
  // El aviso no demora la respuesta al cliente ni la hace fallar: la solicitud ya quedó en el panel.
  enSegundoPlano('avisos:solicitud-cotizacion', () => ventasService.avisarSolicitudCotizacion(pedido.codigo));
  return { codigo: pedido.codigo, estado: pedido.estado, estado_nombre: pedido.estado_nombre };
}

/** Cotiza un parque del catálogo (precio fijo) y deja el pedido COTIZADO a nombre del cliente que escribe. */
async function cotizarParque({ wa_id, parque }) {
  const cliente = await clientesRepository.buscarPorWaId(wa_id);
  if (!cliente) {
    throw new AppError(404, 'El cliente no está registrado.');
  }
  return pedidosService.crearPedidoParque(parque, { clienteId: cliente.id, canal: 'WHATSAPP' });
}

/** Datos del negocio que responde el bot (ubicación, horarios, formas de pago…). El número del encargado no sale. */
async function negocio() {
  const { whatsapp_avisos, actualizado_en, ...datos } = await configuracionService.obtener();
  return datos;
}

/**
 * "¿Cómo va mi pedido?": estado, fase y saldo de los pedidos recientes del cliente (o de uno, por su código). Un portón
 * que espera la cotización de Ventas va sin precio ni saldo: el que tiene es el sugerido interno.
 */
async function estadoPedidos({ wa_id, codigo }) {
  const pedidos = await pedidosRepository.resumenDelCliente(wa_id, codigo ?? null);
  return {
    pedidos: pedidos.map((p) => {
      const sinPrecio = p.estado === pedidosService.POR_COTIZAR;
      return {
        codigo: p.codigo,
        estado: p.estado,
        estado_nombre: p.estado_nombre,
        fase: p.fase_orden ? { orden: p.fase_orden, nombre: p.fase_nombre } : null,
        fecha_reunion: p.fecha_reunion,
        fecha_instalacion: p.fecha_instalacion,
        precio: sinPrecio ? null : p.total_final,
        pagado: p.pagado,
        saldo: sinPrecio ? null : aTexto(aEntero(p.total_final, 2) - aEntero(p.pagado, 2), 2),
      };
    }),
  };
}

/** El cliente acepta la cotización y pide una reunión con un asesor. */
function solicitarReunion(codigo, datos) {
  return ventasService.solicitarReunion(codigo, datos);
}

/** El cliente pide hablar con un asesor: el encargado recibe un aviso con sus datos. */
function solicitarAsesor(datos) {
  return ventasService.solicitarAsesor(datos);
}

/**
 * El asistente no entendió un mensaje (nlu_fallback): se guarda la frase con las intenciones que el modelo consideró
 * más probables, para reentrenarlo con frases reales y medir cuántos mensajes no se entienden.
 */
async function registrarNoEntendido({ wa_id, texto, intenciones, formulario }) {
  const cliente = await clientesRepository.buscarPorWaId(wa_id);
  if (!cliente) {
    throw new AppError(404, 'El cliente no está registrado.');
  }
  return { id: await whatsappRepository.registrarNoEntendido({ clienteId: cliente.id, texto, intenciones, formulario }) };
}

module.exports = {
  catalogo, solicitarCotizacionPorton, cotizarParque, negocio, estadoPedidos, solicitarReunion, solicitarAsesor, registrarNoEntendido,
};
