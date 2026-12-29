const { Router } = require('express');
const { authenticate, authorize } = require('../../middlewares/auth');
const controller = require('./catalogo.controller');

// Catálogo y precios: solo el Admin los modifica (PLAN §2.5). Los precios de los portones se leen junto con el
// inventario; los catálogos de parques y de diseños de portón los ven todos los roles (Ventas los muestra en las
// reuniones).
const router = Router();

router.put('/precios/:maderaId', authenticate, authorize('ADMIN'), controller.fijarPreciosMadera);
router.get('/parques', authenticate, controller.listarParques);
router.put('/parques/:id', authenticate, authorize('ADMIN'), controller.actualizarParque);
router.get('/portones', authenticate, controller.listarDisenos);

module.exports = router;
