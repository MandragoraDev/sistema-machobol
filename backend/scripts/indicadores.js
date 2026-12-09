/**
 * Indicadores de la tesis con los datos reales del sistema (Tabla 3: I2; Tabla 4: I1, I2 e I3) y las frases que el
 * asistente no entendió, para reentrenarlo. Solo lee: todo corre en UNA transacción READ ONLY, así que es seguro
 * contra la base de producción (Supabase), que es la que indica DATABASE_URL en backend/.env.
 *
 *   npm run indicadores -- --desde 2026-12-14 --hasta 2026-12-23
 *   npm run indicadores -- --desde 2026-12-14 --hasta 2026-12-23 --salida ../docs/indicadores
 *
 * Genera indicadores-<desde>_<hasta>.md (cada indicador con su definición y su resultado) y
 * no-entendidos-<desde>_<hasta>.csv (para Excel en español), por defecto en backend/pruebas/resultados (fuera de git:
 * tienen datos de clientes).
 */
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const db = require('../src/config/db');
const env = require('../src/config/env');
const { rango } = require('../src/modules/reportes/reportes.schemas');
const { calcular, generarInforme, generarCsvFallas } = require('../src/modules/indicadores/indicadores.service');

const { values: opciones } = parseArgs({
  options: {
    desde: { type: 'string' },
    hasta: { type: 'string' },
    salida: { type: 'string', default: path.resolve(__dirname, '../pruebas/resultados') },
  },
});

async function main() {
  const fechas = rango.safeParse({ desde: opciones.desde, hasta: opciones.hasta });
  if (!fechas.success) {
    throw new Error(`Indica el rango: npm run indicadores -- --desde AAAA-MM-DD --hasta AAAA-MM-DD (${fechas.error.issues.map((i) => i.message).join('; ')})`);
  }
  const { desde, hasta } = fechas.data;
  const base = new URL(env.databaseUrl).hostname;
  console.log(`Leyendo ${base} en una transacción de solo lectura, del ${desde} al ${hasta} (hora de Bolivia)…`);

  const resultado = await db.withReadOnlyTransaction((client) => calcular(client, { desde, hasta }));

  fs.mkdirSync(opciones.salida, { recursive: true });
  const sufijo = `${desde}_${hasta}`;
  const archivoCsv = path.join(opciones.salida, `no-entendidos-${sufijo}.csv`);
  const archivoMd = path.join(opciones.salida, `indicadores-${sufijo}.md`);
  fs.writeFileSync(archivoCsv, generarCsvFallas(resultado));
  fs.writeFileSync(archivoMd, generarInforme(resultado, { base, archivoCsv: path.basename(archivoCsv) }));

  const { respuesta, cotizacion, quiebres, trazabilidad } = resultado;
  const s = (x) => (x === null ? '—' : x.toFixed(1).replace('.', ','));
  console.log(`I2 (Tabla 3) respuesta del agente: mediana ${s(respuesta.mediana)} s · p95 ${s(respuesta.p95)} s · n = ${respuesta.n}`);
  console.log(`I1 (Tabla 4) cotización: mediana ${s(cotizacion.mediana === null ? null : cotizacion.mediana / 60)} min · n = ${cotizacion.n}`);
  console.log(`I2 (Tabla 4) quiebres de stock: ${quiebres.quiebres} de ${quiebres.intentos} (${s(quiebres.porcentaje)} %)`);
  console.log(`I3 (Tabla 4) trazabilidad completa: ${trazabilidad.completos} de ${trazabilidad.pedidos} (${s(trazabilidad.porcentaje)} %)`);
  console.log(`Mensajes no entendidos o sin asistente: ${resultado.fallas.length}`);
  console.log(`\nInforme: ${archivoMd}\nCSV: ${archivoCsv}`);
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => db.pool.end());
