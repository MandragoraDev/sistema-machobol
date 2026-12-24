// Reportes del Administrador (R-16, historia de usuario 14): cobros, pedidos y consumo de madera en un rango de fechas
// (hora de Bolivia). Cada reporte es una tabla genérica (columnas + filas + resumen + notas): la misma estructura se ve
// en el panel y se exporta a CSV y a PDF, así los totales coinciden en los tres.
const { aEntero, aTexto } = require('../cotizador/cotizador.calculo');
const { formatearDecimal, formatearTelefono, nombreMadera } = require('../../utils/formato');
const reportesRepository = require('./reportes.repository');

const NOMBRE_METODO = { QR: 'QR', EFECTIVO: 'Efectivo', TRANSFERENCIA: 'Transferencia', CHEQUE: 'Cheque' };
// Orden del embudo, para los totales por estado.
const ORDEN_ESTADOS = ['COTIZACION_SOLICITADA', 'COTIZADO', 'REUNION_SOLICITADA', 'REUNION_AGENDADA', 'REVISION_STOCK', 'EN_PRODUCCION', 'EN_RUTA', 'ENTREGADO', 'CANCELADO'];

const TIPOS = ['cobros', 'pedidos', 'madera'];

/** "2026-12-05" → "05/12/2026". */
const dia = (iso) => iso.split('-').reverse().join('/');

const clienteDe = (fila) => fila.cliente || formatearTelefono(fila.wa_id);

const suma = (valores, decimales) => aTexto(valores.reduce((total, valor) => total + aEntero(valor, decimales), 0n), decimales);

/** Portón: "Portón corredizo de 4,00 × 2,20 m en Cedro 1″". Parque: su nombre ("Parque Mini Kinder"). */
function describirProducto(fila) {
  if (!fila.tipo_porton) return fila.producto;
  const madera = fila.madera_especie
    ? ` en ${nombreMadera({ especie: fila.madera_especie, espesor_pulg: fila.madera_espesor_pulg, material: fila.madera_material })}`
    : '';
  return `Portón ${fila.tipo_porton.toLowerCase()} de ${formatearDecimal(fila.ancho_m)} × ${formatearDecimal(fila.alto_m)} m${madera}`;
}

async function cobros(desde, hasta) {
  const pagos = await reportesRepository.cobros(desde, hasta);
  const vigentes = pagos.filter((p) => !p.anulado_en);
  const anulados = pagos.filter((p) => p.anulado_en);
  const metodos = Object.keys(NOMBRE_METODO).filter((m) => vigentes.some((p) => p.metodo === m));

  return {
    titulo: 'Reporte de cobros',
    columnas: [
      { clave: 'fecha', titulo: 'Fecha', tipo: 'fecha', peso: 1.3 },
      { clave: 'pedido', titulo: 'Pedido', tipo: 'texto', peso: 1.25 },
      { clave: 'cliente', titulo: 'Cliente', tipo: 'texto', peso: 1.6 },
      { clave: 'metodo', titulo: 'Método', tipo: 'texto', peso: 1.1 },
      { clave: 'monto', titulo: 'Monto (Bs)', tipo: 'bs', peso: 1.1 },
      { clave: 'referencia', titulo: 'Referencia', tipo: 'texto', peso: 1.2 },
      { clave: 'registrado_por', titulo: 'Registró', tipo: 'texto', peso: 1.3 },
      { clave: 'anulacion', titulo: 'Anulación', tipo: 'texto', peso: 2.2 },
    ],
    filas: pagos.map((p) => ({
      fecha: p.creado_en,
      pedido: p.pedido,
      cliente: clienteDe(p),
      metodo: NOMBRE_METODO[p.metodo] ?? p.metodo,
      monto: p.monto,
      referencia: p.referencia ?? '',
      registrado_por: p.registrado_por ?? 'Pasarela QR',
      anulacion: p.anulado_en ? `Anulado: ${p.motivo_anulacion}` : '',
      _tenue: Boolean(p.anulado_en),
    })),
    resumen: {
      titulo: 'Totales por método (sin los anulados)',
      columnas: [
        { clave: 'concepto', titulo: 'Método', tipo: 'texto', peso: 2 },
        { clave: 'cantidad', titulo: 'Pagos', tipo: 'entero', peso: 1 },
        { clave: 'monto', titulo: 'Monto (Bs)', tipo: 'bs', peso: 1.5 },
      ],
      filas: [
        ...metodos.map((m) => {
          const delMetodo = vigentes.filter((p) => p.metodo === m);
          return { concepto: NOMBRE_METODO[m], cantidad: delMetodo.length, monto: suma(delMetodo.map((p) => p.monto), 2) };
        }),
        { concepto: 'Total cobrado', cantidad: vigentes.length, monto: suma(vigentes.map((p) => p.monto), 2), _total: true },
        { concepto: 'Anulados (no suman)', cantidad: anulados.length, monto: suma(anulados.map((p) => p.monto), 2), _tenue: true },
      ],
    },
    notas: [
      `Pagos registrados entre el ${dia(desde)} y el ${dia(hasta)}, ambos inclusive, en hora de Bolivia, según la fecha en que se registraron.`,
      'Los pagos anulados aparecen marcados y no suman en los totales (se toma su estado al generar el reporte).',
    ],
  };
}

