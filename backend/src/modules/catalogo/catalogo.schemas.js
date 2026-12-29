const { z, decimal } = require('../../utils/validar');

const id = z.coerce.number().int().positive();

// Precio por m² de una madera para cada tipo de portón; null quita el precio (la madera deja de ofrecerse).
const precio = decimal(2, { min: 0.01, max: 9_999_999_999.99, mensaje: 'Ingresa el precio por m² en Bs' }).nullable();

const preciosMadera = z
  .object({ CORREDIZO: precio, BATIENTE: precio, ELEVADIZO: precio })
  .partial()
  .refine((cambios) => Object.keys(cambios).length > 0, 'No hay precios que guardar');

// Lo que el Admin puede cambiar de un parque. La descripción vacía se guarda como null.
const cambiosParque = z
  .object({
    precio_fijo: decimal(2, { min: 0.01, max: 9_999_999_999.99, mensaje: 'Ingresa el precio del parque en Bs' }),
    descripcion: z.string().trim().max(500, 'La descripción admite hasta 500 caracteres').transform((t) => t || null).nullable(),
    activo: z.boolean(),
  })
  .partial()
  .refine((cambios) => Object.keys(cambios).length > 0, 'No hay cambios que guardar');

// Llegaron o salieron parques de un modelo. La salida a mano explica por qué (la de una venta la registra el sistema).
const movimientoParque = z
  .object({
    tipo: z.enum(['INGRESO', 'SALIDA'], { error: 'Elige si llegaron o salieron' }),
    cantidad: z.coerce.number({ error: 'Ingresa cuántos parques' }).int('Ingresa un número entero de parques')
      .min(1, 'Ingresa al menos 1 parque').max(999, 'Ingresa como máximo 999 parques'),
    motivo: z.string().trim().max(300, 'El motivo admite hasta 300 caracteres').optional(),
  })
  .refine((m) => m.tipo === 'INGRESO' || m.motivo, { message: 'Explica por qué salen los parques', path: ['motivo'] });

const filtroMovimientos = z.object({
  limite: z.coerce.number().int().min(1).max(100).default(10),
});

module.exports = { id, preciosMadera, cambiosParque, movimientoParque, filtroMovimientos };
