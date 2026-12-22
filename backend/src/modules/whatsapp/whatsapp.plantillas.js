// Plantillas de WhatsApp aprobadas por Meta. WhatsApp solo deja enviar texto libre dentro de las 24 h siguientes al
// último mensaje del cliente; fuera de esa ventana, un aviso del sistema (reunión agendada, producción iniciada, en ruta…)
// solo llega dentro de una plantilla aprobada. El sistema manda entonces el mismo texto como parámetro de la plantilla.
// Los avisos al encargado siempre usan plantilla: él no conversa con el bot, así que su ventana casi nunca está abierta.
//
// Se crean en la cuenta de WhatsApp Business con `npm run whatsapp:plantillas` (scripts/crear-plantillas-whatsapp.js).
// Funciones puras.

const IDIOMA = 'es';

const PLANTILLAS = {
  NOVEDAD_PEDIDO: {
    nombre: 'machobol_novedad_pedido',
    cuerpo: 'Hola, le escribimos de MACHOBOL sobre su pedido {{1}}.\n\n{{2}}\n\n'
      + 'Si tiene alguna consulta, responda a este mensaje.',
    ejemplo: ['MCH-2026-0003', 'Su pedido ya salió de nuestro taller y está en camino para la instalación.'],
  },
  // La cotización de un portón que envía Ventas, si el cliente no escribió en las últimas 24 h. Al tocar «Ver proforma»
  // se abre la ventana y el asistente le envía el PDF y la pregunta de la reunión; «Tengo dudas» avisa a un asesor.
  COTIZACION_LISTA: {
    nombre: 'machobol_cotizacion_lista',
    cuerpo: 'Hola, le escribimos de MACHOBOL: la cotización de su pedido {{1}} está lista.\n\n{{2}}\n\n'
      + 'Toque «Ver proforma» para recibirla en PDF y agendar una reunión con un asesor.',
    ejemplo: ['MCH-2026-0003', 'Portón Corredizo de 4,00 × 2,20 m en Cedro 1″, con motor. Precio: 23.500,00 Bs.'],
    botones: ['Ver proforma', 'Tengo dudas'],
  },
  AVISO_ENCARGADO: {
    nombre: 'machobol_aviso_encargado',
    cuerpo: 'Aviso del sistema MACHOBOL: {{1}}.\n\n{{2}}\n\nPuede ver el detalle en el panel de administración.',
    ejemplo: ['Madera insuficiente', 'Pedido MCH-2026-0003: se necesitan 9,68 m² de Cedro y hay 5,32 m².'],
  },
};

// Meta mide la ventana desde la hora del mensaje del cliente; aquí se cuenta desde que llegó al servidor, con margen.
const VENTANA_MS = 24 * 60 * 60 * 1000;
const MARGEN_MS = 15 * 60 * 1000;

// El cuerpo con los parámetros no puede pasar de 1024 caracteres; el texto fijo más largo ocupa ~115.
const MAX_PARAMETRO = 800;

/** true si el cliente escribió hace menos de 24 h (menos el margen): se le puede enviar texto libre. */
function ventanaAbierta(ultimoEntrante, ahora = new Date()) {
  if (!ultimoEntrante) return false;
  return ahora.getTime() - new Date(ultimoEntrante).getTime() < VENTANA_MS - MARGEN_MS;
}

/** Los parámetros de una plantilla no admiten saltos de línea, tabulaciones ni más de 4 espacios seguidos. */
function aParametro(texto) {
  const plano = String(texto).replace(/\s+/g, ' ').trim();
  return plano.length > MAX_PARAMETRO ? `${plano.slice(0, MAX_PARAMETRO - 1)}…` : plano;
}

/**
 * Mensaje de la Cloud API que envía `plantilla` con sus parámetros {{1}}, {{2}}… en orden. `payloads`, si la plantilla
 * tiene botones de respuesta rápida, es lo que llega en el webhook cuando el cliente toca cada uno (en el mismo orden).
 */
function mensajeDePlantilla(plantilla, parametros, payloads = []) {
  const botones = payloads.map((payload, indice) => ({
    type: 'button',
    sub_type: 'quick_reply',
    index: String(indice),
    parameters: [{ type: 'payload', payload }],
  }));
  return {
    type: 'template',
    template: {
      name: plantilla.nombre,
      language: { code: IDIOMA },
      components: [{ type: 'body', parameters: parametros.map((p) => ({ type: 'text', text: aParametro(p) })) }, ...botones],
    },
  };
}

/** Texto que ve el destinatario: el cuerpo de un mensaje de texto, o la plantilla con sus parámetros reemplazados. */
function textoVisible(mensaje) {
  if (mensaje?.type === 'text') return mensaje.text.body;
  if (mensaje?.type !== 'template') return null;
  const plantilla = Object.values(PLANTILLAS).find((p) => p.nombre === mensaje.template.name);
  const parametros = mensaje.template.components?.[0]?.parameters ?? [];
  return plantilla?.cuerpo.replace(/\{\{(\d+)\}\}/g, (_, n) => parametros[Number(n) - 1]?.text ?? '') ?? null;
}

module.exports = { IDIOMA, PLANTILLAS, ventanaAbierta, aParametro, mensajeDePlantilla, textoVisible };
