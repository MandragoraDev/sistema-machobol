/**
 * Pruebas de estrés y de resistencia (Sprint 7; objetivo específico 6 y R-14).
 *
 * Estrés: sube las conexiones simultáneas por niveles contra tres endpoints y busca el punto de quiebre.
 * Resistencia: una corrida sostenida a carga moderada, por ventanas de un minuto, para ver si el sistema se degrada.
 *
 * Solo corre contra una base de datos LOCAL: levanta su propia API (en un puerto aparte) con esa base, WhatsApp en modo
 * simulado (sin WHATSAPP_ACCESS_TOKEN: no sale ningún mensaje) y sin Rasa (el webhook se mide hasta su respuesta 200;
 * la respuesta del bot corre en segundo plano y falla rápido, como si Rasa no estuviera). Escribe clientes y mensajes
 * de prueba: conviene la base de pruebas, que `npm test` vacía.
 *
 *   npm run pruebas:estres -- --base-pruebas                  usa TEST_DATABASE_URL (recomendado)
 *   npm run pruebas:estres -- --base postgres://…@localhost/x  otra base local
 *   npm run pruebas:estres -- --base-pruebas --rapido          versión corta, para probar el script (~1 min)
 *   Opciones: --niveles 10,25,50,100,200,400 --segundos 20 --umbral-ms 500
 *             --minutos-sostenida 5 (0 la omite) --conexiones-sostenida 10 (por endpoint) --puerto 4100
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execSync, spawn } = require('node:child_process');
const { parseArgs } = require('node:util');

const RAIZ = path.resolve(__dirname, '..');
require('dotenv').config({ path: path.join(RAIZ, '.env'), quiet: true });

const { values: opciones } = parseArgs({
  options: {
    base: { type: 'string' },
    'base-pruebas': { type: 'boolean', default: false },
    niveles: { type: 'string', default: '10,25,50,100,200,400' },
    segundos: { type: 'string', default: '20' },
    'umbral-ms': { type: 'string', default: '500' },
    'minutos-sostenida': { type: 'string', default: '5' },
    'conexiones-sostenida': { type: 'string', default: '10' },
    puerto: { type: 'string', default: '4100' },
    rapido: { type: 'boolean', default: false },
  },
});

const HOSTS_LOCALES = ['localhost', '127.0.0.1', '::1', '[::1]'];
const urlBase = opciones.base ?? (opciones['base-pruebas'] ? process.env.TEST_DATABASE_URL : process.env.DATABASE_URL);
if (!urlBase) {
  console.error('Falta la base de datos: usa --base-pruebas (TEST_DATABASE_URL) o --base postgres://…@localhost/…');
  process.exit(1);
}
const hostBase = new URL(urlBase).hostname;
if (!HOSTS_LOCALES.includes(hostBase)) {
  console.error(`La base de datos está en ${hostBase}: las pruebas de estrés solo corren contra una base local `
    + '(localhost o 127.0.0.1), nunca contra producción.\nUsa: npm run pruebas:estres -- --base-pruebas');
  process.exit(1);
}
// Desde aquí, todo el código del sistema (y la API que se levanta) usa la base local verificada.
process.env.DATABASE_URL = urlBase;

const autocannon = require('autocannon');
const { firmar } = require('../src/modules/whatsapp/whatsapp.firma');

const NIVELES = opciones.rapido ? [10, 50] : opciones.niveles.split(',').map(Number);
const SEGUNDOS = opciones.rapido ? 5 : Number(opciones.segundos);
const UMBRAL_MS = Number(opciones['umbral-ms']);
const VENTANA_S = opciones.rapido ? 15 : 60;
const VENTANAS = opciones.rapido ? 2 : Number(opciones['minutos-sostenida']);
const CONEXIONES_SOSTENIDA = Number(opciones['conexiones-sostenida']);
const PUERTO = Number(opciones.puerto);
const API = `http://127.0.0.1:${PUERTO}/api`;
// Punto de quiebre: más de 1 % de solicitudes fallidas, o el p97,5 por encima del doble del umbral.
const QUIEBRE_ERRORES = 0.01;
const QUIEBRE_LATENCIA_MS = 2 * UMBRAL_MS;
const SECRETO = process.env.WHATSAPP_APP_SECRET || 'secreto-de-app-para-pruebas-de-estres';
const CORRIDA = Date.now().toString(36);
const CLIENTES_SIMULADOS = 100;

// --- Base de datos y API propias -----------------------------------------------------------------

async function prepararBase() {
  execSync('npx node-pg-migrate up -m src/db/migrations', { cwd: RAIZ, env: process.env, stdio: 'pipe' });
  const db = require('../src/config/db');
  const { sembrar } = require('../src/db/seeds/run');
  const { firmarToken } = require('../src/modules/auth/auth.service');
  const admin = {
    nombre: process.env.ADMIN_NOMBRE || 'Administrador',
    email: (process.env.ADMIN_EMAIL || 'estres@machobol.local').trim().toLowerCase(),
    password: process.env.ADMIN_PASSWORD || `estres-${CORRIDA}-${Math.random()}`,
  };
  await db.withTransaction((client) => sembrar(client, admin));
  const { rows: [usuario] } = await db.query("SELECT id, nombre, rol FROM usuarios WHERE rol = 'ADMIN' AND activo ORDER BY id LIMIT 1");
  const { rows: [madera] } = await db.query(
    `SELECT pp.madera_id FROM precios_porton pp JOIN productos p ON p.id = pp.producto_id
     WHERE p.tipo_porton = 'CORREDIZO' ORDER BY pp.madera_id LIMIT 1`,
  );
  return { db, token: firmarToken(usuario), maderaId: madera.madera_id };
}

async function levantarApi() {
  const api = spawn(process.execPath, ['src/server.js'], {
    cwd: RAIZ,
    env: {
      ...process.env,
      PORT: String(PUERTO),
      LOG_LEVEL: 'warn',
      WHATSAPP_ACCESS_TOKEN: '',
      WHATSAPP_PHONE_NUMBER_ID: '',
      WHATSAPP_APP_SECRET: SECRETO,
      RASA_URL: 'http://127.0.0.1:9',
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let errores = '';
  api.stderr.on('data', (d) => { errores += d; });
  for (let i = 0; i < 60; i += 1) {
    try {
      if ((await fetch(`${API}/health`)).ok) return api;
    } catch { /* todavía arrancando */ }
    if (api.exitCode !== null) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  api.kill();
  throw new Error(`La API no arrancó en el puerto ${PUERTO}.\n${errores}`);
}

