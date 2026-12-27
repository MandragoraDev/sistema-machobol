-- Up Migration
-- Accesorios sin precio fijo (pedido del dueño, 2026-12-27). El precio del motor, de la puerta peatonal y de los demás
-- accesorios varía, así que no hay un precio de catálogo: Ventas los marca en su propuesta (salen en la proforma y en
-- la ficha del pedido) y su costo lo incluye en el precio que cotiza.

-- 1. El precio del accesorio pasa a ser opcional: NULL = sin precio fijo, el cotizador no lo suma. Se borran los de hoy.
ALTER TABLE accesorios ALTER COLUMN precio DROP NOT NULL;
UPDATE accesorios SET precio = NULL WHERE tipo_adicional = 'ACCESORIO';

-- 2. En el pedido, un accesorio sin precio fijo se guarda sin precio. Los pedidos anteriores conservan el que se congeló.
ALTER TABLE pedido_accesorios ALTER COLUMN precio_aplicado DROP NOT NULL;

-- Down Migration
-- Un accesorio guardado sin precio no sumó nada al total del pedido: vuelve con 0.
UPDATE pedido_accesorios SET precio_aplicado = 0 WHERE precio_aplicado IS NULL;
ALTER TABLE pedido_accesorios ALTER COLUMN precio_aplicado SET NOT NULL;

-- Vuelven los precios de ejemplo del seed.
UPDATE accesorios
SET precio = CASE codigo WHEN 'MOTOR_CORREDIZO' THEN 1740 WHEN 'MOTOR_BATIENTE' THEN 2088 WHEN 'PUERTA_INGRESO' THEN 696 ELSE 0 END
WHERE precio IS NULL;
ALTER TABLE accesorios ALTER COLUMN precio SET NOT NULL;
