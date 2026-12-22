/**
 * Crea en la cuenta de WhatsApp Business las plantillas que usa el sistema (src/modules/whatsapp/whatsapp.plantillas.js)
 * y muestra su estado de revisión. Las que ya existen no se tocan: volver a ejecutarlo solo consulta su estado.
 * Meta revisa las plantillas de categoría "utilidad" en minutos; hasta que estén APPROVED, los avisos fuera de la ventana
 * de 24 h no llegan (el log de la API muestra el rechazo).
 *
 *   npm run whatsapp:plantillas
 *
 * Necesita WHATSAPP_ACCESS_TOKEN (con el permiso whatsapp_business_management) y WHATSAPP_BUSINESS_ACCOUNT_ID
 * (en Meta: WhatsApp → Configuración de la API, "Identificador de la cuenta de WhatsApp Business"), en backend/.env
 * o en el entorno. No usa la base de datos.
 */
const path = require('node:path');

require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });
const { IDIOMA, PLANTILLAS } = require('../src/modules/whatsapp/whatsapp.plantillas');

const token = process.env.WHATSAPP_ACCESS_TOKEN;
const cuenta = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;
const version = process.env.WHATSAPP_GRAPH_VERSION || 'v24.0';

async function graph(metodo, recurso, cuerpo) {
  const respuesta = await fetch(`https://graph.facebook.com/${version}/${recurso}`, {
    method: metodo,
    headers: { Authorization: `Bearer ${token}`, ...(cuerpo && { 'Content-Type': 'application/json' }) },
    body: cuerpo && JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(20_000),
  });
  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) {
    const error = datos.error ?? {};
    throw new Error(`Graph API ${respuesta.status}: ${error.error_user_msg || error.message || 'respuesta inesperada'}`);
  }
  return datos;
}

async function buscar(nombre) {
  const campos = 'name,language,status,category,rejected_reason';
  const { data } = await graph('GET', `${cuenta}/message_templates?name=${encodeURIComponent(nombre)}&fields=${campos}`);
  return data.find((p) => p.name === nombre && p.language === IDIOMA) ?? null;
}

async function main() {
  if (!token || !cuenta) {
    console.error('Define WHATSAPP_ACCESS_TOKEN y WHATSAPP_BUSINESS_ACCOUNT_ID (en backend/.env o en el entorno).');
    process.exitCode = 1;
    return;
  }
  for (const plantilla of Object.values(PLANTILLAS)) {
    const existente = await buscar(plantilla.nombre);
    if (existente) {
      const motivo = existente.rejected_reason && existente.rejected_reason !== 'NONE' ? ` · motivo: ${existente.rejected_reason}` : '';
      console.log(`${plantilla.nombre}: ya existe · ${existente.status} · ${existente.category}${motivo}`);
      continue;
    }
    const creada = await graph('POST', `${cuenta}/message_templates`, {
      name: plantilla.nombre,
      language: IDIOMA,
      category: 'UTILITY',
      components: [
        { type: 'BODY', text: plantilla.cuerpo, example: { body_text: [plantilla.ejemplo] } },
        // Botones de respuesta rápida: el payload de cada uno se fija al enviar la plantilla (mensajeDePlantilla).
        ...(plantilla.botones ? [{ type: 'BUTTONS', buttons: plantilla.botones.map((text) => ({ type: 'QUICK_REPLY', text })) }] : []),
      ],
    });
    console.log(`${plantilla.nombre}: creada · ${creada.status} · ${creada.category}`);
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