/** Memoria (RSS) del proceso de la API, en MB; null si el sistema no la informa. */
function memoriaMb(pid) {
  try {
    if (process.platform === 'win32') {
      const linea = execSync(`tasklist /FI "PID eq ${pid}" /FO CSV /NH`, { encoding: 'utf8' });
      const kb = Number(linea.split('","')[4].replace(/[^\d]/g, ''));
      return Math.round(kb / 1024);
    }
    return Math.round(Number(execSync(`ps -o rss= -p ${pid}`, { encoding: 'utf8' }).trim()) / 1024);
  } catch {
    return null;
  }
}

// --- Escenarios ----------------------------------------------------------------------------------

let mensajesEnviados = 0;

/** Notificación de Meta con un mensaje de texto, de uno de los clientes simulados, con wa_message_id único. */
function notificacionWhatsApp(prefijo) {
  mensajesEnviados += 1;
  const waId = `5917${String(9000000 + (mensajesEnviados % CLIENTES_SIMULADOS)).padStart(7, '0')}`;
  return JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [{
      id: 'WABA_ESTRES',
      changes: [{
        field: 'messages',
        value: {
          messaging_product: 'whatsapp',
          metadata: { display_phone_number: '59100000000', phone_number_id: 'SIMULADO' },
          contacts: [{ profile: { name: 'Cliente de estrés' }, wa_id: waId }],
          messages: [{
            from: waId,
            id: `${prefijo}.${mensajesEnviados}`,
            timestamp: String(Math.floor(Date.now() / 1000)),
            type: 'text',
            text: { body: 'hola, quiero un portón' },
          }],
        },
      }],
    }],
  });
}

