// Reporte en CSV para Excel en español: UTF-8 con BOM (para que Excel lea bien las tildes), separador ";" y coma
// decimal sin separador de miles (Excel lo toma como número). Primero la tabla (encabezado en la fila 1, lista para
// ordenar y filtrar); debajo, separados por una fila vacía, los totales y las notas.
const { formatearFechaHora } = require('../../utils/formato');

const BOM = '﻿';

function celda(valor) {
  const texto = valor === null || valor === undefined ? '' : String(valor);
  return /[";\r\n]/.test(texto) ? `"${texto.replaceAll('"', '""')}"` : texto;
}

/** Un valor del reporte como lo escribe el CSV: "8000.50" → "8000,50"; una fecha → "05/12/2026 14:30". */
function valorCsv(valor, tipo) {
  if (valor === null || valor === undefined || valor === '') return '';
  if (tipo === 'bs' || tipo === 'm2') return String(valor).replace('.', ',');
  if (tipo === 'fecha') return formatearFechaHora(new Date(valor));
  return String(valor);
}

const tabla = ({ columnas, filas }) => [
  columnas.map((c) => c.titulo),
  ...filas.map((fila) => columnas.map((c) => valorCsv(fila[c.clave], c.tipo))),
];

/** Filas (arreglos de celdas) → texto CSV para Excel en español, con BOM y fin de línea de Windows. */
function aCsv(lineas) {
  return BOM + lineas.map((linea) => linea.map(celda).join(';')).join('\r\n') + '\r\n';
}

function generarCsv(reporte) {
  return aCsv([
    ...tabla(reporte),
    [],
    [reporte.resumen.titulo],
    ...tabla(reporte.resumen),
    [],
    ...reporte.notas.map((nota) => [nota]),
  ]);
}

module.exports = { generarCsv, valorCsv, aCsv };
