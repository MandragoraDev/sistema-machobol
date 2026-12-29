const db = require('../../config/db');
const env = require('../../config/env');
const AppError = require('../../utils/AppError');
const catalogoRepository = require('../catalogo/catalogo.repository');
const clientesRepository = require('../clientes/clientes.repository');
const configuracionService = require('../configuracion/configuracion.service');
const cotizadorRepository = require('../cotizador/cotizador.repository');
const cotizadorService = require('../cotizador/cotizador.service');
const { enlaceMaps, nombreMadera } = require('../../utils/formato');
const { aEntero, validarMedida } = require('../cotizador/cotizador.calculo');
const pedidosRepository = require('./pedidos.repository');
const { generarProforma } = require('./pedidos.proforma');

const DIA_MS = 86_400_000;

/** Hasta cuándo se respeta el precio cotizado (desde que se emitió la cotización). */
function validoHasta(emitidaEn) {
  return new Date(emitidaEn.getTime() + env.cotizacionValidezDias * DIA_MS);
}

// Portón pedido por WhatsApp que espera el precio de Ventas: el cliente todavía no tiene cotización.
const POR_COTIZAR = 'COTIZACION_SOLICITADA';

function presentar(p) {
  return {
    codigo: p.codigo,
    estado: p.estado,
    estado_nombre: p.estado_nombre,
    fase: p.fase_orden ? { orden: p.fase_orden, nombre: p.fase_nombre } : null,
    cliente: { id: p.cliente_id, wa_id: p.wa_id, nombre: p.cliente_nombre, ci_nit: p.ci_nit },
    producto: { nombre: p.producto, tipo_porton: p.tipo_porton, codigo: p.producto_codigo, linea: p.producto_linea },
    ancho_m: p.ancho_m,
    alto_m: p.alto_m,
    area_m2: p.area_m2,
    precio_m2: p.precio_m2_aplicado,
    subtotal_base: p.subtotal_base,
    adicionales: p.adicionales,
    total_adicionales: p.total_adicionales,
    // total_exacto es el precio referencial calculado (en un portón que cotiza Ventas, el precio sugerido interno con el
    // material que eligió ella, que el cliente no ve; 0 mientras espera la propuesta); total_final, el precio acordado:
    // nace igual al referencial o al que envió Ventas.
    total_exacto: p.total_exacto,
    total_final: p.total_final,
    precio_acordado: p.total_final !== (p.precio_cotizado ?? p.total_exacto),
    // Las fotos, como rutas del propio panel ("/portones/…"), para que Ventas vea el diseño que eligió el cliente.
    diseno: p.diseno_codigo
      ? {
        codigo: p.diseno_codigo,
        nombre: p.diseno_nombre,
        material: p.diseno_material,
        fotos: (p.diseno_fotos ?? []).map((ruta) => `/${ruta.replace(/^\/+/, '')}`),
      }
      : null,
    instalacion: {
      direccion: p.direccion_instalacion,
      ubicacion: p.ubicacion_lat === null
        ? null
        : { lat: p.ubicacion_lat, lng: p.ubicacion_lng, maps_url: enlaceMaps(p.ubicacion_lat, p.ubicacion_lng) },
    },
    cotizacion: p.precio_cotizado
      ? { precio: p.precio_cotizado, nota: p.nota_cotizacion, por: p.cotizado_por_nombre, en: p.cotizado_en }
      : null,
    madera: p.madera_id
      ? {
        id: p.madera_id,
        nombre: nombreMadera({ especie: p.madera_especie, espesor_pulg: p.madera_espesor_pulg, material: p.madera_material }),
        especie: p.madera_especie,
        espesor_pulg: p.madera_espesor_pulg,
        material: p.madera_material,
        requerida_m2: p.madera_requerida_m2,
      }
      : null,
    canal: p.canal,
    observaciones: p.observaciones,
    fuera_ciudad: p.fuera_ciudad,
    reunion: { preferencia: p.preferencia_reunion, fecha: p.fecha_reunion },
    fecha_instalacion: p.fecha_instalacion,
    creado_en: p.creado_en,
    valido_hasta: p.estado === POR_COTIZAR ? null : validoHasta(p.cotizado_en ?? p.creado_en),
  };
}

