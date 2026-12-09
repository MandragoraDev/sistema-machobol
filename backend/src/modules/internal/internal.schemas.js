const { z } = require('../../utils/validar');
const { solicitud, consultaMaderas } = require('../cotizador/cotizador.schemas');
const { codigo } = require('../pedidos/pedidos.schemas');

const waId = z.string().regex(/^\d{8,15}$/, 'Debe ser un número de WhatsApp (solo dígitos)');

// El bot cotiza en nombre del cliente que conversa (wa_id) y con su misma solicitud que el panel.
const cotizacion = solicitud.extend({ wa_id: waId });

// Un parque del catálogo (precio fijo), por su código: el que envían los botones del asistente ("MINI_KINDER").
const cotizacionParque = z.object({
  wa_id: waId,
  parque: z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{2,40}$/, 'Código de parque inválido'),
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

module.exports = { cotizacion, cotizacionParque, noEntendido, consultaMaderas, reunion, consultaEstado, asesor, codigo };
