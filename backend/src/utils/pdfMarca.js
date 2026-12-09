// Estilo de los PDF del sistema (proforma y reportes): la paleta institucional y el logo del panel.
// Las fuentes estándar de PDF solo cubren Latin-1: los textos pasan por `latin1` antes de escribirse.

const COLOR = { primario: '#4E342E', acento: '#2E7D32', crema: '#F5EEDC', texto: '#292524', tenue: '#78716C', linea: '#D6D3D1' };

// El mismo logo del panel (frontend/public/favicon.svg), en una caja de 32 × 32.
const LOGO = 'M8 23V9h3l5 7 5-7h3v14h-3v-9l-5 7-5-7v9z';

/** Logo, nombre y rubro del negocio, con la esquina superior izquierda en (x, y). */
function dibujarMarca(doc, x, y) {
  doc.roundedRect(x, y, 44, 44, 8).fill(COLOR.primario);
  doc.save().translate(x, y).scale(44 / 32).path(LOGO).fill(COLOR.crema).restore();
  doc.fillColor(COLOR.primario).font('Helvetica-Bold').fontSize(20).text('MACHOBOL', x + 56, y + 4, { lineBreak: false });
  doc.fillColor(COLOR.tenue).font('Helvetica').fontSize(9).text('Portones y parques infantiles de madera', x + 56, y + 28, { lineBreak: false });
}

// Caracteres frecuentes fuera de Latin-1 y su reemplazo legible.
const REEMPLAZOS = { '″': '"', '′': "'", '—': '-', '–': '-', '…': '...', '→': '->', '“': '"', '”': '"', '‘': "'", '’': "'" };

/** Texto apto para las fuentes estándar de PDF: reemplaza lo conocido y quita el resto de lo que no es Latin-1. */
function latin1(texto) {
  return String(texto ?? '')
    .replace(/[″′—–…→“”‘’]/g, (c) => REEMPLAZOS[c])
    .replace(/[^\u0000-ÿ]/g, '');
}

module.exports = { COLOR, LOGO, dibujarMarca, latin1 };
