/**
 * Carga los datos base del sistema. Es idempotente: se puede ejecutar varias veces
 * y nunca sobrescribe lo que el Admin haya editado (ON CONFLICT DO NOTHING).
 * Todo corre en una sola transacción: o se cargan todos los datos o ninguno.
 * Las pruebas reutilizan `sembrar` para dejar la base de pruebas en el mismo estado inicial.
 */
const { pool, withTransaction } = require('../../config/db');
const { hashearPassword } = require('../../modules/usuarios/usuarios.service');

const CATEGORIAS = [
  { nombre: 'Portones', descripcion: 'Portones de madera cotizados por m².' },
  { nombre: 'Parques infantiles', descripcion: 'Parques infantiles con precio fijo de catálogo.' },
];

// Madera de ejemplo para poder probar el sistema; reemplázala por las especies reales del aserradero.
const MADERA_EJEMPLO = { especie: 'Cedro', espesor_pulg: 1, stock_minimo_m2: 20 };

// Tipos de portón. Se cotizan por m² y el precio depende de la madera (precios_porton), que propone Ventas. El
// elevadizo de paneles, desde el 2026-12-23 (en producción lo creó la migración 1793620814000).
const PORTONES = [
  { nombre: 'Portón Corredizo', tipo_porton: 'CORREDIZO' },
  { nombre: 'Portón Batiente', tipo_porton: 'BATIENTE' },
  { nombre: 'Portón Elevadizo de Paneles', tipo_porton: 'ELEVADIZO' },
];

// Precios aprobados por gerencia para la madera de ejemplo (Bs/m²). Los de otras maderas, y los del elevadizo, los fija
// el Admin en el panel.
const PRECIOS_MADERA_EJEMPLO = { CORREDIZO: 2470, BATIENTE: 2500 };

// Parques infantiles: precio fijo de catálogo (lista de precios de gerencia, 2026-12-02). Las fotos son copias livianas
// en frontend/public/parques (<slug>-1.jpg, -2.jpg…); las del Municipal Mediano y el Kinder Grande, desde el 2026-12-22,
// provisorias hasta las definitivas de la puesta en marcha. Los parques con accesorios de fibra y los miradores no están en
// el catálogo: los cotiza un asesor según lo que pida el cliente.
const PARQUES = [
  { codigo: 'MINI_KINDER', nombre: 'Parque Mini Kinder', linea: 'Gama Kinder', precio: 8000, fotos: 3 },
  { codigo: 'KINDER_ESPECIAL', nombre: 'Parque Kinder Especial', linea: 'Gama Kinder', precio: 15000, fotos: 3 },
  { codigo: 'KINDER_MEDIANO', nombre: 'Parque Kinder Mediano', linea: 'Gama Kinder', precio: 25000, fotos: 2 },
  { codigo: 'KINDER_GRANDE', nombre: 'Parque Kinder Grande', linea: 'Gama Kinder', precio: 45000, fotos: 3 },
  { codigo: 'ESTANDAR_MEDIANO', nombre: 'Parque Estándar Mediano', linea: 'Estándar / Especial', precio: 20000, fotos: 3 },
  { codigo: 'ESTANDAR_GRANDE', nombre: 'Parque Estándar Grande', linea: 'Estándar / Especial', precio: 28000, fotos: 3 },
  { codigo: 'ESPECIAL_MEDIANO', nombre: 'Parque Especial Mediano', linea: 'Estándar / Especial', precio: 22000, fotos: 3 },
  {
    codigo: 'MUNICIPAL_MEDIANO',
    nombre: 'Parque Municipal Mediano',
    linea: 'Parques municipales',
    precio: 58000,
    descripcion: 'Con resbalines de plancha.',
    fotos: 3,
  },
];

/** MINI_KINDER con 2 fotos → ['parques/mini-kinder-1.jpg', 'parques/mini-kinder-2.jpg']. */
function rutasFotos({ codigo, fotos }) {
  const slug = codigo.toLowerCase().replaceAll('_', '-');
  return Array.from({ length: fotos }, (_, i) => `parques/${slug}-${i + 1}.jpg`);
}