async function obtener(codigo) {
  const pedido = await pedidosRepository.obtenerPorCodigo(codigo);
  if (!pedido) {
    throw new AppError(404, `El pedido ${codigo} no existe.`);
  }
  return presentar(pedido);
}

/** Pedido visto por el asistente: si no es del cliente que conversa, responde como si no existiera. */
async function obtenerDelCliente(codigo, waId) {
  const pedido = await pedidosRepository.obtenerPorCodigo(codigo);
  if (!pedido || pedido.wa_id !== waId) {
    throw new AppError(404, `El pedido ${codigo} no existe.`);
  }
  return presentar(pedido);
}

/**
 * Cotiza con los precios vigentes y guarda el pedido en estado COTIZADO, con el precio por m² de la madera elegida
 * y el de cada accesorio congelados, y la madera que se descontará cuando empiece la producción.
 */
async function crearPedido(solicitud, { clienteId, canal, usuarioId = null, observaciones = null }) {
  const cliente = await buscarCliente(clienteId);
  const cotizacion = await cotizadorService.cotizar(solicitud);
  return guardarCotizacion(pedidoDePorton(cliente, cotizacion, observaciones), cotizacion.adicionales, { canal, usuarioId });
}

/** Columnas del pedido de un portón a partir del cálculo del cotizador. */
function pedidoDePorton(cliente, cotizacion, observaciones) {
  return {
    cliente_id: cliente.id,
    producto_id: cotizacion.producto.id,
    ancho_m: cotizacion.ancho_m,
    alto_m: cotizacion.alto_m,
    precio_m2_aplicado: cotizacion.precio_m2,
    subtotal_base: cotizacion.subtotal_base,
    total_adicionales: cotizacion.total_adicionales,
    total_exacto: cotizacion.total_exacto,
    total_final: cotizacion.total_final,
    madera_id: cotizacion.madera.id,
    madera_requerida_m2: cotizacion.madera_requerida_m2,
    observaciones,
    fuera_ciudad: cotizacion.fuera_ciudad,
  };
}

/**
 * Solicitud de cotización de un portón por WhatsApp (2026-12-23): el pedido queda en COTIZACION_SOLICITADA con el tipo,
 * el diseño, las medidas referenciales y el lugar de la instalación. Sin madera ni precio: la propuesta (material,
 * accesorios y precio) la arma Ventas, y recién ahí se fija la madera que se descontará al iniciar la producción.
 */
/**
 * Los accesorios que el cliente eligió en el asistente (el motor de su tipo de portón, la puerta de ingreso…), activos y
 * compatibles. Van sin precio: Ventas los ve marcados en su propuesta y pone su costo en el precio que cotiza.
 */
async function accesoriosElegidos(codigos, tipoPorton) {
  const unicos = [...new Set(codigos)];
  if (unicos.length === 0) return [];
  const filas = await cotizadorRepository.accesoriosActivosPorCodigo(unicos);
  const compatibles = filas.filter((a) => a.tipo_adicional === 'ACCESORIO'
    && (a.tipo_porton_compatible === null || a.tipo_porton_compatible === tipoPorton));
  const faltan = unicos.filter((codigo) => !compatibles.some((a) => a.codigo === codigo));
  if (faltan.length > 0) {
    throw new AppError(400, `Accesorios no disponibles para un portón ${tipoPorton.toLowerCase()}: ${faltan.join(', ')}.`);
  }
  return compatibles.map((a) => ({ id: a.id, precio: null }));
}

