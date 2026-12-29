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

async function registrarMovimientoParque(req, res) {
  const id = validar(esquemas.id, req.params.id);
  res.status(201).json(await catalogoService.registrarMovimientoParque(id, validar(esquemas.movimientoParque, req.body), req.usuario));
}

async function listarMovimientosParques(req, res) {
  res.json(await catalogoService.listarMovimientosParques(validar(esquemas.filtroMovimientos, req.query)));
}

module.exports = {
  fijarPreciosMadera,
  listarParques,
  listarDisenos,
  actualizarParque,
  registrarMovimientoParque,
  listarMovimientosParques,
};
