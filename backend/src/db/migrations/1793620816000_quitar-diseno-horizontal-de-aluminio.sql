-- Up Migration
-- El dueño retira el diseño corredizo «Horizontal de aluminio», cuya foto tenía el logo de AluMad (2026-12-28).
-- Quedan 5 diseños: 2 corredizos, 2 batientes y 1 elevadizo. Un pedido que lo hubiera elegido queda como «Otro diseño».
UPDATE pedidos SET diseno_id = NULL
WHERE diseno_id = (SELECT id FROM disenos_porton WHERE codigo = 'CORREDIZO_HORIZONTAL_ALUMINIO');
DELETE FROM disenos_porton WHERE codigo = 'CORREDIZO_HORIZONTAL_ALUMINIO';

-- Down Migration
-- Vuelve sin fotos: la suya se borró del panel.
INSERT INTO disenos_porton (codigo, tipo_porton, nombre, descripcion, material, fotos) VALUES
  ('CORREDIZO_HORIZONTAL_ALUMINIO', 'CORREDIZO', 'Horizontal de aluminio',
   '100 % aluminio, con acabado color madera y líneas horizontales.', 'ALUMINIO', '{}')
ON CONFLICT (codigo) DO NOTHING;
