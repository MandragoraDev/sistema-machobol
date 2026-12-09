const request = require('supertest');
const app = require('../src/app');
const pedidosService = require('../src/modules/pedidos/pedidos.service');
const ventasService = require('../src/modules/ventas/ventas.service');
const inventarioService = require('../src/modules/inventario/inventario.service');
const { generarPdf } = require('../src/modules/reportes/reportes.pdf');
const { db, describeConBD, reiniciarBD, crearUsuarioConToken, tokenAdmin, crearCliente, fijarStockCedro, idCedro } = require('./helpers/bd');

afterAll(() => db.pool.end());

const NOVIEMBRE = { desde: '2026-11-01', hasta: '2026-11-30' };
const DICIEMBRE = { desde: '2026-12-01', hasta: '2026-12-31' };

/** Respuesta binaria (CSV con BOM o PDF) como Buffer, sin decodificar. */
const binario = (consulta) => consulta.buffer(true).parse((r, fin) => {
  const partes = [];
  r.on('data', (p) => partes.push(p));
  r.on('end', () => fin(null, Buffer.concat(partes)));
});

describe('Reporte en PDF', () => {
  it('una tabla larga sigue en varias páginas, cada una numerada', async () => {
    const reporte = {
      reporte: 'pedidos', titulo: 'Reporte de pedidos', desde: '2026-11-01', hasta: '2026-11-30', generado_en: new Date(),
      columnas: [{ clave: 'codigo', titulo: 'Pedido', tipo: 'texto', peso: 1 }, { clave: 'monto', titulo: 'Monto (Bs)', tipo: 'bs', peso: 1 }],
      filas: Array.from({ length: 120 }, (_, i) => ({ codigo: `MCH-2026-${String(i + 1).padStart(4, '0')}`, monto: '100.00' })),
      resumen: { titulo: 'Totales', columnas: [{ clave: 'concepto', titulo: 'Concepto', tipo: 'texto', peso: 1 }], filas: [{ concepto: 'Total', _total: true }] },
      notas: ['Nota con caracteres fuera de Latin-1: Cedro 1″ — ok…'],
    };
    const pdf = await generarPdf(reporte);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.toString('latin1').match(/\/Type \/Page\b(?!s)/g).length).toBeGreaterThan(1);
  });
});

