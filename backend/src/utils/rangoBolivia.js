// Rangos de fechas en hora de Bolivia, para reportes e indicadores: los días se toman completos en America/La_Paz.
const ZONA_HORARIA = 'America/La_Paz';

/**
 * Condición SQL: la columna cae entre el inicio del día `desde` y el final del día `hasta`, en hora de Bolivia, es
 * decir, en [desde 00:00, hasta + 1 día 00:00). `desde` y `hasta` son los parámetros con las fechas AAAA-MM-DD.
 */
function enRango(columna, desde = '$1', hasta = '$2') {
  return `${columna} >= (${desde}::date)::timestamp AT TIME ZONE '${ZONA_HORARIA}'
       AND ${columna} < (${hasta}::date + 1)::timestamp AT TIME ZONE '${ZONA_HORARIA}'`;
}

module.exports = { ZONA_HORARIA, enRango };
