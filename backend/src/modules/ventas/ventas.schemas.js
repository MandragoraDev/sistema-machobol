const { z, decimal } = require('../../utils/validar');
const { solicitud } = require('../cotizador/cotizador.schemas');
const { ESTADOS_VENTA } = require('./ventas.repository');

// Sin estado: las etapas de venta. CANCELADO muestra los pedidos anulados.
const filtro = z.object({
  estado: z.enum([...ESTADOS_VENTA, 'CANCELADO']).optional(),
});

// Fecha y hora de la reunión (ISO 8601, con zona horaria; el panel envía la hora de Bolivia).
const reunion = z.object({
  fecha_reunion: z.iso.datetime({ offset: true, error: 'Fecha y hora inválidas' }),
});

const precio = z.object({
  total_final: decimal(2, { min: 0.01, max: 9_999_999_999.99, mensaje: 'Ingresa el precio acordado en Bs' }),
  motivo: z.string({ error: 'Explica el cambio de precio' }).trim().min(5, 'Explica el cambio de precio (mínimo 5 caracteres)').max(500),
});

const solicitudReunion = z.object({
  preferencia: z.string().trim().max(300).optional(),
});

// Solo hace falta si el anticipo no está cubierto: por qué se inicia igual (p. ej., otro anticipo acordado en la reunión).
const inicioProduccion = z.object({
  motivo: z.string().trim().min(5, 'Explica por qué se inicia sin el anticipo completo (mínimo 5 caracteres)').max(500).optional(),
});

// El estado que se veía en la ficha (concurrencia optimista): si el pedido cambió entretanto, se rechaza.
const desde = z.object({ estado: z.string().regex(/^[A-Z_]{3,30}$/, 'Estado inválido') }, { error: 'Falta el estado que se veía en la ficha' });

// Anular un pedido (solo Admin).
const anulacion = z.object({
  motivo: z.string({ error: 'Explica por qué se anula el pedido' }).trim().min(5, 'Explica por qué se anula el pedido (mínimo 5 caracteres)').max(500),
  desde,
});

// Propuesta para un portón pedido por WhatsApp (Admin y Ventas, 2026-12-23): el material, las medidas (las del cliente
// u otras), los accesorios, el precio y el detalle de la propuesta, que el cliente ve en la proforma y en el mensaje.
const cotizacion = solicitud
  .pick({ madera_id: true, ancho_m: true, alto_m: true, accesorios: true })
  .extend({
    precio: decimal(2, { min: 0.01, max: 9_999_999_999.99, mensaje: 'Ingresa el precio de la cotización en Bs' }),
    nota: z.string().trim().max(1000, 'El detalle de la propuesta admite hasta 1000 caracteres').optional(),
    desde,
  });

module.exports = { filtro, reunion, precio, solicitudReunion, inicioProduccion, anulacion, cotizacion };