async function pedidos(desde, hasta) {
  const filas = (await reportesRepository.pedidos(desde, hasta)).map((p) => ({
    codigo: p.codigo,
    fecha: p.creado_en,
    cliente: clienteDe(p),
    producto: describirProducto(p),
    estado: p.estado_nombre,
    precio_referencial: p.total_exacto,
    precio_acordado: p.total_final,
    pagado: p.pagado,
    // Un pedido anulado ya no se cobra: su saldo es 0.
    saldo: p.estado === 'CANCELADO' ? '0.00' : aTexto(aEntero(p.total_final, 2) - aEntero(p.pagado, 2), 2),
    _estado: p.estado,
    _tenue: p.estado === 'CANCELADO',
  }));
  const totalDe = (grupo) => ({
    cantidad: grupo.length,
    precio_referencial: suma(grupo.map((p) => p.precio_referencial), 2),
    precio_acordado: suma(grupo.map((p) => p.precio_acordado), 2),
    pagado: suma(grupo.map((p) => p.pagado), 2),
    saldo: suma(grupo.map((p) => p.saldo), 2),
  });
  const porEstado = ORDEN_ESTADOS
    .map((estado) => filas.filter((p) => p._estado === estado))
    .filter((grupo) => grupo.length > 0)
    .map((grupo) => ({ concepto: grupo[0].estado, ...totalDe(grupo), _tenue: grupo[0]._estado === 'CANCELADO' }));

  return {
    titulo: 'Reporte de pedidos',
    columnas: [
      { clave: 'codigo', titulo: 'Pedido', tipo: 'texto', peso: 1.25 },
      { clave: 'fecha', titulo: 'Fecha', tipo: 'fecha', peso: 1.3 },
      { clave: 'cliente', titulo: 'Cliente', tipo: 'texto', peso: 1.5 },
      { clave: 'producto', titulo: 'Producto', tipo: 'texto', peso: 2.6 },
      { clave: 'estado', titulo: 'Estado', tipo: 'texto', peso: 1.4 },
      { clave: 'precio_referencial', titulo: 'Referencial (Bs)', tipo: 'bs', peso: 1.15 },
      { clave: 'precio_acordado', titulo: 'Acordado (Bs)', tipo: 'bs', peso: 1.15 },
      { clave: 'pagado', titulo: 'Pagado (Bs)', tipo: 'bs', peso: 1.1 },
      { clave: 'saldo', titulo: 'Saldo (Bs)', tipo: 'bs', peso: 1.1 },
    ],
    filas,
    resumen: {
      titulo: 'Totales por estado',
      columnas: [
        { clave: 'concepto', titulo: 'Estado', tipo: 'texto', peso: 2 },
        { clave: 'cantidad', titulo: 'Pedidos', tipo: 'entero', peso: 1 },
        { clave: 'precio_referencial', titulo: 'Referencial (Bs)', tipo: 'bs', peso: 1.4 },
        { clave: 'precio_acordado', titulo: 'Acordado (Bs)', tipo: 'bs', peso: 1.4 },
        { clave: 'pagado', titulo: 'Pagado (Bs)', tipo: 'bs', peso: 1.4 },
        { clave: 'saldo', titulo: 'Saldo (Bs)', tipo: 'bs', peso: 1.4 },
      ],
      filas: [
        ...porEstado,
        { concepto: 'Total (sin anulados)', ...totalDe(filas.filter((p) => p._estado !== 'CANCELADO')), _total: true },
      ],
    },
    notas: [
      `Pedidos creados entre el ${dia(desde)} y el ${dia(hasta)}, ambos inclusive, en hora de Bolivia.`,
      'Estado, precio acordado, pagado (pagos vigentes) y saldo son los actuales, al generar el reporte.',
      'El total general no incluye los pedidos anulados; aparecen aparte, en su propia fila, con saldo 0 (ya no se cobran).',
    ],
  };
}

