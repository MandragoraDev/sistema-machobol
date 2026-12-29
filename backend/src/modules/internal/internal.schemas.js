const { z } = require('../../utils/validar');
const { solicitud } = require('../cotizador/cotizador.schemas');
const { codigo } = require('../pedidos/pedidos.schemas');

const waId = z.string().regex(/^\d{8,15}$/, 'Debe ser un número de WhatsApp (solo dígitos)');

const codigoCatalogo = (mensaje) => z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{2,40}$/, mensaje);

// Solicitud de cotización de un portón (2026-12-23): el tipo, el diseño del catálogo (si eligió uno), las medidas
// referenciales, los accesorios que eligió (desde el 2026-12-28: uno, los dos o ninguno, por su código) y el lugar de la
// instalación (la dirección escrita, la ubicación enviada por WhatsApp o las dos). Sin madera: la propone Ventas.
// `observaciones` lleva lo que el cliente mencionó por su cuenta (una madera) o que quiere otro diseño.
const solicitudPorton = solicitud
  .pick({ tipo_porton: true, ancho_m: true, alto_m: true })
  .extend({
    wa_id: waId,
    diseno: codigoCatalogo('Código de diseño inválido').optional(),
    accesorios: z.array(codigoCatalogo('Código de accesorio inválido')).max(5).optional(),
    direccion: z.string().trim().min(5, 'Escribe la dirección (mínimo 5 caracteres)').max(500).optional(),
    ubicacion: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).optional(),
    observaciones: z.string().trim().max(500).optional(),
  })
  .refine((s) => s.direccion || s.ubicacion, { message: 'Falta la ubicación o la dirección de la instalación', path: ['direccion'] });

// Un parque del catálogo (precio fijo), por su código: el que envían los botones del asistente ("MINI_KINDER").
const cotizacionParque = z.object({
  wa_id: waId,
  parque: codigoCatalogo('Código de parque inválido'),
});

// El cliente que conversa acepta la cotización y pide una reunión (con el día y horario que le convienen).
const reunion = z.object({ wa_id: waId, preferencia: z.string().trim().max(300).optional() });

const consultaEstado = z.object({ wa_id: waId, codigo: codigo.optional() });

// El cliente pide hablar con un asesor; `motivo` es lo que consultaba (p. ej. su último mensaje o el modelo que le interesa).
const asesor = z.object({ wa_id: waId, motivo: z.string().trim().max(300).optional() });

// Un mensaje que el asistente no entendió: la frase, hasta 3 intenciones probables y el formulario activo (si había).
const noEntendido = z.object({
  wa_id: waId,
  texto: z.string().trim().min(1, 'Falta el mensaje').max(1000),
  intenciones: z
    .array(z.object({ intencion: z.string().trim().min(1).max(60), confianza: z.number().min(0).max(1) }))
    .max(3)
    .default([]),
  formulario: z.string().trim().max(60).nullable().default(null),
});

module.exports = { solicitudPorton, cotizacionParque, noEntendido, reunion, consultaEstado, asesor, codigo };
