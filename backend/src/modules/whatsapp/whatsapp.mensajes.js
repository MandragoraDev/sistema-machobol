// Traducción entre el formato de la Cloud API de WhatsApp y el canal REST de Rasa. Funciones puras.

// Límites de WhatsApp para mensajes interactivos y de texto.
const MAX_BOTONES = 3;
const MAX_TITULO_BOTON = 20;
const MAX_FILAS_LISTA = 10;
const MAX_TITULO_FILA = 24;
const MAX_CUERPO_INTERACTIVO = 1024;
const MAX_TEXTO = 4096;

const WA_ID = /^\d{8,15}$/;
const MAX_WA_MESSAGE_ID = 128;

const lista = (valor) => (Array.isArray(valor) ? valor : []);
const recortar = (texto, maximo) => (texto.length > maximo ? `${texto.slice(0, maximo - 1)}…` : texto);

/**
 * Mensajes de clientes contenidos en una notificación de Meta: `[{ waId, nombre, mensaje }]`.
 * Se ignoran los avisos de estado (enviado, entregado, leído) y cualquier entrada mal formada.
 */
function extraerMensajes(notificacion) {
  const mensajes = [];
  if (notificacion?.object !== 'whatsapp_business_account') return mensajes;
  for (const entrada of lista(notificacion.entry)) {
    for (const cambio of lista(entrada?.changes)) {
      if (cambio?.field !== 'messages') continue;
      const nombres = new Map(lista(cambio.value?.contacts).map((c) => [c?.wa_id, c?.profile?.name]));
      for (const mensaje of lista(cambio.value?.messages)) {
        const idValido = typeof mensaje?.id === 'string' && mensaje.id.length <= MAX_WA_MESSAGE_ID;
        if (!idValido || !WA_ID.test(mensaje.from ?? '')) continue;
        const nombre = nombres.get(mensaje.from);
        mensajes.push({ waId: mensaje.from, nombre: typeof nombre === 'string' ? nombre.slice(0, 120) : null, mensaje });
      }
    }
  }
  return mensajes;
}

/**
 * Mensajes del sistema que Meta no pudo entregar: `[{ waId, waMessageId, errores: [{ codigo, titulo, detalle }] }]`.
 * Llegan como avisos de estado "failed"; p. ej. 131047 (fuera de la ventana de 24 h, faltó la plantilla) o 131030
 * (con el número de prueba, el destinatario no está en la lista de números permitidos).
 */
function extraerFallos(notificacion) {
  const fallos = [];
  if (notificacion?.object !== 'whatsapp_business_account') return fallos;
  for (const entrada of lista(notificacion.entry)) {
    for (const cambio of lista(entrada?.changes)) {
      if (cambio?.field !== 'messages') continue;
      for (const estado of lista(cambio.value?.statuses)) {
        if (estado?.status !== 'failed') continue;
        fallos.push({
          waId: estado.recipient_id ?? null,
          waMessageId: estado.id ?? null,
          errores: lista(estado.errors).map((e) => ({ codigo: e?.code, titulo: e?.title, detalle: e?.error_data?.details })),
        });
      }
    }
  }
  return fallos;
}

const coordenada = (valor, maximo) => (typeof valor === 'number' && Number.isFinite(valor) && Math.abs(valor) <= maximo
  ? Math.round(valor * 1e6) / 1e6
  : null);

/**
 * La ubicación que envía el cliente (📎 → Ubicación), como si tocara un botón: /compartir_ubicacion{"latitud": …,
 * "longitud": …, "direccion": "…"}. La dirección es el nombre o la dirección del lugar, si eligió uno de la lista.
 */
function ubicacionParaRasa(ubicacion) {
  const latitud = coordenada(ubicacion?.latitude, 90);
  const longitud = coordenada(ubicacion?.longitude, 180);
  if (latitud === null || longitud === null) return null;
  const lugar = [ubicacion.name, ubicacion.address]
    .filter((parte) => typeof parte === 'string' && parte.trim())
    .map((parte) => parte.replace(/\s+/g, ' ').trim())
    .join(', ')
    .slice(0, 300);
  return `/compartir_ubicacion${JSON.stringify({ latitud, longitud, ...(lugar && { direccion: lugar }) })}`;
}

/**
 * Texto que se reenvía a Rasa, o null si el tipo de mensaje no se procesa (audio, imagen…).
 * En texto libre se quita la "/" inicial: en Rasa, "/intent{...}" fuerza un intent con entidades,
 * y eso solo debe llegar desde los botones que envía el propio bot (o, armado aquí, desde una ubicación).
 */
