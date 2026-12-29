-- ====================================================================================================
-- MACHOBOL: borra el contenido de prueba antes de empezar a operar con clientes reales (SQL Editor de Supabase)
--
-- Ejecutar UNA sola vez, justo antes de la puesta en marcha. Borra TODOS los clientes, pedidos, pagos, mensajes
-- (también los no entendidos: si sirven para reentrenar, exportarlos antes con `npm run indicadores`),
-- historial y movimientos de inventario (de madera y de parques); quita los usuarios de prueba, desactiva el Cedro de
-- ejemplo y deja el stock en 0 (también el de parques). Conserva el catálogo (también los diseños de portón), los materiales del dueño con sus precios (desde el
-- 2026-12-23 el Tajibo es uno de ellos: ya no se borra), los estados, las fases y el usuario Administrador.
--
-- El historial de pedidos y los pagos no admiten DELETE (triggers fila por fila); TRUNCATE los vacía enteros, y solo
-- puede hacerlo el dueño de las tablas. Por eso esta limpieza es deliberada y se hace una única vez.
-- ====================================================================================================

BEGIN;

TRUNCATE historial_pedido, pagos, pedido_accesorios, movimientos_inventario, movimientos_parque, mensajes_whatsapp,
  mensajes_no_entendidos, pedidos, clientes
  RESTART IDENTITY;

-- Los parques en stock de las pruebas se descartan: los reales se registran cuando lleguen.
UPDATE productos SET stock_unidades = 0;

-- El Cedro del seed era de ejemplo (no está en la lista de materiales del dueño): queda inactivo, sin borrarlo.
UPDATE inventario_madera SET activo = false WHERE especie = 'Cedro';

-- El stock de prueba se descarta: el real se registra con las trocas que lleguen.
UPDATE inventario_madera SET stock_actual_m2 = 0;

-- Usuarios de prueba.
DELETE FROM usuarios WHERE email IN ('ventas@machobol.com', 'taller@machobol.com');

COMMIT;

-- Resultado: todo en 0, salvo el catálogo, los materiales y el Administrador.
SELECT (SELECT count(*) FROM clientes)          AS clientes,
       (SELECT count(*) FROM pedidos)           AS pedidos,
       (SELECT count(*) FROM historial_pedido)  AS historial,
       (SELECT count(*) FROM pagos)             AS pagos,
       (SELECT count(*) FROM mensajes_whatsapp) AS mensajes,
       (SELECT count(*) FROM mensajes_no_entendidos) AS no_entendidos,
       (SELECT count(*) FROM inventario_madera) AS maderas,
       (SELECT sum(stock_actual_m2) FROM inventario_madera) AS stock_m2,
       (SELECT sum(stock_unidades) FROM productos) AS parques_en_stock,
       (SELECT count(*) FROM usuarios)          AS usuarios;
