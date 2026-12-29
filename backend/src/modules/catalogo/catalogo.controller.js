const { validar } = require('../../utils/validar');
const esquemas = require('./catalogo.schemas');
const catalogoService = require('./catalogo.service');

async function fijarPreciosMadera(req, res) {
  const maderaId = validar(esquemas.id, req.params.maderaId);
  res.json(await catalogoService.fijarPreciosMadera(maderaId, validar(esquemas.preciosMadera, req.body)));
}

async function listarParques(req, res) {
  res.json(await catalogoService.listarParques());
}

async function listarDisenos(req, res) {
  res.json(await catalogoService.listarDisenos());
}

async function actualizarParque(req, res) {
  const id = validar(esquemas.id, req.params.id);
  res.json(await catalogoService.actualizarParque(id, validar(esquemas.cambiosParque, req.body)));
}

module.exports = { fijarPreciosMadera, listarParques, listarDisenos, actualizarParque };