function escenarios({ token, maderaId }) {
  return [
    { clave: 'health', titulo: 'Salud de la API y la BD', ruta: 'GET /api/health', opciones: { url: `${API}/health` } },
    {
      clave: 'cotizacion',
      titulo: 'Cálculo de una cotización',
      ruta: 'POST /api/cotizaciones/calcular',
      opciones: {
        url: `${API}/cotizaciones/calcular`,
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ tipo_porton: 'CORREDIZO', madera_id: maderaId, ancho_m: 4, alto_m: 2.2, accesorios: ['MOTOR_CORREDIZO'], fuera_ciudad: false }),
      },
    },
    {
      clave: 'webhook',
      titulo: 'Webhook de WhatsApp (firma HMAC)',
      ruta: 'POST /api/webhooks/whatsapp',
      opciones: (prefijo) => ({
        url: `${API}/webhooks/whatsapp`,
        requests: [{
          method: 'POST',
          path: '/api/webhooks/whatsapp',
          setupRequest: (req) => {
            const cuerpo = notificacionWhatsApp(prefijo);
            return { ...req, body: cuerpo, headers: { ...req.headers, 'content-type': 'application/json', 'x-hub-signature-256': firmar(cuerpo, SECRETO) } };
          },
        }],
      }),
    },
  ];
}

function cargar(escenario, conexiones, duracion, prefijo) {
  const base = typeof escenario.opciones === 'function' ? escenario.opciones(prefijo) : escenario.opciones;
  return new Promise((resolver, rechazar) => {
    autocannon({ ...base, connections: conexiones, duration: duracion, timeout: 10 }, (err, r) => (err ? rechazar(err) : resolver(r)));
  });
}

/** Métricas de una corrida de autocannon. `errors` ya incluye los timeouts; non2xx son respuestas con error. */
function metricas(r) {
  const fallidas = r.errors + r.non2xx;
  const intentos = r.requests.total + r.errors;
  return {
    rps: r.requests.average,
    total: r.requests.total,
    exitosas: r['2xx'],
    p50: r.latency.p50,
    p97_5: r.latency.p97_5,
    p99: r.latency.p99,
    max: r.latency.max,
    errores: r.errors,
    timeouts: r.timeouts,
    non2xx: r.non2xx,
    tasaError: intentos > 0 ? fallidas / intentos : 0,
  };
}

const quiebra = (m) => m.tasaError > QUIEBRE_ERRORES || m.p97_5 > QUIEBRE_LATENCIA_MS;
const pct = (x) => `${(x * 100).toFixed(2).replace('.', ',')} %`;
const ms = (x) => String(x).replace('.', ',');

// --- Corrida -------------------------------------------------------------------------------------

async function main() {
  const inicio = new Date();
  console.log(`Base de datos local: ${hostBase} · API propia en el puerto ${PUERTO} · WhatsApp simulado, sin Rasa`);
  const preparado = await prepararBase();
  const api = await levantarApi();
  const lista = escenarios(preparado);
  const resultados = Object.fromEntries(lista.map((e) => [e.clave, []]));
  const sostenida = [];
  let webhookExitosos = 0;
  // Al cortar cada corrida queda hasta una solicitud en vuelo por conexión: el servidor puede registrarla sin que
  // autocannon cuente su respuesta.
  let webhookEnVuelo = 0;
  const memoriaInicial = memoriaMb(api.pid);

  try {
    console.log(`\nEstrés: niveles ${NIVELES.join(', ')} conexiones · ${SEGUNDOS} s por nivel y endpoint`);
    for (const escenario of lista) {
      for (const nivel of NIVELES) {
        process.stdout.write(`  ${escenario.titulo}, ${nivel} conexiones… `);
        const m = metricas(await cargar(escenario, nivel, SEGUNDOS, `wamid.ESTRES.${CORRIDA}.n${nivel}`));
        if (escenario.clave === 'webhook') {
          webhookExitosos += m.exitosas;
          webhookEnVuelo += nivel;
        }
        resultados[escenario.clave].push({ nivel, ...m });
        console.log(`${Math.round(m.rps)} req/s · p97,5 ${m.p97_5} ms · fallidas ${pct(m.tasaError)}`);
        await new Promise((r) => setTimeout(r, 2000)); // la API respira entre niveles
      }
    }

    if (VENTANAS > 0) {
      console.log(`\nResistencia: ${VENTANAS} ventanas de ${VENTANA_S} s · ${CONEXIONES_SOSTENIDA} conexiones por endpoint, los tres a la vez`);
      for (let v = 1; v <= VENTANAS; v += 1) {
        const corridas = await Promise.all(lista.map((e) => cargar(e, CONEXIONES_SOSTENIDA, VENTANA_S, `wamid.ESTRES.${CORRIDA}.s${v}`)));
        const ventana = { ventana: v, memoria: memoriaMb(api.pid) };
        lista.forEach((e, i) => { ventana[e.clave] = metricas(corridas[i]); });
        webhookExitosos += ventana.webhook.exitosas;
        webhookEnVuelo += CONEXIONES_SOSTENIDA;
        sostenida.push(ventana);
        console.log(`  Ventana ${v}: ${lista.map((e) => `${e.clave} p97,5 ${ventana[e.clave].p97_5} ms (${pct(ventana[e.clave].tasaError)})`).join(' · ')}`
          + (ventana.memoria ? ` · API ${ventana.memoria} MB` : ''));
      }
    }

    // Integridad: cada webhook respondido con 200 dejó su mensaje registrado (se registra antes de responder).
    const salud = await fetch(`${API}/health`).then((r) => r.ok).catch(() => false);
    const { rows: [{ n }] } = await preparado.db.query(
      "SELECT count(*)::int AS n FROM mensajes_whatsapp WHERE direccion = 'IN' AND wa_message_id LIKE $1",
      [`wamid.ESTRES.${CORRIDA}.%`],
    );
    const informe = escribirInforme({ inicio, resultados, lista, sostenida, salud, registrados: n, webhookExitosos, webhookEnVuelo, memoriaInicial });
    console.log(`\nInforme guardado en ${informe}`);
  } finally {
    api.kill();
    await preparado.db.pool.end();
  }
}

