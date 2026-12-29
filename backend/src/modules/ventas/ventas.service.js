// Venta (Sprint 6): cotización → reunión con un asesor → precio acordado y pagos → inicio de la producción con el anticipo
// cubierto, o sin él con un motivo (PLAN §2.3: el descuento de madera es ACID). Un portón pedido por WhatsApp empieza
// antes, en COTIZACION_SOLICITADA: la encargada de ventas revisa la solicitud y le envía al cliente su precio (2026-12-22).
const db = require('../../config/db');
const AppError = require('../../utils/AppError');
const { enlaceMaps, formatearDecimal, formatearFecha, formatearFechaHora, formatearM2, formatearTelefono, nombreMadera } = require('../../utils/formato');
const { aEntero } = require('../cotizador/cotizador.calculo');
const avisos = require('../avisos/avisos.service');
const catalogoService = require('../catalogo/catalogo.service');
const clientesRepository = require('../clientes/clientes.repository');
const configuracionService = require('../configuracion/configuracion.service');
const cotizadorService = require('../cotizador/cotizador.service');
const inventarioService = require('../inventario/inventario.service');
const pagosRepository = require('../pagos/pagos.repository');
const pagosService = require('../pagos/pagos.service');
const { describirPedido } = require('../pedidos/pedidos.descripcion');
const pedidosRepository = require('../pedidos/pedidos.repository');
const pedidosService = require('../pedidos/pedidos.service');
const whatsappEnvio = require('../whatsapp/whatsapp.envio');
const ventasRepository = require('./ventas.repository');

// Antes de producción. REVISION_STOCK: la producción se aprobó, pero faltaba madera.
const PUEDE_INICIAR_PRODUCCION = ['COTIZADO', 'REUNION_SOLICITADA', 'REUNION_AGENDADA', 'REVISION_STOCK'];
const PUEDE_AGENDAR = ['COTIZADO', 'REUNION_SOLICITADA', 'REUNION_AGENDADA'];
const { POR_COTIZAR } = pedidosService;
// Se pueden anular hasta antes de la producción (R-22): los mismos estados desde los que se inicia, y las solicitudes
// de cotización que todavía esperan el precio.
const ANULABLES = [POR_COTIZAR, ...PUEDE_INICIAR_PRODUCCION];
const CERRADOS = ['CANCELADO', 'ENTREGADO'];
// Un mensaje con botones admite 1024 caracteres (MAX_CUERPO_INTERACTIVO en whatsapp.mensajes.js): si el detalle de la
// propuesta no cabe, va solo en la proforma, para no cortar la pregunta de la reunión.
const MAX_MENSAJE_COTIZACION = 1024;

/** Un pedido para la lista de Ventas o la de reuniones. */
function pedidoDeVenta(p) {
  return {
    codigo: p.codigo,
    estado: p.estado,
    estado_nombre: p.estado_nombre,
    cliente: { nombre: p.cliente, wa_id: p.wa_id },
    canal: p.canal,
    porton: { producto: p.producto, tipo_porton: p.tipo_porton, ancho_m: p.ancho_m, alto_m: p.alto_m, diseno: p.diseno },
    // Una solicitud que espera la propuesta de Ventas todavía no tiene precio (ni sugerido: falta el material).
    total_referencial: p.estado === POR_COTIZAR ? null : p.total_exacto,
    precio_acordado: p.estado === POR_COTIZAR ? null : p.total_final,
    pagado: p.pagado,
    fuera_ciudad: p.fuera_ciudad,
    reunion: { preferencia: p.preferencia_reunion, fecha: p.fecha_reunion },
    creado_en: p.creado_en,
  };
}

async function listar({ estado } = {}) {
  const filas = await ventasRepository.listar(estado ? { estados: [estado] } : {});
  return filas.map(pedidoDeVenta);
}

/** Todas las reuniones agendadas, también las pasadas y las de pedidos que ya siguieron de etapa. */
async function reuniones() {
  return (await ventasRepository.reuniones()).map(pedidoDeVenta);
}

/** Datos para el Dashboard: cotizaciones por enviar, reuniones, pedidos sin madera y ventas del mes (pagos vigentes). */
async function resumen() {
  const [contadores, ventasMes] = await Promise.all([ventasRepository.contadores(), pagosRepository.ventasDelMes()]);
  return { ...contadores, ventas_mes: ventasMes };
}

