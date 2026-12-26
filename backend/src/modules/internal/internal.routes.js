const { Router } = require('express');
const { autenticarServicio } = require('../../middlewares/servicio');
const controller = require('./internal.controller');

// API para el servidor de acciones de Rasa. No acepta JWT de usuarios: solo el token de servicio.
const router = Router();

router.use(autenticarServicio);

router.get('/catalogo', controller.catalogo);
// Portones: la solicitud va a Ventas, que arma la propuesta y envía el precio (el bot no cotiza portones ni ofrece
// maderas). Parques: precio fijo del catálogo.
router.post('/solicitudes-porton', controller.solicitarCotizacionPorton);
router.post('/cotizaciones/parque', controller.cotizarParque);
router.get('/negocio', controller.negocio);
router.get('/pedidos/estado', controller.estadoPedidos);
router.post('/pedidos/:codigo/reunion', controller.solicitarReunion);
router.post('/asesor', controller.solicitarAsesor);
router.post('/no-entendidos', controller.registrarNoEntendido);

module.exports = router;
