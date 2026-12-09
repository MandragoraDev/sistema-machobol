const db = require('../../config/db');
const env = require('../../config/env');
const AppError = require('../../utils/AppError');
const clientesRepository = require('../clientes/clientes.repository');
const configuracionService = require('../configuracion/configuracion.service');
const cotizadorRepository = require('../cotizador/cotizador.repository');
const cotizadorService = require('../cotizador/cotizador.service');
const { nombreMadera } = require('../../utils/formato');
const pedidosRepository = require('./pedidos.repository');
const { generarProforma } = require('./pedidos.proforma');

const DIA_MS = 86_400_000;

/** Hasta cuándo se respeta el precio cotizado. */
function validoHasta(creadoEn) {
  return new Date(creadoEn.getTime() + env.cotizacionValidezDias * DIA_MS);
}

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
    // total_exacto es el precio referencial de la cotización; total_final, el precio acordado (nace igual).
    total_exacto: p.total_exacto,
    total_final: p.total_final,
    precio_acordado: p.total_final !== p.total_exacto,
    madera: p.madera_id
      ? {
        id: p.madera_id,
        nombre: nombreMadera({ especie: p.madera_especie, espesor_pulg: p.madera_espesor_pulg }),
        especie: p.madera_especie,
        espesor_pulg: p.madera_espesor_pulg,
        requerida_m2: p.madera_requerida_m2,
      }
      : null,
    canal: p.canal,
    observaciones: p.observaciones,
    fuera_ciudad: p.fuera_ciudad,
    reunion: { preferencia: p.preferencia_reunion, fecha: p.fecha_reunion },
    fecha_instalacion: p.fecha_instalacion,
    creado_en: p.creado_en,
    valido_hasta: validoHasta(p.creado_en),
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
  return guardarCotizacion(
    {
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
    },
    cotizacion.adicionales,
    { canal, usuarioId },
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

/** Guarda la cotización (pedido COTIZADO, con código nuevo) y sus adicionales en una transacción. */
async function guardarCotizacion(pedido, adicionales, { canal, usuarioId }) {
  const codigo = await db.withTransaction(async (client) => {
    const nuevoCodigo = await pedidosRepository.siguienteCodigo(client);
    await pedidosRepository.anotarCambio(client, {
      usuarioId,
      motivo: canal === 'WHATSAPP' ? 'Cotización pedida por WhatsApp' : 'Cotización creada en el panel',
    });
    const id = await pedidosRepository.insertar(client, { ...pedido, codigo: nuevoCodigo, canal, creado_por: usuarioId });
    await pedidosRepository.insertarAdicionales(client, id, adicionales);
    return nuevoCodigo;
  });
  return obtener(codigo);
}

async function proformaPdf(pedido) {
  const negocio = await configuracionService.obtener();
  return { buffer: await generarProforma(pedido, negocio), nombre: `Proforma ${pedido.codigo}.pdf` };
}

module.exports = { obtener, obtenerDelCliente, crearPedido, crearPedidoParque, proformaPdf, validoHasta };