async function bloquearPedido(client, codigo) {
  const pedido = await pedidosRepository.bloquear(client, { codigo });
  if (!pedido) {
    throw new AppError(404, `El pedido ${codigo} no existe.`);
  }
  return pedido;
}

/**
 * El cliente acepta la cotización y pide una reunión con un asesor (desde el bot). El encargado recibe un aviso.
 * Si ya la había pedido, solo se actualiza el horario que prefiere.
 */
async function solicitarReunion(codigo, { wa_id, preferencia = null }) {
  const efecto = await db.withTransaction(async (client) => {
    const pedido = await pedidosRepository.bloquear(client, { codigo });
    if (!pedido || pedido.wa_id !== wa_id) {
      throw new AppError(404, `El pedido ${codigo} no existe.`);
    }
    if (!['COTIZADO', 'REUNION_SOLICITADA'].includes(pedido.estado)) {
      throw new AppError(409, `El pedido ${codigo} está «${pedido.estado_nombre}»: la reunión ya no se solicita desde aquí.`);
    }
    await pedidosRepository.anotarCambio(client, {
      motivo: preferencia ? `Reunión solicitada por WhatsApp (prefiere: ${preferencia})` : 'Reunión solicitada por WhatsApp',
    });
    await pedidosRepository.solicitarReunion(client, pedido.id, preferencia);
    return { pedido, nueva: pedido.estado === 'COTIZADO' };
  });

  const { pedido, nueva } = efecto;
  if (nueva) {
    const detalle = await pedidosRepository.obtenerPorCodigo(pedido.codigo);
    avisos.avisarEncargado(
      'REUNION_SOLICITADA',
      `Pedido ${pedido.codigo} · ${pedido.cliente_nombre ?? 'Cliente'} (${formatearTelefono(pedido.wa_id)}) · `
        + `${describirPedido(detalle)} · ${detalle.precio_cotizado ? 'precio cotizado' : 'total referencial'} ${formatearDecimal(pedido.total_final)} Bs. `
        + `Prefiere: ${preferencia || 'sin indicar'}.`,
    );
  }
  return { codigo: pedido.codigo, estado: 'REUNION_SOLICITADA', nueva };
}

/**
 * El cliente pidió hablar con un asesor desde el bot (botón "Hablar con asesor", "Tengo dudas" o un modelo que le
 * interesa). El encargado recibe un aviso con su nombre, su número, lo que consultaba y su último pedido, para
 * llamarle o escribirle desde su propio WhatsApp. El mismo pedido repetido en 30 min no genera otro aviso.
 */
async function solicitarAsesor({ wa_id, motivo = null }) {
  const cliente = await clientesRepository.buscarPorWaId(wa_id);
  if (!cliente) {
    throw new AppError(404, 'El cliente no existe.');
  }
  const partes = [`${cliente.nombre ?? 'Cliente'} (${formatearTelefono(wa_id)})`];
  if (motivo) partes.push(`Consulta: «${motivo}»`);
  const [ultimo] = await pedidosRepository.resumenDelCliente(wa_id);
  if (ultimo) {
    const detalle = await pedidosRepository.obtenerPorCodigo(ultimo.codigo);
    const precio = ultimo.estado === POR_COTIZAR ? 'por cotizar' : `${formatearDecimal(ultimo.total_final)} Bs`;
    partes.push(`Último pedido ${ultimo.codigo} (${ultimo.estado_nombre}): ${describirPedido(detalle)}, ${precio}`);
  }
  const avisado = avisos.avisarEncargado('ASESOR_SOLICITADO', `${partes.join(' · ')}.`, { clave: `${wa_id}:${motivo ?? ''}` });
  return { avisado };
}

/**
 * Aviso a la encargada de ventas: llegó una solicitud de cotización de un portón por WhatsApp. Lleva lo que pidió el
 * cliente (tipo, diseño y medidas), lo que mencionó por su cuenta y dónde se instala (con el enlace de Google Maps si
 * envió su ubicación). La propuesta (material, accesorios y precio) la arma ella en el panel.
 */
