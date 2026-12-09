const db = require('../../config/db');
const env = require('../../config/env');
const AppError = require('../../utils/AppError');
const catalogoRepository = require('./catalogo.repository');

/**
 * Fija los precios por m² de una madera para cada tipo de portón (solo Admin).
 * `precios` = { CORREDIZO?: número | null, BATIENTE?: número | null }; null quita el precio y la madera deja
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

/** Parques del catálogo para el panel: las fotos van como rutas del propio panel ("/parques/…"). */
async function listarParques() {
  const parques = await catalogoRepository.listarParques();
  return parques.map((p) => ({ ...p, fotos: p.fotos.map((ruta) => `/${ruta.replace(/^\/+/, '')}`) }));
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
  return { ...parque, fotos: parque.fotos.map((ruta) => `/${ruta.replace(/^\/+/, '')}`) };
}

module.exports = { fijarPreciosMadera, urlFoto, listarParques, actualizarParque };