async function madera(desde, hasta) {
  const filas = (await reportesRepository.madera(desde, hasta)).map((m) => ({
    madera: nombreMadera(m),
    salidas_m2: m.salidas_m2,
    pedidos: m.pedidos,
    ajustes_m2: m.ajustes_m2,
    total_m2: aTexto(aEntero(m.salidas_m2, 4) + aEntero(m.ajustes_m2, 4), 4),
  }));
  const columnas = [
    { clave: 'madera', titulo: 'Madera', tipo: 'texto', peso: 2 },
    { clave: 'salidas_m2', titulo: 'Descontado por pedidos (m²)', tipo: 'm2', peso: 1.6 },
    { clave: 'pedidos', titulo: 'Pedidos', tipo: 'entero', peso: 0.9 },
    { clave: 'ajustes_m2', titulo: 'Restado por ajustes (m²)', tipo: 'm2', peso: 1.6 },
    { clave: 'total_m2', titulo: 'Total que salió (m²)', tipo: 'm2', peso: 1.5 },
  ];
  return {
    titulo: 'Reporte de consumo de madera',
    columnas,
    filas,
    resumen: {
      titulo: 'Total del período',
      columnas,
      filas: [{
        madera: 'Total',
        salidas_m2: suma(filas.map((f) => f.salidas_m2), 4),
        pedidos: filas.reduce((total, f) => total + f.pedidos, 0),
        ajustes_m2: suma(filas.map((f) => f.ajustes_m2), 4),
        total_m2: suma(filas.map((f) => f.total_m2), 4),
        _total: true,
      }],
    },
    notas: [
      `Salidas de inventario registradas entre el ${dia(desde)} y el ${dia(hasta)}, ambos inclusive, en hora de Bolivia.`,
      'Descontado por pedidos: la madera que descuenta cada pedido al iniciar su producción (movimientos de tipo SALIDA).',
      'Restado por ajustes: los ajustes manuales que restaron stock (por ejemplo, la madera de un parque, que no se descuenta sola).',
    ],
  };
}

const GENERADORES = { cobros, pedidos, madera };

/** El reporte pedido para el rango [desde, hasta] (fechas AAAA-MM-DD, hora de Bolivia). */
async function generar(tipo, { desde, hasta }) {
  const reporte = await GENERADORES[tipo](desde, hasta);
  return { reporte: tipo, desde, hasta, generado_en: new Date(), ...reporte };
}

module.exports = { TIPOS, generar, describirProducto };
