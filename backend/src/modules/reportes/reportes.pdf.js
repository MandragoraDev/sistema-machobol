// Reporte en PDF (PDFKit) con el mismo estilo que la proforma: carta horizontal, marca, totales, detalle y notas.
// La tabla de detalle sigue en las páginas que haga falta, repitiendo su encabezado; cada página lleva su número.
const PDFDocument = require('pdfkit');
const { formatearDecimal, formatearM2, formatearFechaHora } = require('../../utils/formato');
const { COLOR, dibujarMarca, latin1 } = require('../../utils/pdfMarca');

const X = 40;
const ANCHO = 712; // carta horizontal (792 pt) menos márgenes de 40
const ALTO_PAGINA = 612;
const LIMITE = ALTO_PAGINA - 64; // deja lugar al pie
const NUMERICOS = ['bs', 'm2', 'entero'];

const dia = (iso) => iso.split('-').reverse().join('/');

function texto(valor, tipo) {
  if (valor === null || valor === undefined || valor === '') return '';
  if (tipo === 'bs') return formatearDecimal(valor, 2);
  if (tipo === 'm2') return formatearM2(valor);
  if (tipo === 'fecha') return formatearFechaHora(new Date(valor));
  return latin1(valor);
}

function encabezado(doc, reporte) {
  dibujarMarca(doc, X, 36);
  doc.fillColor(COLOR.primario).font('Helvetica-Bold').fontSize(15).text(latin1(reporte.titulo.toUpperCase()), X, 36, { width: ANCHO, align: 'right' });
  doc.fillColor(COLOR.texto).font('Helvetica').fontSize(10)
    .text(`Del ${dia(reporte.desde)} al ${dia(reporte.hasta)} (hora de Bolivia)`, X, 56, { width: ANCHO, align: 'right' })
    .text(`Generado: ${formatearFechaHora(new Date(reporte.generado_en))}`, X, 70, { width: ANCHO, align: 'right' });
  doc.moveTo(X, 92).lineTo(X + ANCHO, 92).lineWidth(1).strokeColor(COLOR.primario).stroke();
  return 106;
}

/** Encabezado corto de las páginas siguientes. */
function continuacion(doc, reporte) {
  doc.fillColor(COLOR.primario).font('Helvetica-Bold').fontSize(10)
    .text(`MACHOBOL · ${latin1(reporte.titulo)} · del ${dia(reporte.desde)} al ${dia(reporte.hasta)}`, X, 36, { width: ANCHO });
  doc.moveTo(X, 52).lineTo(X + ANCHO, 52).lineWidth(0.5).strokeColor(COLOR.primario).stroke();
  return 62;
}

function anchos(columnas) {
  const total = columnas.reduce((suma, c) => suma + c.peso, 0);
  let x = X;
  return columnas.map((c) => {
    const ancho = (ANCHO * c.peso) / total;
    const columna = { ...c, x, ancho, alinear: NUMERICOS.includes(c.tipo) ? 'right' : 'left' };
    x += ancho;
    return columna;
  });
}

function alturaFila(doc, columnas, celdas, negrita) {
  doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
  return Math.max(...celdas.map((t, i) => doc.heightOfString(t || ' ', { width: columnas[i].ancho - 8 }))) + 8;
}

function dibujarFila(doc, y, columnas, celdas, { negrita = false, fondo = null, color = COLOR.texto } = {}) {
  const altura = alturaFila(doc, columnas, celdas, negrita);
  if (fondo) doc.rect(X, y, ANCHO, altura).fill(fondo);
  celdas.forEach((t, i) => {
    doc.fillColor(color).font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(8)
      .text(t, columnas[i].x + 4, y + 4, { width: columnas[i].ancho - 8, align: columnas[i].alinear });
  });
  return y + altura;
}