// Accesorios sin precio fijo (2026-12-27): su precio varía, así que Ventas lo incluye en el precio que cotiza.
const ACCESORIOS = [
  { codigo: 'MOTOR_CORREDIZO', nombre: 'Motor para portón corredizo', tipo_adicional: 'ACCESORIO', precio: null, tipo_porton_compatible: 'CORREDIZO' },
  { codigo: 'MOTOR_BATIENTE', nombre: 'Motor para portón batiente', tipo_adicional: 'ACCESORIO', precio: null, tipo_porton_compatible: 'BATIENTE' },
  { codigo: 'PUERTA_INGRESO', nombre: 'Puerta de ingreso peatonal', tipo_adicional: 'ACCESORIO', precio: null, tipo_porton_compatible: null },
];

const ESTADOS_PEDIDO = [
  { codigo: 'COTIZACION_SOLICITADA', nombre: 'Cotización solicitada', descripcion: 'El cliente pidió por WhatsApp la cotización de un portón; Ventas la revisa y le envía la proforma con el precio.' },
  { codigo: 'COTIZADO', nombre: 'Cotizado', descripcion: 'Cotización enviada al cliente, con precio de Ventas o del catálogo.' },
  { codigo: 'REUNION_SOLICITADA', nombre: 'Reunión solicitada', descripcion: 'El cliente aceptó la cotización y pidió una reunión con un asesor.' },
  { codigo: 'REUNION_AGENDADA', nombre: 'Reunión agendada', descripcion: 'El asesor fijó la reunión para acordar el precio final y los pagos.' },
  { codigo: 'EN_PRODUCCION', nombre: 'En producción', descripcion: 'Anticipo recibido y madera descontada; avanza por las fases 1 a 10.' },
  { codigo: 'EN_RUTA', nombre: 'En ruta / instalación', descripcion: 'Despachado del taller; en camino o en instalación (fase 11).' },
  { codigo: 'ENTREGADO', nombre: 'Entregado / instalado', descripcion: 'Fase 11 (instalación) completada.' },
  { codigo: 'CANCELADO', nombre: 'Cancelado', descripcion: 'Pedido anulado.' },
  { codigo: 'REVISION_STOCK', nombre: 'Revisión de stock', descripcion: 'Anticipo recibido, pero sin madera suficiente para iniciar la producción.' },
];

// Datos del negocio que responde el bot (el Admin los edita en Configuración). Decididos el 2026-11-25.
const NEGOCIO = {
  ciudad: 'Santa Cruz de la Sierra',
  direccion: '4to anillo y calle Las Anguilas, a una cuadra de la radial 19',
  maps_url: 'https://maps.app.goo.gl/ygjFbw5tswdSbFnv9',
  horarios: 'De 7:30 a 21:00',
  formas_pago: 'QR, efectivo, transferencia y cheque',
  tiempo_fabricacion: 'De 3 semanas a 1 mes por portón',
  cobertura: 'Instalamos a nivel nacional. Si el lugar queda a 45 minutos o más de la ciudad, el traslado tiene un costo adicional que se acuerda con el asesor.',
  anticipo_pct: 50,
};

// Las 11 fases definitivas de producción, en orden estricto (PLAN §2.4).
const FASES = [
  'Aserradero',
  'Secado',
  'Cepillado',
  'Corte y dimensionado',
  'Armado de estructura',
  'Lijado',
  'Tratamiento / inmunizado',
  'Acabado (barniz / pintura)',
  'Montaje de herrajes y accesorios',
  'Control de calidad y despacho',
  'Instalación',
];

function leerAdmin() {
  const nombre = process.env.ADMIN_NOMBRE || 'Administrador';
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  if (!email || password.length < 8) {
    throw new Error('Define ADMIN_EMAIL y ADMIN_PASSWORD (mínimo 8 caracteres) en el .env antes de ejecutar el seed.');
  }
  return { nombre, email, password };
}

