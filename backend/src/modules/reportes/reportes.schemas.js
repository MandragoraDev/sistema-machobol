const { z } = require('../../utils/validar');
const { TIPOS } = require('./reportes.service');

const tipo = z.enum(TIPOS, { error: 'Reporte desconocido: cobros, pedidos o madera' });

const formato = z.enum(['csv', 'pdf'], { error: 'Formato desconocido: csv o pdf' });

// Rango de fechas (AAAA-MM-DD), ambos días inclusive, en hora de Bolivia.
const rango = z
  .object({
    desde: z.iso.date({ error: 'Fecha inicial inválida (AAAA-MM-DD)' }),
    hasta: z.iso.date({ error: 'Fecha final inválida (AAAA-MM-DD)' }),
  })
  .refine((r) => r.desde <= r.hasta, { error: 'La fecha inicial no puede ser posterior a la final', path: ['hasta'] });

module.exports = { tipo, formato, rango };