async function crearSolicitudPorton(solicitud, { clienteId, canal }) {
  const cliente = await buscarCliente(clienteId);
  const {
    tipo_porton, ancho_m, alto_m, diseno: codigoDiseno, accesorios = [], direccion = null, ubicacion = null, observaciones = null,
  } = solicitud;
  const diseno = codigoDiseno ? await catalogoRepository.disenoActivo(codigoDiseno, tipo_porton) : null;
  if (codigoDiseno && !diseno) {
    throw new AppError(400, `El diseño ${codigoDiseno} no está en el catálogo de portones ${tipo_porton.toLowerCase()}s.`);
  }
  validarMedida('ancho', aEntero(ancho_m, 2));
  validarMedida('alto', aEntero(alto_m, 2));
  const adicionales = await accesoriosElegidos(accesorios, tipo_porton);
  const producto = await cotizadorService.productoActivo(tipo_porton);
  return guardarCotizacion(
    {
      cliente_id: cliente.id,
      producto_id: producto.id,
      ancho_m,
      alto_m,
      precio_m2_aplicado: null,
      subtotal_base: 0,
      total_adicionales: 0,
      total_exacto: 0,
      total_final: 0,
      madera_id: null,
      madera_requerida_m2: 0,
      observaciones,
      fuera_ciudad: false,
      estado: POR_COTIZAR,
      diseno_id: diseno?.id ?? null,
      direccion_instalacion: direccion,
      ubicacion_lat: ubicacion?.lat ?? null,
      ubicacion_lng: ubicacion?.lng ?? null,
    },
    adicionales,
    { canal, usuarioId: null, motivo: 'Cotización de portón solicitada por WhatsApp: espera la propuesta de Ventas' },
  );
}

/**
 * Cotiza un parque del catálogo por su código y guarda el pedido COTIZADO con el precio fijo vigente congelado.
 * Un parque no tiene medidas ni descuenta madera al iniciar la producción: la madera la registra el taller.
 */
async function crearPedidoParque(codigoParque, { clienteId, canal, usuarioId = null, observaciones = null }) {
  const cliente = await buscarCliente(clienteId);
  const parque = await cotizadorRepository.parquePorCodigo(codigoParque);
  if (!parque) {
    throw new AppError(404, 'Ese parque no está en el catálogo.');
  }
  return guardarCotizacion(
    {
      cliente_id: cliente.id,
      producto_id: parque.id,
      ancho_m: null,
      alto_m: null,
      precio_m2_aplicado: null,
      subtotal_base: parque.precio_fijo,
      total_adicionales: 0,
      total_exacto: parque.precio_fijo,
      total_final: parque.precio_fijo,
      madera_id: null,
      madera_requerida_m2: 0,
      observaciones,
      fuera_ciudad: false,
    },
    [],
    { canal, usuarioId },
  );
}

async function buscarCliente(clienteId) {
  const cliente = await clientesRepository.buscarPorId(clienteId);
  if (!cliente) {
    throw new AppError(404, 'El cliente no existe.');
  }
  return cliente;
}

/** Guarda el pedido nuevo (COTIZADO o COTIZACION_SOLICITADA, con código nuevo) y sus adicionales en una transacción. */
async function guardarCotizacion(pedido, adicionales, { canal, usuarioId, motivo = null }) {
  const codigo = await db.withTransaction(async (client) => {
    const nuevoCodigo = await pedidosRepository.siguienteCodigo(client);
    await pedidosRepository.anotarCambio(client, {
      usuarioId,
      motivo: motivo ?? (canal === 'WHATSAPP' ? 'Cotización pedida por WhatsApp' : 'Cotización creada en el panel'),
    });
    const id = await pedidosRepository.insertar(client, { ...pedido, codigo: nuevoCodigo, canal, creado_por: usuarioId });
    await pedidosRepository.insertarAdicionales(client, id, adicionales);
    return nuevoCodigo;
  });
  return obtener(codigo);
}

/** Proforma en PDF. Un portón que espera el precio de Ventas todavía no tiene proforma. */
async function proformaPdf(pedido) {
  if (pedido.estado === POR_COTIZAR) {
    throw new AppError(409, `El pedido ${pedido.codigo} todavía no tiene precio: primero envía la cotización desde Ventas.`);
  }
  const negocio = await configuracionService.obtener();
  return { buffer: await generarProforma(pedido, negocio), nombre: `Proforma ${pedido.codigo}.pdf` };
}

module.exports = { POR_COTIZAR, obtener, obtenerDelCliente, crearPedido, crearPedidoParque, crearSolicitudPorton, proformaPdf, validoHasta };
