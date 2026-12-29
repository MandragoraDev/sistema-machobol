const { Router } = require('express');
const { authenticate, authorize } = require('../../middlewares/auth');
const { validar } = require('../../utils/validar');
const { codigo: esquemaCodigo } = require('../pedidos/pedidos.schemas');
const logisticaService = require('../logistica/logistica.service');
const esquemas = require('./ventas.schemas');
const ventasService = require('./ventas.service');

// Embudo de venta (PLAN §2.5): Admin y Ventas ven las cotizaciones, envían el precio de los portones pedidos por
// WhatsApp y agendan reuniones.
// Acordar el precio, iniciar la producción y anular el pedido: solo el Admin (los pagos también los registra él, en /api/pagos).
const router = Router();

router.use(authenticate, authorize('ADMIN', 'VENTAS'));

const codigo = (req) => validar(esquemaCodigo, req.params.codigo);

router.get('/pedidos', async (req, res) => {
  res.json(await ventasService.listar(validar(esquemas.filtro, req.query)));
});

// Todas las reuniones con clientes (próximas y pasadas), para el calendario de Logística.
router.get('/reuniones', async (req, res) => {
  res.json(await ventasService.reuniones());
});

router.get('/resumen', async (req, res) => {
  res.json(await ventasService.resumen());
});

// La encargada de ventas envía al cliente la cotización de un portón (precio y nota): le llega la proforma por WhatsApp.
router.post('/pedidos/:codigo/cotizar', async (req, res) => {
  await ventasService.enviarCotizacion(codigo(req), validar(esquemas.cotizacion, req.body), req.usuario);
  res.json(await logisticaService.detalle(codigo(req)));
});

router.patch('/pedidos/:codigo/reunion', async (req, res) => {
  await ventasService.agendarReunion(codigo(req), validar(esquemas.reunion, req.body), req.usuario);
  res.json(await logisticaService.detalle(codigo(req)));
});

router.patch('/pedidos/:codigo/precio', authorize('ADMIN'), async (req, res) => {
  await ventasService.acordarPrecio(codigo(req), validar(esquemas.precio, req.body), req.usuario);
  res.json(await logisticaService.detalle(codigo(req)));
});

router.post('/pedidos/:codigo/iniciar-produccion', authorize('ADMIN'), async (req, res) => {
  const opciones = validar(esquemas.inicioProduccion, req.body ?? {});
  const { resultado, mensaje } = await ventasService.iniciarProduccion(codigo(req), req.usuario, opciones);
  res.json({ resultado, mensaje, pedido: await logisticaService.detalle(codigo(req)) });
});

// R-22: anular un pedido antes de la producción, con motivo (solo Admin).
router.post('/pedidos/:codigo/anular', authorize('ADMIN'), async (req, res) => {
  await ventasService.anular(codigo(req), validar(esquemas.anulacion, req.body), req.usuario);
  res.json(await logisticaService.detalle(codigo(req)));
});

module.exports = router;
