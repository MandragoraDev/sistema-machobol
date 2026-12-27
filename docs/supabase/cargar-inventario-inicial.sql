-- ====================================================================================================
-- MACHOBOL: carga el inventario inicial con los materiales del dueño (SQL Editor de Supabase)
--
-- Deja listos los 12 materiales de las listas del dueño (reunión del 23 de diciembre): las 10 maderas de portones,
-- el aluminio de los diseños de aluminio y el cuchi de los parques.
--
-- Cantidades de demostración, no un conteo real. El dueño dice que en el taller siempre hay sobrestock, así que a
-- cada material se le registra un conteo inicial abundante, como un ingreso de troca:
-- 250 piezas de 8″ × 10 pies = 154,8384 m². Un portón típico (4 × 2,2 m) gasta 9,68 m² con la merma del 10 %, y uno
-- grande (5 × 2,5 m), 13,75 m², así que cada material alcanza para unos 10 portones grandes.
--
-- Qué hace:
-- 1. Crea los materiales que faltan (espesor 1″) y deja activos los 12, con un stock mínimo de 30 m² (unos 3 portones).
-- 2. Desactiva el Cedro de ejemplo: no está en las listas del dueño.
-- 3. Pone los precios por m² para los 3 tipos de portón, solo donde falten: no pisa los que el Admin ya cargó. Son
--    provisionales, con el precio de referencia de gerencia: corredizo 2.470 y batiente 2.500 Bs/m². El elevadizo
--    lleva 2.500, igual que el batiente, hasta que el dueño dé el suyo. Se cambian en Inventario › Editar. El cuchi no
--    lleva precios de portón: es solo para parques.
-- 4. Registra el conteo inicial solo en los materiales con menos de 100 m². Por eso se puede volver a ejecutar sin
--    duplicar el stock, por ejemplo después de limpiar-datos-de-prueba.sql, que deja el stock en 0.
-- ====================================================================================================

BEGIN;

CREATE TEMP TABLE materiales_del_dueno (especie TEXT, material tipo_material, para_portones BOOLEAN) ON COMMIT DROP;
INSERT INTO materiales_del_dueno (especie, material, para_portones) VALUES
  ('Tajibo',          'MADERA',   true),
  ('Tarara colorada', 'MADERA',   true),
  ('Tarara amarilla', 'MADERA',   true),
  ('Curupau',         'MADERA',   true),
  ('Paquio',          'MADERA',   true),
  ('Sirari',          'MADERA',   true),
  ('Verdolago',       'MADERA',   true),
  ('Cuta',            'MADERA',   true),
  ('Moradillo',       'MADERA',   true),
  ('Roble',           'MADERA',   true),
  ('Aluminio',        'ALUMINIO', true),
  ('Cuchi',           'MADERA',   false);

-- 1. Materiales que faltan (una especie ya cargada, con cualquier espesor, no se repite).
INSERT INTO inventario_madera (especie, espesor_pulg, material, stock_minimo_m2)
SELECT d.especie, 1, d.material, 30
FROM materiales_del_dueno d
WHERE NOT EXISTS (SELECT 1 FROM inventario_madera m WHERE lower(m.especie) = lower(d.especie));

UPDATE inventario_madera m
SET activo = true, stock_minimo_m2 = 30
FROM materiales_del_dueno d
WHERE lower(m.especie) = lower(d.especie);

-- 2. El Cedro del seed era de ejemplo: queda inactivo, sin borrarlo.
UPDATE inventario_madera SET activo = false WHERE especie = 'Cedro';

-- 3. Precios provisionales, solo donde falten.
INSERT INTO precios_porton (producto_id, madera_id, precio_m2)
SELECT p.id, m.id, CASE p.tipo_porton WHEN 'CORREDIZO' THEN 2470 ELSE 2500 END
FROM materiales_del_dueno d
JOIN inventario_madera m ON lower(m.especie) = lower(d.especie)
CROSS JOIN productos p
WHERE d.para_portones AND p.modo_precio = 'POR_M2' AND p.activo
ON CONFLICT (producto_id, madera_id) DO NOTHING;

-- 4. Conteo inicial: un ingreso de troca por material, con su movimiento en el kardex, como lo registra el panel.
WITH por_cargar AS (
  SELECT m.id
  FROM inventario_madera m
  JOIN materiales_del_dueno d ON lower(m.especie) = lower(d.especie)
  WHERE m.stock_actual_m2 < 100
  FOR UPDATE OF m
),
sumado AS (
  UPDATE inventario_madera m
  SET stock_actual_m2 = m.stock_actual_m2 + 154.8384
  FROM por_cargar c
  WHERE m.id = c.id
  RETURNING m.id, m.stock_actual_m2
)
INSERT INTO movimientos_inventario
  (madera_id, tipo, cantidad_m2, stock_resultante_m2, piezas, ancho_pulg, largo_pies, usuario_id, motivo)
SELECT s.id, 'INGRESO', 154.8384, s.stock_actual_m2, 250, 8, 10,
       (SELECT id FROM usuarios WHERE rol = 'ADMIN' AND activo ORDER BY id LIMIT 1), 'Inventario inicial'
FROM sumado s;

COMMIT;

-- Resultado: los 12 materiales activos con su stock, su mínimo y sus precios (el cuchi, sin precios de portón).
SELECT m.especie, m.material, m.activo, m.stock_actual_m2 AS stock_m2, m.stock_minimo_m2 AS minimo_m2,
       max(pp.precio_m2) FILTER (WHERE p.tipo_porton = 'CORREDIZO') AS corredizo,
       max(pp.precio_m2) FILTER (WHERE p.tipo_porton = 'BATIENTE')  AS batiente,
       max(pp.precio_m2) FILTER (WHERE p.tipo_porton = 'ELEVADIZO') AS elevadizo
FROM inventario_madera m
LEFT JOIN precios_porton pp ON pp.madera_id = m.id
LEFT JOIN productos p ON p.id = pp.producto_id
GROUP BY m.id
ORDER BY m.activo DESC, m.material DESC, m.especie;
