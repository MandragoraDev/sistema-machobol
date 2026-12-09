const { validar } = require('../../utils/validar');
const esquemas = require('./reportes.schemas');
const reportesService = require('./reportes.service');
const { generarCsv } = require('./reportes.csv');
const { generarPdf } = require('./reportes.pdf');

async function leer(req) {
  const tipo = validar(esquemas.tipo, req.params.tipo);
  return reportesService.generar(tipo, validar(esquemas.rango, req.query));
}

/** Vista previa para el panel: columnas, filas, totales y notas. */
async function obtener(req, res) {
  res.json(await leer(req));
}

/** Descarga en CSV (Excel en español) o en PDF: cobros_2026-12-01_2026-12-31.csv. */
async function exportar(req, res) {
  const formato = validar(esquemas.formato, req.params.formato);
  const reporte = await leer(req);
  const nombre = `${reporte.reporte}_${reporte.desde}_${reporte.hasta}.${formato}`;
  res.set('Content-Disposition', `attachment; filename="${nombre}"`);
  if (formato === 'csv') {
    res.type('text/csv; charset=utf-8').send(generarCsv(reporte));
  } else {
    res.type('application/pdf').send(await generarPdf(reporte));
  }
}

module.exports = { obtener, exportar };
