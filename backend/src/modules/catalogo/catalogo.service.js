const db = require('../../config/db');
const env = require('../../config/env');
const AppError = require('../../utils/AppError');
const catalogoRepository = require('./catalogo.repository');

/**
 * Fija los precios por m² de una madera para cada tipo de portón (solo Admin).
 * `precios` = { CORREDIZO?, BATIENTE?, ELEVADIZO?: número | null }; null quita el precio y la madera deja
 * de ofrecerse para ese tipo. Los pedidos ya cotizados no cambian: guardan su propio precio.
 */
async function fijarPreciosMadera(maderaId, precios) {
  const { rows: [madera] } = await db.query('SELECT id FROM inventario_madera WHERE id = $1', [maderaId]);
  if (!madera) {
    throw new AppError(404, 'La madera no existe.');
  }
  await db.withTransaction(async (client) => {
    for (const [tipoPorton, precioM2] of Object.entries(precios)) {
      const guardado = await catalogoRepository.guardarPrecio(client, { maderaId, tipoPorton, precioM2 });
      if (!guardado) {
        throw new AppError(409, `No hay un portón ${tipoPorton.toLowerCase()} en el catálogo.`);
      }
    }
  });
  return catalogoRepository.preciosDeMadera(maderaId);
}

/** Enlace público de una foto del catálogo ("parques/mini-kinder-1.jpg"), el que Meta descarga para enviarla. */
function urlFoto(ruta) {
  return `${env.urlPublica}/${ruta.replace(/^\/+/, '')}`;
}

/** Para el panel, las fotos van como rutas del propio panel ("/parques/…", "/portones/…"). */
function conFotosDelPanel(item) {
  return { ...item, fotos: item.fotos.map((ruta) => `/${ruta.replace(/^\/+/, '')}`) };
}

/** Parques del catálogo para el panel. */
async function listarParques() {
  return (await catalogoRepository.listarParques()).map(conFotosDelPanel);
}

/** Diseños de portón que el asistente muestra con foto, para el catálogo del panel (por tipo). */
async function listarDisenos() {
  return (await catalogoRepository.listarDisenosActivos()).map(conFotosDelPanel);
}

/**
 * El Admin cambia el precio, la descripción o si se ofrece un parque. Los pedidos ya cotizados no cambian: guardan
 * su propio precio. Un parque inactivo deja de aparecer en el asistente.
 */
async function actualizarParque(id, cambios) {
  const parque = await catalogoRepository.actualizarParque(id, cambios);
  if (!parque) {
    throw new AppError(404, 'El parque no existe.');
  }
  return conFotosDelPanel(parque);
}

/**
 * Inventario de parques (interno: el asistente no lo muestra). Llegaron (INGRESO) o salieron (SALIDA, con motivo)
 * `cantidad` parques de un modelo. Una salida mayor que el stock se rechaza sin cambiar nada.
 */
async function registrarMovimientoParque(id, { tipo, cantidad, motivo }, usuario) {
  return db.withTransaction(async (client) => {
    const parque = await catalogoRepository.parqueBloqueado(client, id);
    if (!parque) {
      throw new AppError(404, 'El parque no existe.');
    }
    const delta = tipo === 'INGRESO' ? cantidad : -cantidad;
    const actualizado = await catalogoRepository.sumarStockParque(client, parque.id, delta);
    if (!actualizado) {
      throw new AppError(409, `Solo hay ${parque.stock_unidades} en stock de ${parque.nombre}: no pueden salir ${cantidad}.`);
    }
    const movimiento = await catalogoRepository.insertarMovimientoParque(client, {
      producto_id: parque.id,
      tipo,
      cantidad: delta,
      stock_resultante: actualizado.stock_unidades,
      usuario_id: usuario.id,
      motivo: motivo || null,
    });
    return { movimiento, stock_unidades: actualizado.stock_unidades };
  });
}

function listarMovimientosParques(filtros) {
  return catalogoRepository.listarMovimientosParques(filtros);
}

/**
 * La venta de un parque descuenta una unidad, dentro de la transacción que inicia la producción del pedido. Sin stock
 * no se bloquea la venta (se fabrica o se encarga como siempre): devuelve `{ sinStock: true }` para dejarlo anotado.
 * Devuelve null si el producto no es un parque.
 */
async function descontarParqueVendido(client, { productoId, pedidoId, codigo, usuarioId }) {
  const parque = await catalogoRepository.parqueBloqueado(client, productoId);
  if (!parque) return null;
  const actualizado = await catalogoRepository.sumarStockParque(client, parque.id, -1);
  if (!actualizado) return { sinStock: true };
  await catalogoRepository.insertarMovimientoParque(client, {
    producto_id: parque.id,
    tipo: 'SALIDA',
    cantidad: -1,
    stock_resultante: actualizado.stock_unidades,
    pedido_id: pedidoId,
    usuario_id: usuarioId,
    motivo: `Venta: pedido ${codigo}`,
  });
  return { sinStock: false, stock_unidades: actualizado.stock_unidades };
}

module.exports = {
  fijarPreciosMadera,
  urlFoto,
  listarParques,
  listarDisenos,
  actualizarParque,
  registrarMovimientoParque,
  listarMovimientosParques,
  descontarParqueVendido,
};
