-- Up Migration
-- Cotización de portones por Ventas (pedido del dueño, 2026-12-22). El bot ya no da precios de portones: el cliente
-- elige el diseño, da sus medidas referenciales, la madera, los accesorios y la ubicación, y la solicitud llega a la
-- encargada de ventas. Ella la revisa en el panel y le envía la proforma con su precio; desde ahí sigue igual
-- (reunión → anticipo → producción). Los parques no cambian: siguen con su precio fijo.

-- 1. Estado nuevo, antes de COTIZADO: la solicitud espera el precio de Ventas.
INSERT INTO estados_pedido (codigo, nombre, descripcion) VALUES
  ('COTIZACION_SOLICITADA', 'Cotización solicitada',
   'El cliente pidió por WhatsApp la cotización de un portón; Ventas la revisa y le envía la proforma con el precio.')
ON CONFLICT (codigo) DO NOTHING;
UPDATE estados_pedido SET descripcion = 'Cotización enviada al cliente, con precio de Ventas o del catálogo.'
WHERE codigo = 'COTIZADO';

-- 2. Catálogo de diseños de portón, con sus fotos (rutas relativas al panel, como las de los parques). Empieza vacío:
--    sin diseños activos para un tipo, el bot pasa directo a las medidas.
CREATE TABLE disenos_porton (
  id              INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- Identificador estable que usan los botones del asistente ("CORREDIZO_CLASICO").
  codigo          VARCHAR(40)   NOT NULL,
  tipo_porton     tipo_porton   NOT NULL,
  nombre          VARCHAR(80)   NOT NULL,
  descripcion     TEXT,
  fotos           TEXT[]        NOT NULL DEFAULT '{}',
  activo          BOOLEAN       NOT NULL DEFAULT true,
  creado_en       TIMESTAMPTZ   NOT NULL DEFAULT now(),
  actualizado_en  TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CONSTRAINT uq_disenos_porton_codigo UNIQUE (codigo),
  CONSTRAINT ck_disenos_porton_codigo CHECK (codigo ~ '^[A-Z0-9_]{2,40}$'),
  CONSTRAINT ck_disenos_porton_nombre CHECK (length(btrim(nombre)) > 0)
);

CREATE TRIGGER trg_disenos_porton_actualizado_en BEFORE UPDATE ON disenos_porton
  FOR EACH ROW EXECUTE FUNCTION fn_set_actualizado_en();

-- 3. Pedido: diseño elegido, lugar de la instalación y cotización de Ventas.
--    total_exacto queda como el precio sugerido interno (el cálculo por m² que solo ve el personal); precio_cotizado
--    es el que envió Ventas, y total_final nace igual a él (después puede cambiar en la reunión).
ALTER TABLE pedidos
  ADD COLUMN diseno_id              INTEGER       REFERENCES disenos_porton (id),
  -- Dirección escrita por el cliente (calles, barrio, referencias) o la que acompaña su ubicación de WhatsApp.
  ADD COLUMN direccion_instalacion  TEXT,
  -- Ubicación enviada desde WhatsApp (📎 → Ubicación).
  ADD COLUMN ubicacion_lat          NUMERIC(9,6),
  ADD COLUMN ubicacion_lng          NUMERIC(9,6),
  ADD COLUMN precio_cotizado        NUMERIC(12,2),
  -- Nota para el cliente que sale en la proforma (p. ej. "Incluye instalación").
  ADD COLUMN nota_cotizacion        TEXT,
  ADD COLUMN cotizado_por           INTEGER       REFERENCES usuarios (id),
  ADD COLUMN cotizado_en            TIMESTAMPTZ,
  ADD CONSTRAINT ck_pedidos_ubicacion CHECK (
    (ubicacion_lat IS NULL AND ubicacion_lng IS NULL)
    OR (ubicacion_lat BETWEEN -90 AND 90 AND ubicacion_lng BETWEEN -180 AND 180)
  ),
  ADD CONSTRAINT ck_pedidos_direccion CHECK (direccion_instalacion IS NULL OR length(btrim(direccion_instalacion)) > 0),
  ADD CONSTRAINT ck_pedidos_cotizacion_completa CHECK (
    (precio_cotizado IS NULL AND cotizado_en IS NULL AND nota_cotizacion IS NULL)
    OR (precio_cotizado > 0 AND cotizado_en IS NOT NULL)
  );

CREATE INDEX ix_pedidos_diseno ON pedidos (diseno_id) WHERE diseno_id IS NOT NULL;

-- 4. Como el resto de las tablas: la API pública de Supabase no la ve (ver 1793620807000_proteger-api-de-supabase).
ALTER TABLE disenos_porton ENABLE ROW LEVEL SECURITY;

-- Down Migration
-- Las solicitudes pendientes vuelven a cotizadas (con el precio sugerido). El estado se conserva porque el historial
-- inmutable lo menciona.
SELECT set_config('machobol.usuario_id', '', true),
       set_config('machobol.motivo', 'Se retira la cotización por Ventas: la solicitud queda con el precio sugerido', true);
UPDATE pedidos SET estado_id = (SELECT id FROM estados_pedido WHERE codigo = 'COTIZADO')
WHERE estado_id = (SELECT id FROM estados_pedido WHERE codigo = 'COTIZACION_SOLICITADA');
SELECT set_config('machobol.motivo', '', true);
UPDATE estados_pedido SET descripcion = 'Cotización emitida con precio referencial.' WHERE codigo = 'COTIZADO';
UPDATE estados_pedido SET descripcion = 'Ya no se usa: solicitud de cotización de portón para Ventas (hasta 2026-12).'
WHERE codigo = 'COTIZACION_SOLICITADA';

DROP INDEX ix_pedidos_diseno;
ALTER TABLE pedidos
  DROP CONSTRAINT ck_pedidos_cotizacion_completa,
  DROP CONSTRAINT ck_pedidos_direccion,
  DROP CONSTRAINT ck_pedidos_ubicacion,
  DROP COLUMN cotizado_en,
  DROP COLUMN cotizado_por,
  DROP COLUMN nota_cotizacion,
  DROP COLUMN precio_cotizado,
  DROP COLUMN ubicacion_lng,
  DROP COLUMN ubicacion_lat,
  DROP COLUMN direccion_instalacion,
  DROP COLUMN diseno_id;

DROP TABLE disenos_porton;