async function avisarSolicitudCotizacion(codigo) {
  const detalle = await pedidosRepository.obtenerPorCodigo(codigo);
  const partes = [
    `Pedido ${detalle.codigo} · ${detalle.cliente_nombre ?? 'Cliente'} (${formatearTelefono(detalle.wa_id)})`,
    `${describirPedido(detalle)} (medidas referenciales)`,
  ];
  if (detalle.observaciones) partes.push(detalle.observaciones.replace(/[.\s]+$/, ''));
  if (detalle.direccion_instalacion) partes.push(`Dirección: ${detalle.direccion_instalacion}`);
  if (detalle.ubicacion_lat !== null) partes.push(`Ubicación: ${enlaceMaps(detalle.ubicacion_lat, detalle.ubicacion_lng)}`);
  avisos.avisarEncargado('SOLICITUD_COTIZACION',
    `${partes.join(' · ')}. Arma la propuesta (material, accesorios y precio) y envíasela desde Ventas, en el panel, antes de 24 horas.`);
}

// Botones de la cotización: aceptar (el asistente pregunta el día y horario de la reunión), hablar con un asesor o
// dejarla para después.
const botonesCotizacion = (codigo) => [
  { title: 'Sí, agendar', payload: `/aceptar_cotizacion${JSON.stringify({ codigo_pedido: codigo })}` },
  { title: 'Tengo dudas', payload: '/hablar_con_asesor' },
  { title: 'Ahora no', payload: '/negar' },
];
// Fuera de la ventana de 24 h: «Ver proforma» (el asistente la envía con los botones de arriba) y «Tengo dudas».
const payloadsPlantillaCotizacion = (codigo) => [`/ver_cotizacion${JSON.stringify({ codigo_pedido: codigo })}`, '/hablar_con_asesor'];

/**
 * Ventas (la encargada o el Admin) envía su propuesta para un portón pedido por WhatsApp (2026-12-23): el material (con
 * un diseño del catálogo, del material del diseño), las medidas, los accesorios, el precio y, si quiere, el detalle de
 * la propuesta, que también sale en la proforma. El cálculo por m² con ese material queda como precio sugerido interno,
 * y la madera, para descontarla al iniciar la producción. El pedido pasa a COTIZADO, con el precio de Ventas como precio
 * acordado hasta la reunión, y el cliente recibe la proforma con la pregunta de la reunión. Desde ahí sigue igual.
 * `desde` es el estado que se veía en la ficha: si otra persona ya la envió, se rechaza en vez de enviarla dos veces.
 */
async function enviarCotizacion(codigo, { madera_id, ancho_m, alto_m, accesorios, precio, nota, desde }, usuario) {
  const notaCliente = nota?.trim() || null;
  const bloqueado = await db.withTransaction(async (client) => {
    const pedido = await bloquearPedido(client, codigo);
    if (desde.estado !== pedido.estado) {
      throw new AppError(409, `El pedido ${codigo} cambió mientras lo veías (ahora está «${pedido.estado_nombre}»). `
        + 'Actualiza la ficha antes de enviar la cotización.');
    }
    if (pedido.estado !== POR_COTIZAR) {
      throw new AppError(409, `El pedido ${codigo} está «${pedido.estado_nombre}»: no espera una cotización.`);
    }
    const cotizacion = await cotizadorService.cotizar({ tipo_porton: pedido.tipo_porton, madera_id, ancho_m, alto_m, accesorios });
    // El diseño define el material (2026-12-23): uno de aluminio no se propone en tajibo, ni uno de madera en aluminio.
    if (pedido.diseno_material && cotizacion.madera.material !== pedido.diseno_material) {
      throw new AppError(400, `El diseño «${pedido.diseno_nombre}» es de ${pedido.diseno_material.toLowerCase()}: `
        + `no se hace en ${cotizacion.madera.nombre}.`);
    }
    await pedidosRepository.anotarCambio(client, {
      usuarioId: usuario.id,
      motivo: `Cotización enviada al cliente: ${formatearDecimal(precio.toFixed(2))} Bs, en ${cotizacion.madera.nombre}`
        + `${notaCliente ? `. Detalle: ${notaCliente}` : ''}`,
    });
    await pedidosRepository.registrarPropuesta(client, pedido.id, { cotizacion, precio, nota: notaCliente, usuarioId: usuario.id });
    await pedidosRepository.reemplazarAdicionales(client, pedido.id, cotizacion.adicionales);
    return pedido;
  });

  const [pedido, detalle] = await Promise.all([pedidosService.obtener(codigo), pedidosRepository.obtenerPorCodigo(codigo)]);
  const descripcion = describirPedido(detalle);
  const precioTexto = `${formatearDecimal(pedido.total_final)} Bs`;
  const validez = `Válida hasta el ${formatearFecha(pedido.valido_hasta)}`;
  const mensaje = (detallePropuesta) => [
    `¡Su cotización está lista! Pedido *${codigo}*:`,
    `• ${descripcion}`,
    `*Precio: ${precioTexto}*`,
    ...(detallePropuesta ? [detallePropuesta] : []),
    `${validez}. Las medidas finales se confirman con el asesor. ¿Agendamos una reunión para acordar los detalles y la `
      + 'forma de pago? La reunión no tiene costo.',
  ].join('\n');
  const completo = mensaje(notaCliente);
  whatsappEnvio.enviarCotizacion(bloqueado.wa_id, bloqueado.cliente_id, {
    codigo,
    texto: completo.length <= MAX_MENSAJE_COTIZACION ? completo : mensaje('El detalle de la propuesta está en la proforma.'),
    botones: botonesCotizacion(codigo),
    // La plantilla recorta un parámetro largo: la validez va antes que el detalle, para que no se pierda.
    resumen: `${descripcion}. Precio: ${precioTexto}. ${validez}.${notaCliente ? ` ${notaCliente.replace(/[.\s]+$/, '')}.` : ''}`,
    payloadsPlantilla: payloadsPlantillaCotizacion(codigo),
    proforma: () => pedidosService.proformaPdf(pedido),
  });
}

