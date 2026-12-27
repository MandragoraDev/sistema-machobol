// Proforma en PDF (PDFKit): el desglose exacto de la cotización de un parque (o de un portón cotizado en el panel), o el
// precio que envió Ventas para un portón pedido por WhatsApp.
// Las fuentes estándar de PDF solo cubren Latin-1: nada de símbolos fuera de ese rango (como ″).
const PDFDocument = require('pdfkit');
const { formatearDecimal, formatearM2, formatearFecha, formatearFechaHora, formatearTelefono, nombreMadera } = require('../../utils/formato');
const { COLOR, dibujarMarca, latin1 } = require('../../utils/pdfMarca');

const X = 50;
const ANCHO = 512; // carta (612 pt) menos márgenes de 50
// Columnas de la tabla: descripción, cantidad, precio unitario, importe.
const COL = [
  { x: X, ancho: 262 },
  { x: X + 262, ancho: 80 },
  { x: X + 342, ancho: 85 },
  { x: X + 427, ancho: 85 },
];

const bs = (texto) => formatearDecimal(texto, 2);

// Los parques del catálogo tienen precio fijo; los portones se cotizan por m² (en el panel) o los cotiza Ventas.
const esParque = (pedido) => !pedido.producto.tipo_porton;
// Portón pedido por WhatsApp con la propuesta de Ventas (desde el 2026-12-22; con material, accesorios y su detalle desde
// el 2026-12-23): un solo renglón al precio de Ventas, sin desglose por m².
const cotizadoPorVentas = (pedido) => Boolean(pedido.cotizacion);

const conY = (partes) => (partes.length > 1 ? `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}` : partes[0]);

function encabezado(doc, pedido) {
  dibujarMarca(doc, X, 50);

  doc.fillColor(COLOR.primario).font('Helvetica-Bold').fontSize(16).text('PROFORMA', X, 50, { width: ANCHO, align: 'right' });
  doc.fillColor(COLOR.texto).font('Helvetica').fontSize(10);
  doc.text(`N.º ${pedido.codigo}`, X, 70, { width: ANCHO, align: 'right' });
  doc.text(`Emitida: ${formatearFecha(pedido.cotizacion?.en ?? pedido.creado_en)}`, X, 84, { width: ANCHO, align: 'right' });
  doc.font('Helvetica-Bold').text(`Válida hasta: ${formatearFecha(pedido.valido_hasta)}`, X, 98, { width: ANCHO, align: 'right' });
  doc.moveTo(X, 120).lineTo(X + ANCHO, 120).lineWidth(1).strokeColor(COLOR.primario).stroke();
}

function datosCliente(doc, cliente) {
  const filas = [
    ['Cliente', cliente.nombre || 'Cliente de WhatsApp'],
    ['WhatsApp', formatearTelefono(cliente.wa_id)],
    ...(cliente.ci_nit ? [['CI / NIT', cliente.ci_nit]] : []),
  ];
  let y = 134;
  for (const [etiqueta, valor] of filas) {
    doc.fillColor(COLOR.tenue).font('Helvetica').fontSize(9).text(etiqueta.toUpperCase(), X, y);
    doc.fillColor(COLOR.texto).font('Helvetica').fontSize(10).text(valor, X + 70, y - 1);
    y += 16;
  }
  return y + 8;
}

function fila(doc, y, celdas, { negrita = false, fondo = null, color = COLOR.texto } = {}) {
  const altura = Math.max(...celdas.map((texto, i) => doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(9)
    .heightOfString(texto, { width: COL[i].ancho - 12 }))) + 10;
  if (fondo) doc.rect(X, y, ANCHO, altura).fill(fondo);
  celdas.forEach((texto, i) => {
    doc.fillColor(color).font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(9)
      .text(texto, COL[i].x + 6, y + 5, { width: COL[i].ancho - 12, align: i === 0 ? 'left' : 'right' });
  });
  return y + altura;
}

const esAluminio = (pedido) => pedido.madera?.material === 'ALUMINIO';
// " de aluminio" o " de madera", salvo que el nombre del diseño ya lo diga («Vertical de aluminio»).
function material(pedido) {
  const texto = esAluminio(pedido) ? 'de aluminio' : 'de madera';
  return pedido.diseno?.nombre.toLowerCase().includes(texto) ? '' : ` ${texto}`;
}
// La madera elegida, en su propia línea; el aluminio ya está dicho en "de aluminio".
const lineaMadera = (pedido) => (pedido.madera && !esAluminio(pedido)
  ? `\nMadera: ${nombreMadera(pedido.madera, { pulgadas: ' pulg.' })}`
  : '');

