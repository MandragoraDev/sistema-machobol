const { Router } = require('express');
const { authenticate, authorize } = require('../../middlewares/auth');
const controller = require('./reportes.controller');

// Reportes (R-16): solo el Admin. ?desde=AAAA-MM-DD&hasta=AAAA-MM-DD, en hora de Bolivia.
const router = Router();

router.use(authenticate, authorize('ADMIN'));

router.get('/:tipo', controller.obtener); // cobros | pedidos | madera
router.get('/:tipo/:formato', controller.exportar); // csv | pdf

module.exports = router;
