const logger = require('../../config/logger');
const { enSegundoPlano } = require('../../utils/segundoPlano');
const whatsappRepository = require('./whatsapp.repository');
const graph = require('./whatsapp.graph');
const { mensajeDeTexto } = require('./whatsapp.mensajes');
const { PLANTILLAS, ventanaAbierta, mensajeDePlantilla } = require('./whatsapp.plantillas');

/** Envía un mensaje (con su archivo, si lleva) y lo registra. Si Meta lo rechaza, queda registrado con el error. */
async function enviarYRegistrar(waId, clienteId, mensaje, archivo = null) {
  let enviado;
  try {
    enviado = await graph.enviar(waId, mensaje, archivo);
  } catch (err) {
    logger.error({ err, waId }, 'No se pudo enviar el mensaje de WhatsApp');
    await whatsappRepository.registrarSaliente(null, clienteId, { ...mensaje, error: err.message });
    return;
  }
  const contenido = enviado.archivoLocal ? { ...mensaje, archivo_local: enviado.archivoLocal } : mensaje;
  await whatsappRepository.registrarSaliente(enviado.id, clienteId, contenido);
}

/**
 * Aviso que el sistema envía por su cuenta sobre el pedido `codigo` (reunión agendada, producción iniciada…). Va a la
 * misma cola que las respuestas del bot a ese cliente, así nunca se adelanta a una respuesta en curso.
 * Si el cliente escribió en las últimas 24 h sale como texto; si no, WhatsApp exige la plantilla aprobada.
 */
function notificar(waId, clienteId, texto, codigo) {
  enSegundoPlano(`whatsapp:${waId}`, async () => {
    const abierta = ventanaAbierta(await whatsappRepository.ultimoEntrante(clienteId));
    const mensaje = abierta ? mensajeDeTexto(texto) : mensajeDePlantilla(PLANTILLAS.NOVEDAD_PEDIDO, [codigo, texto]);
    await enviarYRegistrar(waId, clienteId, mensaje);
  });
}

module.exports = { enviarYRegistrar, notificar };
