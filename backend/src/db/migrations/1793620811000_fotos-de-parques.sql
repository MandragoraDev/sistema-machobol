-- Up Migration
-- Fotos que faltaban (2026-12-22): el Parque Municipal Mediano no tenía ninguna y el Kinder Grande tenía una sola, con
-- cartel. Son provisorias, para el proyecto: las definitivas, de mejor calidad, se tomarán antes de la puesta en marcha.
-- Los archivos están en frontend/public/parques. En una base nueva no cambia nada: el seed ya carga estas rutas.
UPDATE productos
SET fotos = ARRAY['parques/municipal-mediano-1.jpg', 'parques/municipal-mediano-2.jpg', 'parques/municipal-mediano-3.jpg']
WHERE codigo = 'MUNICIPAL_MEDIANO';

UPDATE productos
SET fotos = ARRAY['parques/kinder-grande-1.jpg', 'parques/kinder-grande-2.jpg', 'parques/kinder-grande-3.jpg']
WHERE codigo = 'KINDER_GRANDE';

-- Down Migration
UPDATE productos SET fotos = '{}' WHERE codigo = 'MUNICIPAL_MEDIANO';
UPDATE productos SET fotos = ARRAY['parques/kinder-grande-1.jpg'] WHERE codigo = 'KINDER_GRANDE';