async function sembrar(client, admin) {
  for (const c of CATEGORIAS) {
    await client.query(
      `INSERT INTO categorias_producto (nombre, descripcion) VALUES ($1, $2)
       ON CONFLICT (nombre) DO NOTHING`,
      [c.nombre, c.descripcion],
    );
  }

  await client.query(
    `INSERT INTO inventario_madera (especie, espesor_pulg, stock_minimo_m2) VALUES ($1, $2, $3)
     ON CONFLICT (especie, espesor_pulg) DO NOTHING`,
    [MADERA_EJEMPLO.especie, MADERA_EJEMPLO.espesor_pulg, MADERA_EJEMPLO.stock_minimo_m2],
  );

  for (const p of PORTONES) {
    await client.query(
      `INSERT INTO productos (categoria_id, nombre, tipo_porton, modo_precio)
       SELECT c.id, $2, $3, 'POR_M2' FROM categorias_producto c WHERE c.nombre = $1
       ON CONFLICT (nombre) DO NOTHING`,
      ['Portones', p.nombre, p.tipo_porton],
    );
    if (!PRECIOS_MADERA_EJEMPLO[p.tipo_porton]) continue;
    await client.query(
      `INSERT INTO precios_porton (producto_id, madera_id, precio_m2)
       SELECT p.id, m.id, $2
       FROM productos p, inventario_madera m
       WHERE p.nombre = $1 AND m.especie = $3 AND m.espesor_pulg = $4
       ON CONFLICT (producto_id, madera_id) DO NOTHING`,
      [p.nombre, PRECIOS_MADERA_EJEMPLO[p.tipo_porton], MADERA_EJEMPLO.especie, MADERA_EJEMPLO.espesor_pulg],
    );
  }

  for (const p of PARQUES) {
    await client.query(
      `INSERT INTO productos (categoria_id, codigo, nombre, linea, descripcion, modo_precio, precio_fijo, fotos)
       SELECT c.id, $2, $3, $4, $5, 'FIJO', $6, $7 FROM categorias_producto c WHERE c.nombre = $1
       ON CONFLICT (nombre) DO NOTHING`,
      ['Parques infantiles', p.codigo, p.nombre, p.linea, p.descripcion ?? null, p.precio, rutasFotos(p)],
    );
  }

  for (const a of ACCESORIOS) {
    await client.query(
      `INSERT INTO accesorios (codigo, nombre, tipo_adicional, precio, tipo_porton_compatible)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (codigo) DO NOTHING`,
      [a.codigo, a.nombre, a.tipo_adicional, a.precio, a.tipo_porton_compatible],
    );
  }

  for (const e of ESTADOS_PEDIDO) {
    await client.query(
      `INSERT INTO estados_pedido (codigo, nombre, descripcion) VALUES ($1, $2, $3)
       ON CONFLICT (codigo) DO NOTHING`,
      [e.codigo, e.nombre, e.descripcion],
    );
  }

  for (const [indice, nombre] of FASES.entries()) {
    await client.query(
      `INSERT INTO fases_produccion (orden, nombre) VALUES ($1, $2)
       ON CONFLICT (orden) DO NOTHING`,
      [indice + 1, nombre],
    );
  }

  await client.query(
    `INSERT INTO configuracion_negocio (id, ciudad, direccion, maps_url, horarios, formas_pago, tiempo_fabricacion, cobertura, anticipo_pct)
     VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (id) DO NOTHING`,
    [NEGOCIO.ciudad, NEGOCIO.direccion, NEGOCIO.maps_url, NEGOCIO.horarios, NEGOCIO.formas_pago,
      NEGOCIO.tiempo_fabricacion, NEGOCIO.cobertura, NEGOCIO.anticipo_pct],
  );

  const passwordHash = await hashearPassword(admin.password);
  const { rowCount } = await client.query(
    `INSERT INTO usuarios (nombre, email, password_hash, rol) VALUES ($1, $2, $3, 'ADMIN')
     ON CONFLICT (email) DO NOTHING`,
    [admin.nombre, admin.email, passwordHash],
  );
  return { adminCreado: rowCount === 1 };
}

async function main() {
  const admin = leerAdmin();
  const { adminCreado } = await withTransaction((client) => sembrar(client, admin));
  console.log('Seed completado.');
  console.log(adminCreado ? `Usuario Admin creado: ${admin.email}` : `El usuario ${admin.email} ya existía; no se modificó.`);
}

if (require.main === module) {
  main()
    .catch((err) => {
      console.error(`Error en el seed: ${err.message}`);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}

module.exports = { sembrar };
