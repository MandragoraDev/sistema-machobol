-- Up Migration
-- Diseños de portón y material (pedido del dueño, 2026-12-23). Llegaron las fotos de cinco diseños: dos de madera y
-- tres 100 % de aluminio con acabado color madera. El diseño define el material: si es de aluminio, el bot no pregunta
-- el material; si es de madera, ofrece solo las maderas; con «Otro diseño» (o sin diseños), todos los materiales.
-- El aluminio se lleva en el mismo inventario en m² (inventario_madera) y el Admin lo carga en Inventario con sus
-- precios por m², como una madera más.

CREATE TYPE tipo_material AS ENUM ('MADERA', 'ALUMINIO');

ALTER TABLE inventario_madera ADD COLUMN material tipo_material NOT NULL DEFAULT 'MADERA';

-- NULL: el diseño se hace en cualquier material.
ALTER TABLE disenos_porton ADD COLUMN material tipo_material;

-- Fotos en frontend/public/portones (provisionales: el dueño enviará otras de mejor calidad para el lanzamiento).
INSERT INTO disenos_porton (codigo, tipo_porton, nombre, descripcion, material, fotos) VALUES
  ('BATIENTE_ROMBO', 'BATIENTE', 'Rombo de madera',
   'Tablas de madera en diagonal que forman rombos.', 'MADERA',
   ARRAY['portones/batiente-rombo-1.jpg', 'portones/batiente-rombo-2.jpg', 'portones/batiente-rombo-3.jpg',
         'portones/batiente-rombo-4.jpg']),
  ('BATIENTE_VERTICAL_ALUMINIO', 'BATIENTE', 'Vertical de aluminio',
   '100 % aluminio, con acabado color madera y líneas verticales.', 'ALUMINIO',
   ARRAY['portones/batiente-vertical-aluminio-1.jpg']),
  ('CORREDIZO_HORIZONTAL_MADERA', 'CORREDIZO', 'Horizontal de madera con aluminio',
   'Tablas de madera horizontales con franjas de aluminio.', 'MADERA',
   ARRAY['portones/corredizo-horizontal-madera-1.jpg', 'portones/corredizo-horizontal-madera-2.jpg']),
  ('CORREDIZO_HORIZONTAL_ALUMINIO', 'CORREDIZO', 'Horizontal de aluminio',
   '100 % aluminio, con acabado color madera y líneas horizontales.', 'ALUMINIO',
   ARRAY['portones/corredizo-horizontal-aluminio-1.jpg']),
  ('CORREDIZO_VERTICAL_ALUMINIO', 'CORREDIZO', 'Vertical de aluminio',
   '100 % aluminio, con acabado color madera y líneas verticales.', 'ALUMINIO',
   ARRAY['portones/corredizo-vertical-aluminio-1.jpg', 'portones/corredizo-vertical-aluminio-2.jpg',
         'portones/corredizo-vertical-aluminio-3.jpg', 'portones/corredizo-vertical-aluminio-4.jpg'])
ON CONFLICT (codigo) DO NOTHING;

-- Down Migration
UPDATE pedidos SET diseno_id = NULL
WHERE diseno_id IN (SELECT id FROM disenos_porton WHERE codigo IN ('BATIENTE_ROMBO', 'BATIENTE_VERTICAL_ALUMINIO',
  'CORREDIZO_HORIZONTAL_MADERA', 'CORREDIZO_HORIZONTAL_ALUMINIO', 'CORREDIZO_VERTICAL_ALUMINIO'));
DELETE FROM disenos_porton WHERE codigo IN ('BATIENTE_ROMBO', 'BATIENTE_VERTICAL_ALUMINIO',
  'CORREDIZO_HORIZONTAL_MADERA', 'CORREDIZO_HORIZONTAL_ALUMINIO', 'CORREDIZO_VERTICAL_ALUMINIO');
ALTER TABLE disenos_porton DROP COLUMN material;
ALTER TABLE inventario_madera DROP COLUMN material;
DROP TYPE tipo_material;