function detalle(doc, pedido, y) {
  y = fila(doc, y, ['Descripción', 'Cantidad', 'Precio unit. (Bs)', 'Importe (Bs)'], { negrita: true, fondo: COLOR.crema, color: COLOR.primario });
  if (cotizadoPorVentas(pedido)) {
    // Un solo renglón: el portón con sus accesorios, al precio que cotizó Ventas.
    const diseno = pedido.diseno ? ` «${latin1(pedido.diseno.nombre)}»` : '';
    const accesorios = pedido.adicionales.filter((a) => a.tipo_adicional === 'ACCESORIO').map((a) => a.nombre.toLowerCase());
    const con = accesorios.length ? `\nCon ${conY(accesorios)}` : '';
    y = fila(doc, y, [
      `${pedido.producto.nombre}${diseno}${material(pedido)}, a medida: ${bs(pedido.ancho_m)} m de ancho × ${bs(pedido.alto_m)} m `
        + `de alto (medidas referenciales)${lineaMadera(pedido)}${con}`,
      '1',
      bs(pedido.cotizacion.precio),
      bs(pedido.cotizacion.precio),
    ]);
    doc.moveTo(X, y).lineTo(X + ANCHO, y).lineWidth(1).strokeColor(COLOR.primario).stroke();
    return y + 12;
  }
  if (esParque(pedido)) {
    // Parque del catálogo: precio fijo por unidad, sin medidas.
    const linea = pedido.producto.linea ? ` (${pedido.producto.linea})` : '';
    y = fila(doc, y, [`${pedido.producto.nombre} de madera${linea}`, '1', bs(pedido.subtotal_base), bs(pedido.subtotal_base)]);
  } else {
    y = fila(doc, y, [
      `${pedido.producto.nombre}${material(pedido)}, a medida: ${bs(pedido.ancho_m)} m de ancho × ${bs(pedido.alto_m)} m de alto`
        + lineaMadera(pedido),
      `${formatearM2(pedido.area_m2)} m²`,
      `${bs(pedido.precio_m2)} / m²`,
      bs(pedido.subtotal_base),
    ]);
  }
  for (const adicional of pedido.adicionales) {
    doc.moveTo(X, y).lineTo(X + ANCHO, y).lineWidth(0.5).strokeColor(COLOR.linea).stroke();
    // Sin precio fijo (desde el 2026-12-27): no suma al total y su precio se acuerda con el asesor.
    const precio = adicional.precio == null ? 'A acordar' : bs(adicional.precio);
    y = fila(doc, y, [adicional.nombre, '1', precio, precio]);
  }
  doc.moveTo(X, y).lineTo(X + ANCHO, y).lineWidth(1).strokeColor(COLOR.primario).stroke();
  return y + 12;
}

/**
 * El total de la cotización es un precio referencial (suma exacta del portón y sus accesorios, o el precio del parque). Si el Admin ya registró
 * el precio acordado con el cliente, se muestra ese.
 */
function totales(doc, pedido, y) {
  const lineas = cotizadoPorVentas(pedido)
    ? [...(pedido.precio_acordado ? [['Precio cotizado', bs(pedido.cotizacion.precio)]] : [])]
    : [
      [esParque(pedido) ? 'Subtotal del parque' : 'Subtotal del portón', bs(pedido.subtotal_base)],
      ...(Number(pedido.total_adicionales) > 0 ? [['Accesorios', bs(pedido.total_adicionales)]] : []),
      ...(pedido.precio_acordado ? [['Total referencial de la cotización', bs(pedido.total_exacto)]] : []),
    ];
  for (const [etiqueta, valor] of lineas) {
    doc.fillColor(COLOR.texto).font('Helvetica').fontSize(10).text(etiqueta, X + 162, y, { width: 250, align: 'right' });
    doc.text(valor, X + 427, y, { width: 79, align: 'right' });
    y += 16;
  }
  y += 4;
  doc.rect(X + 262, y, 250, 26).fill(COLOR.primario);
  doc.fillColor(COLOR.crema).font('Helvetica-Bold').fontSize(12)
    .text(pedido.precio_acordado ? 'PRECIO ACORDADO (Bs)' : cotizadoPorVentas(pedido) ? 'TOTAL COTIZADO (Bs)' : 'TOTAL REFERENCIAL (Bs)', X + 270, y + 8);
  doc.text(bs(pedido.total_final), X + 427, y + 8, { width: 79, align: 'right' });
  return y + 44;
}