/** El asesor fija (o cambia) la fecha y hora de la reunión. El cliente recibe la confirmación por WhatsApp. */
async function agendarReunion(codigo, { fecha_reunion }, usuario) {
  const fecha = new Date(fecha_reunion);
  if (fecha.getTime() < Date.now() - 5 * 60_000) {
    throw new AppError(400, 'La reunión no puede quedar en el pasado.');
  }
  const pedido = await db.withTransaction(async (client) => {
    const bloqueado = await bloquearPedido(client, codigo);
    if (!PUEDE_AGENDAR.includes(bloqueado.estado)) {
      throw new AppError(409, `El pedido ${codigo} está «${bloqueado.estado_nombre}»: ya no necesita una reunión.`);
    }
    await pedidosRepository.anotarCambio(client, { usuarioId: usuario.id, motivo: `Reunión agendada para el ${formatearFechaHora(fecha)}` });
    await pedidosRepository.agendarReunion(client, bloqueado.id, fecha);
    return bloqueado;
  });
  whatsappEnvio.notificar(pedido.wa_id, pedido.cliente_id,
    `Su reunión con un asesor de MACHOBOL por el pedido *${pedido.codigo}* quedó agendada para el ${formatearFechaHora(fecha)}. `
    + 'Si necesita cambiarla, escríbanos por aquí.', pedido.codigo);
}

/** Precio final acordado con el cliente. Queda en el historial con el precio anterior, el usuario y el motivo. */
async function acordarPrecio(codigo, { total_final, motivo }, usuario) {
  await db.withTransaction(async (client) => {
    const pedido = await bloquearPedido(client, codigo);
    if (CERRADOS.includes(pedido.estado)) {
      throw new AppError(409, `El pedido ${codigo} está «${pedido.estado_nombre}»: su precio ya no se cambia.`);
    }
    if (pedido.estado === POR_COTIZAR) {
      throw new AppError(409, `El pedido ${codigo} todavía no tiene precio: primero envía la cotización al cliente.`);
    }
    const nuevo = aEntero(total_final, 2);
    if (nuevo === aEntero(pedido.total_final, 2)) {
      throw new AppError(400, 'Es el mismo precio que ya tiene el pedido.');
    }
    const pagado = await pagosRepository.totalVigente(client, pedido.id);
    if (nuevo < aEntero(pagado, 2)) {
      throw new AppError(409, `El precio no puede quedar por debajo de lo ya pagado (${formatearDecimal(pagado)} Bs).`);
    }
    await pedidosRepository.anotarCambio(client, { usuarioId: usuario.id, motivo });
    await pedidosRepository.acordarPrecio(client, pedido.id, total_final);
  });
}

function faltaMadera(pedido, madera, disponible) {
  return `se necesitan ${formatearM2(pedido.madera_requerida_m2)} m² de ${nombreMadera(madera)} y hay ${formatearM2(disponible)} m²`;
}

/** Para el historial, cuando la producción se aprueba sin el anticipo completo: lo pagado y el motivo del Admin. */
function sinAnticipo(cuenta, motivo) {
  return `sin el anticipo completo (pagado ${formatearDecimal(cuenta.pagado)} de ${formatearDecimal(cuenta.anticipo_requerido)} Bs). `
    + `Motivo: ${motivo.replace(/[.\s]+$/, '')}.`;
}