/** Una tabla con su título; pasa de página cuando hace falta y repite el encabezado de columnas. */
function tabla(doc, y, reporte, { titulo, columnas, filas }) {
  const cols = anchos(columnas);
  const titulos = cols.map((c) => latin1(c.titulo));
  if (y + 60 > LIMITE) {
    doc.addPage();
    y = continuacion(doc, reporte);
  }
  doc.fillColor(COLOR.primario).font('Helvetica-Bold').fontSize(11).text(latin1(titulo), X, y);
  y = dibujarFila(doc, y + 18, cols, titulos, { negrita: true, fondo: COLOR.crema, color: COLOR.primario });

  if (filas.length === 0) {
    return dibujarFila(doc, y, [{ x: X, ancho: ANCHO, alinear: 'left' }], ['Sin registros en el período.'], { color: COLOR.tenue }) + 16;
  }
  for (const fila of filas) {
    const celdas = cols.map((c) => texto(fila[c.clave], c.tipo));
    if (y + alturaFila(doc, cols, celdas, fila._total) > LIMITE) {
      doc.addPage();
      y = dibujarFila(doc, continuacion(doc, reporte), cols, titulos, { negrita: true, fondo: COLOR.crema, color: COLOR.primario });
    }
    if (fila._total) doc.moveTo(X, y).lineTo(X + ANCHO, y).lineWidth(1).strokeColor(COLOR.primario).stroke();
    y = dibujarFila(doc, y, cols, celdas, { negrita: fila._total, color: fila._tenue ? COLOR.tenue : COLOR.texto });
    doc.moveTo(X, y).lineTo(X + ANCHO, y).lineWidth(0.3).strokeColor(COLOR.linea).stroke();
  }
  return y + 16;
}

function notas(doc, y, reporte) {
  if (y + 50 > LIMITE) {
    doc.addPage();
    y = continuacion(doc, reporte);
  }
  doc.fillColor(COLOR.primario).font('Helvetica-Bold').fontSize(9).text('Cómo se calcula', X, y);
  doc.fillColor(COLOR.texto).font('Helvetica').fontSize(8)
    .list(reporte.notas.map(latin1), X, y + 14, { bulletRadius: 1.5, textIndent: 10, width: ANCHO });
}

function pies(doc, reporte) {
  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i += 1) {
    doc.switchToPage(i);
    // El pie va dentro del margen inferior: sin esto, PDFKit abriría una página nueva solo para él.
    doc.page.margins.bottom = 0;
    doc.fillColor(COLOR.tenue).font('Helvetica').fontSize(8)
      .text(`MACHOBOL · ${latin1(reporte.titulo)} · Página ${i - start + 1} de ${count}`, X, ALTO_PAGINA - 30, { width: ANCHO, align: 'center', lineBreak: false });
  }
}

/** Genera el PDF de un reporte (el objeto de reportesService.generar) y lo devuelve como Buffer. */
function generarPdf(reporte) {
  return new Promise((resolver, rechazar) => {
    const doc = new PDFDocument({
      size: 'LETTER',
      layout: 'landscape',
      margin: X,
      bufferPages: true,
      info: { Title: `${latin1(reporte.titulo)} ${dia(reporte.desde)} - ${dia(reporte.hasta)}`, Author: 'MACHOBOL' },
    });
    const partes = [];
    doc.on('data', (parte) => partes.push(parte));
    doc.on('end', () => resolver(Buffer.concat(partes)));
    doc.on('error', rechazar);

    let y = encabezado(doc, reporte);
    y = tabla(doc, y, reporte, reporte.resumen);
    const registros = `${reporte.filas.length} ${reporte.filas.length === 1 ? 'registro' : 'registros'}`;
    y = tabla(doc, y, reporte, { columnas: reporte.columnas, filas: reporte.filas, titulo: `Detalle (${registros})` });
    notas(doc, y, reporte);
    pies(doc, reporte);
    doc.end();
  });
}

module.exports = { generarPdf };