function textoParaRasa(mensaje) {
  switch (mensaje.type) {
    case 'text':
      return (mensaje.text?.body ?? '').replace(/^[\s/]+/, '').trim() || null;
    case 'interactive': {
      const respuesta = mensaje.interactive?.button_reply ?? mensaje.interactive?.list_reply;
      return respuesta?.id || respuesta?.title || null;
    }
    case 'button': // respuesta rápida de una plantilla
      return mensaje.button?.payload || mensaje.button?.text || null;
    case 'location':
      return ubicacionParaRasa(mensaje.location);
    default:
      return null;
  }
}

function mensajeDeTexto(texto) {
  return { type: 'text', text: { body: recortar(texto, MAX_TEXTO), preview_url: false } };
}

function interactivo(texto, botones) {
  const body = { text: recortar(texto, MAX_CUERPO_INTERACTIVO) };
  if (botones.length <= MAX_BOTONES) {
    const buttons = botones.map((b) => ({ type: 'reply', reply: { id: b.payload, title: recortar(b.title, MAX_TITULO_BOTON) } }));
    return { type: 'interactive', interactive: { type: 'button', body, action: { buttons } } };
  }
  const rows = botones.map((b) => ({ id: b.payload, title: recortar(b.title, MAX_TITULO_FILA) }));
  return {
    type: 'interactive',
    interactive: { type: 'list', body, action: { button: 'Ver opciones', sections: [{ title: 'Opciones', rows }] } },
  };
}

function botonesValidos(valor) {
  return lista(valor).filter((b) => typeof b?.title === 'string' && typeof b?.payload === 'string');
}

/**
 * Tarjeta de producto: foto de cabecera, texto y hasta 3 botones en un solo mensaje, para que la foto nunca llegue
 * después de los botones (Meta descarga las fotos aparte y pueden llegar fuera de orden). Sin foto o con más de
 * 3 botones, queda como un mensaje interactivo común.
 */
function tarjeta({ imagen, texto, botones }) {
  const opciones = botonesValidos(botones);
  if (typeof imagen !== 'string' || opciones.length === 0 || opciones.length > MAX_BOTONES) {
    return opciones.length > 0 ? interactivo(texto, opciones) : mensajeDeTexto(texto);
  }
  const mensaje = interactivo(texto, opciones);
  mensaje.interactive.header = { type: 'image', image: { link: imagen } };
  return mensaje;
}

/**
 * Convierte las respuestas de Rasa en mensajes de WhatsApp: hasta 3 botones → botones de respuesta;
 * hasta 10 → lista desplegable; más → texto con las opciones numeradas.
 * Una respuesta `custom` con `adjunto` se convierte en `{ type: 'adjunto' }`: el archivo lo arma el servicio.
 * Una `custom` con `tarjeta` ({ imagen, texto, botones }) es un mensaje interactivo con foto de cabecera.
 */
function aMensajesWhatsApp(respuestasRasa) {
  const salida = [];
  for (const respuesta of lista(respuestasRasa)) {
    const texto = typeof respuesta?.text === 'string' ? respuesta.text : '';
    const botones = botonesValidos(respuesta?.buttons);
    const { adjunto, pedido, tarjeta: datosTarjeta } = respuesta?.custom ?? {};
    if (typeof adjunto === 'string' && typeof pedido === 'string') {
      salida.push({ type: 'adjunto', adjunto: { tipo: adjunto, pedido } });
    } else if (typeof datosTarjeta?.texto === 'string' && datosTarjeta.texto) {
      salida.push(tarjeta(datosTarjeta));
    } else if (typeof respuesta?.image === 'string') {
      salida.push({ type: 'image', image: { link: respuesta.image, ...(texto && { caption: recortar(texto, MAX_CUERPO_INTERACTIVO) }) } });
    } else if (botones.length > 0 && botones.length <= MAX_FILAS_LISTA) {
      salida.push(interactivo(texto || 'Elija una opción:', botones));
    } else if (texto) {
      salida.push(mensajeDeTexto([texto, ...botones.map((b, i) => `${i + 1}. ${b.title}`)].join('\n')));
    }
  }
  return salida;
}

module.exports = { extraerMensajes, extraerFallos, textoParaRasa, aMensajesWhatsApp, mensajeDeTexto, mensajeConBotones: interactivo };