/**
 * Inicia la producción (Admin) y descuenta la madera en la misma transacción, con el pedido y la madera bloqueados
 * (FOR UPDATE): dos pedidos que compiten por la última madera nunca la descuentan dos veces. Lo normal es el anticipo
 * cubierto; si en la reunión se acordó otro, el Admin puede iniciarla igual explicando el motivo (queda en el historial).
 * Si la madera no alcanza, el pedido queda en REVISION_STOCK y se avisa al encargado; cuando se repone, se reintenta
 * sin volver a pedir el anticipo: la producción ya estaba aprobada. Un parque descuenta una unidad de su inventario.
 */
async function iniciarProduccion(codigo, usuario, { motivo } = {}) {
  const efecto = await db.withTransaction(async (client) => {
    const pedido = await bloquearPedido(client, codigo);
    if (!PUEDE_INICIAR_PRODUCCION.includes(pedido.estado)) {
      throw new AppError(409, `El pedido ${codigo} está «${pedido.estado_nombre}»: no se puede iniciar su producción.`);
    }
    const cuenta = await pagosService.cuentaDePedido(pedido, client);
    const reintento = pedido.estado === 'REVISION_STOCK';
    if (!cuenta.anticipo_cubierto && !reintento && !motivo) {
      throw new AppError(409, `Falta el anticipo: se pagaron ${formatearDecimal(cuenta.pagado)} Bs `
        + `de ${formatearDecimal(cuenta.anticipo_requerido)} Bs (${String(cuenta.anticipo_pct).replace('.', ',')} % del precio acordado). `
        + 'Para iniciar la producción igual, explica el motivo.');
    }
    const conAnticipo = cuenta.anticipo_cubierto;

    const descuenta = pedido.madera_id && aEntero(pedido.madera_requerida_m2, 4) > 0n;
    if (descuenta) {
      const salida = await inventarioService.registrarSalidaPorPedido(client, {
        maderaId: pedido.madera_id,
        cantidadM2: pedido.madera_requerida_m2,
        pedidoId: pedido.id,
        motivo: `Pedido ${pedido.codigo}: producción iniciada`,
      });
      if (!salida) {
        const madera = await ventasRepository.madera(client, pedido.madera_id);
        const detalle = faltaMadera(pedido, madera, madera.stock_actual_m2);
        if (pedido.estado === 'REVISION_STOCK') {
          throw new AppError(409, `Aún falta madera: ${detalle}.`);
        }
        await pedidosRepository.anotarCambio(client, {
          usuarioId: usuario.id,
          motivo: conAnticipo
            ? `Anticipo cubierto, pero falta madera: ${detalle}`
            : `Falta madera: ${detalle}. Producción aprobada ${sinAnticipo(cuenta, motivo)}`,
        });
        await pedidosRepository.cambiarEstado(client, pedido.id, 'REVISION_STOCK');
        return { resultado: 'REVISION_STOCK', pedido, detalle, anticipo: conAnticipo };
      }
    }
    // Un parque (sin tipo de portón) descuenta una unidad de su inventario, que es interno. Sin stock la venta sigue.
    const parque = pedido.tipo_porton ? null : await catalogoService.descontarParqueVendido(client, {
      productoId: pedido.producto_id, pedidoId: pedido.id, codigo: pedido.codigo, usuarioId: usuario.id,
    });
    let nota = 'Anticipo cubierto: producción iniciada';
    if (reintento) nota = 'Madera repuesta: producción iniciada';
    else if (!conAnticipo) nota = `Producción iniciada ${sinAnticipo(cuenta, motivo)}`;
    if (parque?.sinStock) nota += '. No había este parque en stock: no se descontó del inventario';
    else if (parque) nota += `. Se descontó 1 del inventario de parques (quedan ${parque.stock_unidades})`;
    await pedidosRepository.anotarCambio(client, { usuarioId: usuario.id, motivo: nota });
    const fase = await pedidosRepository.iniciarProduccion(client, pedido.id);
    const madera = descuenta ? await ventasRepository.madera(client, pedido.madera_id) : null;
    return { resultado: 'EN_PRODUCCION', pedido, fase, madera, anticipo: conAnticipo };
  });

  const { resultado, pedido, anticipo } = efecto;
  if (resultado === 'REVISION_STOCK') {
    avisos.avisarEncargado('MADERA_INSUFICIENTE',
      `Pedido ${pedido.codigo}: ${efecto.detalle}. La producción ya está aprobada: registra el ingreso de madera y pulsa «Iniciar producción» en su ficha.`);
    whatsappEnvio.notificar(pedido.wa_id, pedido.cliente_id,
      `${anticipo ? 'Recibimos su anticipo del' : 'Confirmamos su'} pedido *${pedido.codigo}*. Un asesor le escribirá para confirmar la fecha de inicio de la fabricación.`, pedido.codigo);
    return { resultado, mensaje: `Falta madera: ${efecto.detalle}. El pedido quedó en revisión de stock y se avisó al encargado.` };
  }

  const { madera, fase } = efecto;
  if (madera && aEntero(madera.stock_actual_m2, 4) <= aEntero(madera.stock_minimo_m2, 4)) {
    avisos.avisarEncargado('STOCK_BAJO',
      `${nombreMadera(madera)} quedó con ${formatearM2(madera.stock_actual_m2)} m² (mínimo ${formatearM2(madera.stock_minimo_m2)} m²) `
        + `tras iniciar el pedido ${pedido.codigo}.`);
  }
  const { tiempo_fabricacion: tiempo } = await configuracionService.obtener();
  whatsappEnvio.notificar(pedido.wa_id, pedido.cliente_id,
    `${anticipo ? '¡Recibimos su anticipo! ' : ''}Su pedido *${pedido.codigo}* ya está en producción (etapa 1 de 11: ${fase.nombre}). `
    + `Tiempo estimado de fabricación: ${tiempo.charAt(0).toLowerCase()}${tiempo.slice(1)}. Le avisaremos por este chat cuando salga hacia la instalación.`, pedido.codigo);
  return { resultado, mensaje: 'Producción iniciada: el pedido entró a la fase 1.' };
}