describeConBD('Reportes del Administrador (R-16, historia de usuario 14)', () => {
  let admin;
  let ventas;
  let taller;
  let usuarioAdmin;
  const codigos = {};

  const conToken = (token, ruta, query = {}) => request(app).get(`/api/reportes${ruta}`).query(query).set('Authorization', `Bearer ${token}`);
  const fecha = (codigo, iso) => db.query('UPDATE pedidos SET creado_en = $2 WHERE codigo = $1', [codigo, iso]);
  async function pagar(codigo, metodo, monto, iso, referencia = null) {
    const { rows: [pago] } = await db.query(
      `INSERT INTO pagos (pedido_id, monto, metodo, referencia, registrado_por, creado_en)
       SELECT id, $2, $3, $4, $5, $6 FROM pedidos WHERE codigo = $1 RETURNING id`,
      [codigo, monto, metodo, referencia, usuarioAdmin.id, iso],
    );
    return pago.id;
  }

  beforeAll(async () => {
    await reiniciarBD();
    admin = await tokenAdmin();
    ventas = (await crearUsuarioConToken('VENTAS')).token;
    taller = (await crearUsuarioConToken('TALLER')).token;
    usuarioAdmin = (await db.query("SELECT id, nombre, rol FROM usuarios WHERE rol = 'ADMIN' LIMIT 1")).rows[0];
    const cliente = await crearCliente('59171234567', 'Ana Rojas');
    const cedro = await idCedro();
    await fijarStockCedro(100);
    const porton = { tipo_porton: 'CORREDIZO', madera_id: cedro, ancho_m: 4, alto_m: 2.2, accesorios: [], fuera_ciudad: false };
    const canal = { clienteId: cliente.id, canal: 'WHATSAPP' };

    // Noviembre: un portón que entra a producción, un parque (creado a las 23:30 del 30, hora de Bolivia) y un anulado.
    codigos.porton = (await pedidosService.crearPedido(porton, canal)).codigo;
    codigos.parque = (await pedidosService.crearPedidoParque('MINI_KINDER', canal)).codigo;
    codigos.anulado = (await pedidosService.crearPedido(porton, canal)).codigo;
    // Diciembre: otro portón, creado a las 00:10 del 1 (en UTC, 04:10).
    codigos.diciembre = (await pedidosService.crearPedido(porton, canal)).codigo;
    await fecha(codigos.porton, '2026-11-10T10:00:00-04:00');
    await fecha(codigos.parque, '2026-11-30T23:30:00-04:00');
    await fecha(codigos.anulado, '2026-11-15T09:00:00-04:00');
    await fecha(codigos.diciembre, '2026-12-01T00:10:00-04:00');

    await pagar(codigos.porton, 'EFECTIVO', 5000, '2026-11-12T09:00:00-04:00');
    const qr = await pagar(codigos.porton, 'QR', 3000, '2026-11-20T15:00:00-04:00', 'QR-001');
    await request(app).post(`/api/pagos/${qr}/anular`).set('Authorization', `Bearer ${admin}`).send({ motivo: 'Pago duplicado' });
    // 23:45 del 30/11 en Bolivia = 03:45 del 1/12 en UTC: cuenta en noviembre.
    await pagar(codigos.parque, 'TRANSFERENCIA', 4000, '2026-11-30T23:45:00-04:00', 'TRX-77; "x"');
    await pagar(codigos.diciembre, 'CHEQUE', 1000, '2026-12-01T00:20:00-04:00', 'CH-5');

    await ventasService.anular(codigos.anulado, { motivo: 'El cliente desistió', desde: { estado: 'COTIZADO' } }, usuarioAdmin);
    // El portón entra a producción (descuenta 9,68 m² de Cedro); un ajuste resta 2,5 m² y otro suma 3 (no cuenta).
    await ventasService.iniciarProduccion(codigos.porton, usuarioAdmin, { motivo: 'Anticipo acordado en la reunión' });
    await inventarioService.registrarAjuste({ madera_id: cedro, cantidad_m2: -2.5, motivo: 'Madera de un parque' }, usuarioAdmin);
    await inventarioService.registrarAjuste({ madera_id: cedro, cantidad_m2: 3, motivo: 'Corrección de conteo' }, usuarioAdmin);
    await db.query("UPDATE movimientos_inventario SET creado_en = '2026-11-21T10:00:00-04:00' WHERE tipo IN ('SALIDA', 'AJUSTE')");
  });

  describe('Cobros', () => {
    it('lista los pagos del rango con su método y quién los registró; los anulados aparecen marcados y no suman', async () => {
      const res = await conToken(admin, '/cobros', NOVIEMBRE);
      expect(res.status).toBe(200);
      expect(res.body.filas.map((f) => [f.pedido, f.metodo, f.monto, f.registrado_por, f.anulacion])).toEqual([
        [codigos.porton, 'Efectivo', '5000.00', usuarioAdmin.nombre, ''],
        [codigos.porton, 'QR', '3000.00', usuarioAdmin.nombre, 'Anulado: Pago duplicado'],
        [codigos.parque, 'Transferencia', '4000.00', usuarioAdmin.nombre, ''],
      ]);
      expect(res.body.filas[0].cliente).toBe('Ana Rojas');
      expect(res.body.resumen.filas.map((f) => [f.concepto, f.cantidad, f.monto])).toEqual([
        ['Efectivo', 1, '5000.00'],
        ['Transferencia', 1, '4000.00'],
        ['Total cobrado', 2, '9000.00'],
        ['Anulados (no suman)', 1, '3000.00'],
      ]);
    });

    it('el rango usa la hora de Bolivia: un pago de las 23:45 del 30/11 es de noviembre, no de diciembre', async () => {
      const res = await conToken(admin, '/cobros', DICIEMBRE);
      expect(res.body.filas.map((f) => [f.pedido, f.metodo])).toEqual([[codigos.diciembre, 'Cheque']]);
      expect(res.body.resumen.filas.at(-2)).toMatchObject({ concepto: 'Total cobrado', cantidad: 1, monto: '1000.00' });
    });
  });

  describe('Pedidos', () => {
    it('lista los pedidos creados en el rango con producto, estado, precios, pagado y saldo; totales por estado sin los anulados', async () => {
      const res = await conToken(admin, '/pedidos', NOVIEMBRE);
      expect(res.status).toBe(200);
      expect(res.body.filas.map((f) => [f.codigo, f.producto, f.estado, f.precio_referencial, f.precio_acordado, f.pagado, f.saldo])).toEqual([
        [codigos.porton, 'Portón corredizo de 4,00 × 2,20 m en Cedro 1″', 'En producción', '21736.00', '21736.00', '5000.00', '16736.00'],
        [codigos.anulado, 'Portón corredizo de 4,00 × 2,20 m en Cedro 1″', 'Cancelado', '21736.00', '21736.00', '0.00', '0.00'],
        [codigos.parque, 'Parque Mini Kinder', 'Cotizado', '8000.00', '8000.00', '4000.00', '4000.00'],
      ]);
      expect(res.body.resumen.filas.map((f) => [f.concepto, f.cantidad, f.precio_acordado, f.pagado, f.saldo])).toEqual([
        ['Cotizado', 1, '8000.00', '4000.00', '4000.00'],
        ['En producción', 1, '21736.00', '5000.00', '16736.00'],
        ['Cancelado', 1, '21736.00', '0.00', '0.00'],
        ['Total (sin anulados)', 2, '29736.00', '9000.00', '20736.00'],
      ]);
      expect((await conToken(admin, '/pedidos', DICIEMBRE)).body.filas.map((f) => f.codigo)).toEqual([codigos.diciembre]);
    });
  });

  describe('Consumo de madera', () => {
    it('suma los m² que descontaron los pedidos y los ajustes que restaron, por madera, con cuántos pedidos', async () => {
      const res = await conToken(admin, '/madera', NOVIEMBRE);
      expect(res.status).toBe(200);
      expect(res.body.filas).toEqual([
        { madera: 'Cedro 1″', salidas_m2: '9.6800', pedidos: 1, ajustes_m2: '2.5000', total_m2: '12.1800' },
      ]);
      expect(res.body.resumen.filas[0]).toMatchObject({ salidas_m2: '9.6800', pedidos: 1, ajustes_m2: '2.5000', total_m2: '12.1800' });
      expect((await conToken(admin, '/madera', DICIEMBRE)).body.filas).toEqual([]);
    });
  });

  describe('Exportación', () => {
    it('CSV para Excel en español: UTF-8 con BOM, separador ";", coma decimal y la tabla en la fila 1', async () => {
      const res = await binario(conToken(admin, '/cobros/csv', NOVIEMBRE));
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
      expect(res.headers['content-disposition']).toBe('attachment; filename="cobros_2026-11-01_2026-11-30.csv"');
      expect([...res.body.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
      const lineas = res.body.toString('utf8').slice(1).split('\r\n');
      expect(lineas[0]).toBe('Fecha;Pedido;Cliente;Método;Monto (Bs);Referencia;Registró;Anulación');
      expect(lineas[1]).toBe(`12/11/2026 09:00;${codigos.porton};Ana Rojas;Efectivo;5000,00;;${usuarioAdmin.nombre};`);
      expect(lineas[3]).toContain(';4000,00;"TRX-77; ""x""";');
      expect(lineas).toContain('Total cobrado;2;9000,00');
    });

    it('PDF con el estilo de la proforma', async () => {
      for (const tipo of ['cobros', 'pedidos', 'madera']) {
        const res = await binario(conToken(admin, `/${tipo}/pdf`, NOVIEMBRE));
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toBe('application/pdf');
        expect(res.headers['content-disposition']).toBe(`attachment; filename="${tipo}_2026-11-01_2026-11-30.pdf"`);
        expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
      }
    });
  });

  describe('Acceso y validación', () => {
    it.each([['Ventas', () => ventas], ['Taller', () => taller]])('%s no puede ver ni exportar reportes (403)', async (_rol, token) => {
      for (const ruta of ['/cobros', '/pedidos', '/madera', '/cobros/csv', '/pedidos/pdf']) {
        expect((await conToken(token(), ruta, NOVIEMBRE)).status).toBe(403);
      }
    });

    it('sin sesión responde 401', async () => {
      expect((await request(app).get('/api/reportes/cobros').query(NOVIEMBRE)).status).toBe(401);
    });

    it.each([
      ['un rango invertido', '/cobros', { desde: '2026-11-30', hasta: '2026-11-01' }],
      ['una fecha inválida', '/cobros', { desde: '2026-13-01', hasta: '2026-12-31' }],
      ['sin fechas', '/cobros', {}],
      ['un reporte desconocido', '/ventas', NOVIEMBRE],
      ['un formato desconocido', '/cobros/xlsx', NOVIEMBRE],
    ])('rechaza con 400 %s', async (_caso, ruta, query) => {
      expect((await conToken(admin, ruta, query)).status).toBe(400);
    });
  });
});
