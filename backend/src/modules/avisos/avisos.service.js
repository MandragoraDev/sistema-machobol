// Avisos al encargado del negocio por WhatsApp: solicitudes de cotización de portones, madera insuficiente, stock bajo,
// solicitudes de reunión, clientes que piden un asesor y mensajes que el asistente no pudo responder. El número se configura en Configuración
// (configuracion_negocio.whatsapp_avisos). Sin número, el aviso solo queda en el log: el panel muestra igualmente las
// alertas de stock y las reuniones en el Dashboard.
//
// Los avisos al encargado no se guardan en mensajes_whatsapp (no es una conversación con un cliente). Si el encargado le
// escribió al bot en las últimas 24 h, su ventana está abierta y el aviso sale como texto; si no, va en la plantilla
// aprobada machobol_aviso_encargado.
const logger = require('../../config/logger');
const { enSegundoPlano } = require('../../utils/segundoPlano');
const clientesRepository = require('../clientes/clientes.repository');
const configuracionRepository = require('../configuracion/configuracion.repository');
const graph = require('../whatsapp/whatsapp.graph');
const { mensajeDeTexto } = require('../whatsapp/whatsapp.mensajes');
const { PLANTILLAS, ventanaAbierta, mensajeDePlantilla } = require('../whatsapp/whatsapp.plantillas');
const whatsappRepository = require('../whatsapp/whatsapp.repository');

const SECCIONES = {
  SOLICITUD_COTIZACION: '🧾 Nueva solicitud de cotización de portón',
  MADERA_INSUFICIENTE: '⚠️ Madera insuficiente',
  STOCK_BAJO: '⚠️ Stock bajo',
  REUNION_SOLICITADA: '📅 Nueva solicitud de reunión',
  ASESOR_SOLICITADO: '🙋 Un cliente pide hablar con un asesor',
  SIN_RESPUESTA: '⚠️ El asistente no pudo responder a un cliente',
};

// Un mismo aviso (misma `clave`) no se repite antes de este tiempo: si el cliente toca "Hablar con asesor" tres veces,
// o escribe varias veces mientras el asistente está caído, al encargado le llega un solo mensaje.
const ESPERA_MISMO_AVISO_MS = 30 * 60 * 1000;
const enviados = new Map();

function yaAvisado(clave, ahora = Date.now()) {
  for (const [k, cuando] of enviados) {
    if (ahora - cuando >= ESPERA_MISMO_AVISO_MS) enviados.delete(k);
  }
  if (enviados.has(clave)) return true;
  enviados.set(clave, ahora);
  return false;
}

/**
 * Envía el aviso en segundo plano (no demora la respuesta ni la hace fallar). Con `clave`, un aviso igual enviado hace
 * menos de 30 min se omite. Devuelve false si se omitió.
 */
function avisarEncargado(tipo, texto, { clave = null } = {}) {
  if (clave && yaAvisado(`${tipo}:${clave}`)) {
    logger.info({ aviso: tipo, clave }, 'Aviso repetido: no se reenvía al encargado');
    return false;
  }
  enSegundoPlano('avisos:encargado', async () => {
    const configuracion = await configuracionRepository.obtener();
    const numero = configuracion?.whatsapp_avisos;
    logger.warn({ aviso: tipo, numero: numero ?? null }, texto);
    if (!numero) return;
    try {
      const comoCliente = await clientesRepository.buscarPorWaId(numero);
      const abierta = comoCliente && ventanaAbierta(await whatsappRepository.ultimoEntrante(comoCliente.id));
      await graph.enviar(numero, abierta
        ? mensajeDeTexto(`*${SECCIONES[tipo]}*\n${texto}`)
        : mensajeDePlantilla(PLANTILLAS.AVISO_ENCARGADO, [SECCIONES[tipo], texto]));
    } catch (err) {
      logger.error({ err, aviso: tipo }, 'No se pudo enviar el aviso al encargado');
    }
  });
  return true;
}

/** Solo para las pruebas: olvida los avisos ya enviados. */
function olvidarAvisos() {
  enviados.clear();
}

module.exports = { avisarEncargado, olvidarAvisos };
