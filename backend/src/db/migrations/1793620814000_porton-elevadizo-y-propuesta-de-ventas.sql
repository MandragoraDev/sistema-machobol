-- Up Migration
-- Portón elevadizo de paneles y propuesta de Ventas (pedido del dueño, 2026-12-23). El cliente elige el tipo de portón
-- (corredizo, batiente o elevadizo de paneles), uno de sus diseños con foto, sus medidas referenciales y dónde se
-- instala; ya no elige la madera ni los accesorios. La encargada de ventas arma la propuesta en el panel: el material,
-- los accesorios, las medidas (si cambian), el precio y el detalle que sale en la proforma.

-- 1. Tercer tipo de portón. Se recrea el tipo en vez de usar ALTER TYPE … ADD VALUE: node-pg-migrate aplica las
--    migraciones pendientes en una sola transacción, y un valor agregado con ADD VALUE no se puede usar (aquí abajo,
--    en el producto y el diseño) hasta que esa transacción termina.
ALTER TYPE tipo_porton RENAME TO tipo_porton_anterior;
CREATE TYPE tipo_porton AS ENUM ('CORREDIZO', 'BATIENTE', 'ELEVADIZO');
ALTER TABLE productos ALTER COLUMN tipo_porton TYPE tipo_porton USING tipo_porton::text::tipo_porton;
ALTER TABLE accesorios ALTER COLUMN tipo_porton_compatible TYPE tipo_porton USING tipo_porton_compatible::text::tipo_porton;
ALTER TABLE disenos_porton ALTER COLUMN tipo_porton TYPE tipo_porton USING tipo_porton::text::tipo_porton;
DROP TYPE tipo_porton_anterior;

-- 2. El producto, como los otros dos portones. En una base nueva no hay categorías todavía: ahí lo crea
--    `npm run db:seed`, que corre después de las migraciones. Sus precios por m² los fija el Admin en Inventario.
INSERT INTO productos (categoria_id, nombre, tipo_porton, modo_precio)
SELECT id, 'Portón Elevadizo de Paneles', 'ELEVADIZO', 'POR_M2' FROM categorias_producto WHERE nombre = 'Portones'
ON CONFLICT (nombre) DO NOTHING;

-- 3. Su diseño, con las fotos que envió el dueño (frontend/public/portones; provisionales hasta el lanzamiento). Sin
--    material fijo: lo propone Ventas.
INSERT INTO disenos_porton (codigo, tipo_porton, nombre, descripcion, material, fotos) VALUES
  ('ELEVADIZO_PANELES', 'ELEVADIZO', 'Paneles color madera',
   'Paneles horizontales con acabado color madera. El portón sube y queda guardado bajo el techo.', NULL,
   ARRAY['portones/elevadizo-paneles-1.jpg', 'portones/elevadizo-paneles-2.jpg', 'portones/elevadizo-paneles-3.jpg'])
ON CONFLICT (codigo) DO NOTHING;

-- 4. La solicitud ya no trae la madera: hasta que Ventas la cotiza, el pedido tiene medidas, pero no madera ni precio
--    por m², y sus montos quedan en 0. Al enviar la cotización, Ventas fija la madera (la que se descuenta al iniciar
--    la producción), el precio por m², los accesorios y el precio. Un portón cotizado siempre tiene madera y precio por m².
ALTER TABLE pedidos DROP CONSTRAINT ck_pedidos_medidas_completas;
ALTER TABLE pedidos
  ADD CONSTRAINT ck_pedidos_medidas_completas CHECK (
    num_nulls(alto_m, ancho_m) IN (0, 2) AND (precio_m2_aplicado IS NULL OR alto_m IS NOT NULL)
  ),
  ADD CONSTRAINT ck_pedidos_porton_cotizado CHECK (
    precio_cotizado IS NULL OR alto_m IS NULL OR (precio_m2_aplicado IS NOT NULL AND madera_id IS NOT NULL)
  );

-- Down Migration
-- Falla si quedan solicitudes sin madera (cotizarlas o anularlas antes) o pedidos de portones elevadizos.
ALTER TABLE pedidos DROP CONSTRAINT ck_pedidos_porton_cotizado;
ALTER TABLE pedidos DROP CONSTRAINT ck_pedidos_medidas_completas;
ALTER TABLE pedidos ADD CONSTRAINT ck_pedidos_medidas_completas CHECK (num_nulls(alto_m, ancho_m, precio_m2_aplicado) IN (0, 3));

UPDATE pedidos SET diseno_id = NULL WHERE diseno_id IN (SELECT id FROM disenos_porton WHERE tipo_porton = 'ELEVADIZO');
DELETE FROM disenos_porton WHERE tipo_porton = 'ELEVADIZO';
DELETE FROM precios_porton WHERE producto_id IN (SELECT id FROM productos WHERE tipo_porton = 'ELEVADIZO');
DELETE FROM accesorios WHERE tipo_porton_compatible = 'ELEVADIZO';
DELETE FROM productos WHERE tipo_porton = 'ELEVADIZO';

ALTER TYPE tipo_porton RENAME TO tipo_porton_con_elevadizo;
CREATE TYPE tipo_porton AS ENUM ('CORREDIZO', 'BATIENTE');
ALTER TABLE productos ALTER COLUMN tipo_porton TYPE tipo_porton USING tipo_porton::text::tipo_porton;
ALTER TABLE accesorios ALTER COLUMN tipo_porton_compatible TYPE tipo_porton USING tipo_porton_compatible::text::tipo_porton;
ALTER TABLE disenos_porton ALTER COLUMN tipo_porton TYPE tipo_porton USING tipo_porton::text::tipo_porton;
DROP TYPE tipo_porton_con_elevadizo;
