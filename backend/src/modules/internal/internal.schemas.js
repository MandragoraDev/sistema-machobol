const { z } = require('../../utils/validar');
const { solicitud, consultaMaderas: consultaMaderasPanel } = require('../cotizador/cotizador.schemas');
const { codigo } = require('../pedidos/pedidos.schemas');

const waId = z.string().regex(/^\d{8,15}$/, 'Debe ser un número de WhatsApp (solo dígitos)');

const codigoCatalogo = (mensaje) => z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{2,40}$/, mensaje);

// Solicitud de cotización de un portón (2026-12-22): lo mismo que se cotiza en el panel (tipo, madera, medidas
// referenciales y accesorios), más el diseño del catálogo (si eligió uno) y el lugar de la instalación: la dirección
// escrita, la ubicación enviada por WhatsApp o las dos. El traslado se deduce de la ubicación: no se pregunta aparte.
const solicitudPorton = solicitud
  .omit({ fuera_ciudad: true })
  .extend({
    wa_id: waId,
    diseno: codigoCatalogo('Código de diseño inválido').optional(),
    direccion: z.string().trim().min(5, 'Escribe la dirección (mínimo 5 caracteres)').max(500).optional(),
    ubicacion: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).optional(),
    observaciones: z.string().trim().max(300).optional(),
  })
  .refine((s) => s.direccion || s.ubicacion, { message: 'Falta la ubicación o la dirección de la instalación', path: ['direccion'] });

// Maderas para el bot: con el diseño elegido, solo las de su material (2026-12-23).
const consultaMaderas = consultaMaderasPanel.extend({ diseno: codigoCatalogo('Código de diseño inválido').optional() });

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

module.exports = { solicitudPorton, cotizacionParque, noEntendido, consultaMaderas, reunion, consultaEstado, asesor, codigo };