// --- Informe -------------------------------------------------------------------------------------

function escribirInforme({ inicio, resultados, lista, sostenida, salud, registrados, webhookExitosos, webhookEnVuelo, memoriaInicial }) {
  const fecha = new Date();
  const cpus = os.cpus();
  const lineas = [
    `# Pruebas de estrés y resistencia — ${fecha.toLocaleString('es-BO')}`,
    '',
    `- **Equipo:** ${cpus[0]?.model ?? 'CPU'} (${cpus.length} hilos), ${Math.round(os.totalmem() / 2 ** 30)} GB de RAM, ${os.platform()}; Node ${process.version}.`,
    `- **Montaje:** API propia (un proceso de Node) contra PostgreSQL local (${hostBase}); el cliente de carga (autocannon) corre en el mismo equipo.`,
    '- **WhatsApp:** modo simulado (no sale ningún mensaje). Rasa apagado: el webhook se mide hasta su respuesta 200 (registra el cliente y el mensaje); la respuesta del bot corre en segundo plano y falla rápido.',
    `- **Duración:** ${Math.round((fecha - inicio) / 1000)} s en total.`,
    '',
    '## Definiciones',
    '',
    '- **Solicitudes por segundo:** promedio de respuestas recibidas por segundo durante el nivel.',
    '- **p50, p97,5 y p99:** latencias en milisegundos por debajo de las cuales quedó el 50 %, el 97,5 % y el 99 % de las respuestas.',
    '- **Errores:** conexiones fallidas o sin respuesta (incluye los **timeouts**, a los 10 s). **No 2xx:** respuestas con código de error.',
    '- **Fallidas:** (errores + respuestas no 2xx) / (respuestas + errores).',
    `- **Punto de quiebre:** el primer nivel en que las fallidas superan el ${pct(QUIEBRE_ERRORES)} **o** el p97,5 supera el doble del umbral de aceptación (2 × ${UMBRAL_MS} ms = ${QUIEBRE_LATENCIA_MS} ms).`,
    `- **Resistencia:** carga sostenida y moderada (${CONEXIONES_SOSTENIDA} conexiones por endpoint, los tres a la vez), medida por ventanas de ${VENTANA_S} s. Es estable si ninguna ventana quiebra, el p97,5 de la última ventana no supera 1,5 veces el de la primera y la API sigue respondiendo al final.`,
    '',
    '## Estrés por niveles',
    '',
  ];
  for (const escenario of lista) {
    const filas = resultados[escenario.clave];
    const quiebre = filas.find(quiebra);
    lineas.push(
      `### ${escenario.titulo} — \`${escenario.ruta}\``,
      '',
      '| Conexiones | Solicitudes/s | Respuestas | p50 | p97,5 | p99 | Máx | Errores | Timeouts | No 2xx | Fallidas |',
      '|---|---|---|---|---|---|---|---|---|---|---|',
      ...filas.map((f) => `| ${f.nivel} | ${Math.round(f.rps)} | ${f.total} | ${ms(f.p50)} | ${ms(f.p97_5)} | ${ms(f.p99)} | ${ms(f.max)} | ${f.errores} | ${f.timeouts} | ${f.non2xx} | ${pct(f.tasaError)}${quiebra(f) ? ' ⚠' : ''} |`),
      '',
      quiebre
        ? `**Punto de quiebre: ${quiebre.nivel} conexiones** (${quiebre.tasaError > QUIEBRE_ERRORES ? `fallidas ${pct(quiebre.tasaError)}` : `p97,5 = ${ms(quiebre.p97_5)} ms`}).`
        : `**Sin punto de quiebre** hasta ${filas.at(-1)?.nivel} conexiones.`,
      '',
    );
  }

  if (sostenida.length > 0) {
    const primera = sostenida[0];
    const ultima = sostenida.at(-1);
    const estable = sostenida.every((v) => lista.every((e) => !quiebra(v[e.clave])))
      && lista.every((e) => ultima[e.clave].p97_5 <= Math.max(1.5 * primera[e.clave].p97_5, 5))
      && salud;
    lineas.push(
      '## Resistencia (carga sostenida)',
      '',
      `| Ventana | ${lista.map((e) => `${e.clave}: sol./s · p97,5 · fallidas`).join(' | ')} | Memoria de la API |`,
      `|---|${lista.map(() => '---').join('|')}|---|`,
      ...sostenida.map((v) => `| ${v.ventana} | ${lista.map((e) => `${Math.round(v[e.clave].rps)} · ${ms(v[e.clave].p97_5)} ms · ${pct(v[e.clave].tasaError)}`).join(' | ')} | ${v.memoria ? `${v.memoria} MB` : 'no disponible'} |`),
      '',
      `- Peor ventana por endpoint: ${lista.map((e) => {
        const peor = sostenida.reduce((a, v) => (v[e.clave].p97_5 > a[e.clave].p97_5 ? v : a));
        return `${e.clave} ${ms(peor[e.clave].p97_5)} ms (ventana ${peor.ventana})`;
      }).join(' · ')}. Una baja pasajera puede coincidir con el mantenimiento automático de PostgreSQL (autovacuum) sobre las tablas que la misma prueba llenó.`,
      `- Memoria de la API al empezar: ${memoriaInicial ? `${memoriaInicial} MB` : 'no disponible'}.`,
      `- La API respondía al terminar: **${salud ? 'sí' : 'no'}**.`,
      `- Resultado: **${estable ? 'estable' : 'se degradó'}** según la definición de arriba.`,
      '',
    );
  }

  // Un mensaje aceptado (200) siempre queda registrado: el registro ocurre antes de responder. Puede haber más
  // registrados que respuestas contadas (las que quedaron en vuelo al cortar), pero nunca menos.
  const extra = registrados - webhookExitosos;
  const integro = extra >= 0 && extra <= webhookEnVuelo;
  let veredicto;
  if (integro) {
    veredicto = `**Íntegro:** cada mensaje aceptado quedó registrado. Los ${extra} de más son solicitudes en vuelo al cortar `
      + 'cada corrida: el servidor las registró, pero autocannon ya no esperó su respuesta.';
  } else if (extra < 0) {
    veredicto = `**Se perdieron ${-extra} mensajes:** hay menos registrados que respuestas 200. Revisar el log de la API.`;
  } else {
    veredicto = `**Revisar:** hay ${extra} mensajes registrados de más, por encima de las solicitudes que podían quedar en vuelo.`;
  }
  lineas.push(
    '## Integridad del webhook',
    '',
    `- Webhooks respondidos con 200 (contados por autocannon): **${webhookExitosos}**.`,
    `- Mensajes registrados en \`mensajes_whatsapp\` en esta corrida: **${registrados}**.`,
    `- Solicitudes que podían quedar en vuelo al cortar cada corrida (una por conexión): hasta **${webhookEnVuelo}**.`,
    '',
    veredicto,
    '',
  );

  const carpeta = path.join(RAIZ, 'pruebas/resultados');
  fs.mkdirSync(carpeta, { recursive: true });
  const dos = (n) => String(n).padStart(2, '0');
  const archivo = path.join(carpeta, `estres-${fecha.getFullYear()}${dos(fecha.getMonth() + 1)}${dos(fecha.getDate())}-${dos(fecha.getHours())}${dos(fecha.getMinutes())}.md`);
  fs.writeFileSync(archivo, lineas.join('\n'));
  return archivo;
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