/** El detalle que escribió Ventas para este cliente (qué incluye, plazos, otras opciones), con sus saltos de línea. */
function propuesta(doc, pedido, y) {
  if (!cotizadoPorVentas(pedido) || !pedido.cotizacion.nota) return y;
  doc.fillColor(COLOR.primario).font('Helvetica-Bold').fontSize(10).text('Detalle de la propuesta', X, y);
  doc.fillColor(COLOR.texto).font('Helvetica').fontSize(9).text(latin1(pedido.cotizacion.nota), X, y + 16, { width: ANCHO });
  return doc.y + 14;
}

/** Dónde se instala un portón que cotizó Ventas: la dirección que escribió el cliente o la ubicación que envió. */
function lugarDeInstalacion({ direccion, ubicacion }) {
  if (direccion) return `Lugar de instalación: ${latin1(direccion).replace(/[.\s]+$/, '')}.`;
  if (ubicacion) return 'Lugar de instalación: según la ubicación que envió por WhatsApp.';
  return 'Lugar de instalación: se acuerda con el asesor.';
}

function condiciones(doc, pedido, negocio, y) {
  const anticipo = `${String(Number(negocio.anticipo_pct)).replace('.', ',')} %`;
  const porVentas = cotizadoPorVentas(pedido);
  const lineas = [
    porVentas
      ? `Precios en bolivianos (Bs). Cotización válida hasta el ${formatearFecha(pedido.valido_hasta)}. Las medidas son referenciales: se confirman con el asesor y, si cambian, el precio se ajusta.`
      : `Precios en bolivianos (Bs). Es un precio referencial, válido hasta el ${formatearFecha(pedido.valido_hasta)}: el precio final se acuerda con el asesor.`,
    `Para iniciar la fabricación se requiere un anticipo del ${anticipo}; el saldo se paga al momento de la instalación.`,
    `Formas de pago: ${negocio.formas_pago}.`,
    // El tiempo de Configuración es el de un portón; el de cada parque depende del modelo.
    esParque(pedido)
      ? 'Tiempo de fabricación: se confirma con el asesor según el modelo, en 11 etapas, desde el aserradero hasta la instalación.'
      : `Tiempo de fabricación: ${negocio.tiempo_fabricacion.charAt(0).toLowerCase()}${negocio.tiempo_fabricacion.slice(1)}, en 11 etapas, desde el aserradero hasta la instalación.`,
    // Al cotizar un parque el bot no pregunta dónde se instala: lo define la reunión.
    lugar(pedido),
  ];
  doc.fillColor(COLOR.primario).font('Helvetica-Bold').fontSize(10).text('Condiciones', X, y);
  doc.fillColor(COLOR.texto).font('Helvetica').fontSize(9).list(lineas, X, y + 16, { bulletRadius: 1.5, textIndent: 10, width: ANCHO });
}

function lugar(pedido) {
  if (esParque(pedido)) {
    return 'Lugar de instalación: se acuerda con el asesor (fuera de la ciudad, a 45 minutos o más, el traslado tiene un costo adicional).';
  }
  if (cotizadoPorVentas(pedido)) return lugarDeInstalacion(pedido.instalacion);
  return pedido.fuera_ciudad
    ? 'Instalación fuera de la ciudad (a 45 minutos o más): el costo del traslado se acuerda con el asesor.'
    : 'Instalación dentro de la ciudad.';
}

function pie(doc) {
  // El pie va dentro del margen inferior: sin esto, PDFKit abriría una página nueva solo para él.
  doc.page.margins.bottom = 0;
  doc.fillColor(COLOR.tenue).font('Helvetica').fontSize(8)
    .text(`Documento generado por el sistema de MACHOBOL el ${formatearFechaHora(new Date())}.`, X, 750, { width: ANCHO, align: 'center', lineBreak: false });
}

/** Genera la proforma de un pedido (el objeto que devuelve pedidosService) y la devuelve como Buffer. */
function generarProforma(pedido, negocio) {
  return new Promise((resolver, rechazar) => {
    const doc = new PDFDocument({
      size: 'LETTER',
      margin: X,
      info: { Title: `Proforma ${pedido.codigo}`, Author: 'MACHOBOL', Subject: esParque(pedido) ? 'Cotización de parque infantil de madera' : 'Cotización de portón de madera' },
    });
    const partes = [];
    doc.on('data', (parte) => partes.push(parte));
    doc.on('end', () => resolver(Buffer.concat(partes)));
    doc.on('error', rechazar);

    encabezado(doc, pedido);
    let y = datosCliente(doc, pedido.cliente);
    y = detalle(doc, pedido, y);
    y = totales(doc, pedido, y);
    y = propuesta(doc, pedido, y);
    condiciones(doc, pedido, negocio, y);
    pie(doc);
    doc.end();
  });
}

module.exports = { generarProforma };