/**
 * Anula un pedido (solo Admin, R-22): pasa a CANCELADO con el motivo en el historial inmutable. Solo antes de la
 * producción: en esos estados todavía no se descontó madera (la salida se registra al pasar a EN_PRODUCCION), así que
 * el inventario no se toca. Con pagos vigentes se rechaza: primero se anulan los pagos, cada uno con su motivo.
 * `desde` es el estado que se veía en la ficha (concurrencia optimista, como al mover fases): si el pedido cambió
 * entretanto, se rechaza en vez de anular algo que ya no es lo que el Admin estaba viendo.
 */
async function anular(codigo, { motivo, desde }, usuario) {
  await db.withTransaction(async (client) => {
    const pedido = await bloquearPedido(client, codigo);
    if (desde.estado !== pedido.estado) {
      throw new AppError(409, `El pedido ${codigo} cambió mientras lo veías (ahora está «${pedido.estado_nombre}»). `
        + 'Actualiza la ficha antes de anularlo.');
    }
    if (pedido.estado === 'CANCELADO') {
      throw new AppError(409, `El pedido ${codigo} ya está anulado.`);
    }
    if (!ANULABLES.includes(pedido.estado)) {
      throw new AppError(409, `El pedido ${codigo} está «${pedido.estado_nombre}»: una vez iniciada la producción ya no se puede anular.`);
    }
    const pagado = await pagosRepository.totalVigente(client, pedido.id);
    if (aEntero(pagado, 2) > 0n) {
      throw new AppError(409, `El pedido ${codigo} tiene pagos registrados por ${formatearDecimal(pagado)} Bs. `
        + 'Primero anula esos pagos (en la ficha, sección Pagos, con su motivo) y después anula el pedido.');
    }
    // Red de seguridad: por el flujo, un pedido anulable nunca descontó madera.
    if (await ventasRepository.descontoMadera(client, pedido.id)) {
      throw new AppError(409, `El pedido ${codigo} ya descontó madera del inventario: no se puede anular.`);
    }
    await pedidosRepository.anotarCambio(client, { usuarioId: usuario.id, motivo: `Pedido anulado. Motivo: ${motivo.replace(/[.\s]+$/, '')}.` });
    await pedidosRepository.cambiarEstado(client, pedido.id, 'CANCELADO');
  });
}

module.exports = {
  listar,
  reuniones,
  resumen,
  avisarSolicitudCotizacion,
  enviarCotizacion,
  solicitarReunion,
  solicitarAsesor,
  agendarReunion,
  acordarPrecio,
  iniciarProduccion,
  anular,
};
