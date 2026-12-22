const { validar } = require('../../utils/validar');
const esquemas = require('./internal.schemas');
const internalService = require('./internal.service');

async function catalogo(req, res) {
  res.json(await internalService.catalogo());
}

async function solicitarCotizacionPorton(req, res) {
  res.status(201).json(await internalService.solicitarCotizacionPorton(validar(esquemas.solicitudPorton, req.body)));
}

async function cotizarParque(req, res) {
  res.status(201).json(await internalService.cotizarParque(validar(esquemas.cotizacionParque, req.body)));
}

async function maderas(req, res) {
  res.json(await internalService.maderas(validar(esquemas.consultaMaderas, req.query)));
}

async function negocio(req, res) {
  res.json(await internalService.negocio());
}

async function estadoPedidos(req, res) {
  res.json(await internalService.estadoPedidos(validar(esquemas.consultaEstado, req.query)));
}

async function solicitarReunion(req, res) {
  const codigo = validar(esquemas.codigo, req.params.codigo);
  res.json(await internalService.solicitarReunion(codigo, validar(esquemas.reunion, req.body)));
}

async function solicitarAsesor(req, res) {
  res.json(await internalService.solicitarAsesor(validar(esquemas.asesor, req.body)));
}

async function registrarNoEntendido(req, res) {
  res.status(201).json(await internalService.registrarNoEntendido(validar(esquemas.noEntendido, req.body)));
}

module.exports = {
  catalogo, solicitarCotizacionPorton, cotizarParque, maderas, negocio, estadoPedidos, solicitarReunion, solicitarAsesor, registrarNoEntendido,
};
