-- Up Migration
-- Catálogo de parques infantiles (Sprint 7). Cada parque es un producto de precio fijo con:
--   codigo: identificador estable que usan los botones del asistente ("MINI_KINDER");
--   linea:  la gama con la que el negocio agrupa sus modelos ("Gama Kinder");
--   fotos:  rutas de las fotos, relativas al panel (frontend/public/parques/…), que el bot envía por WhatsApp.
-- Los parques se cargan con el seed; los portones no necesitan código.
ALTER TABLE productos
  ADD COLUMN codigo VARCHAR(40),
  ADD COLUMN linea  VARCHAR(60),
  ADD COLUMN fotos  TEXT[] NOT NULL DEFAULT '{}',
  ADD CONSTRAINT uq_productos_codigo UNIQUE (codigo),
  ADD CONSTRAINT ck_productos_codigo CHECK (codigo ~ '^[A-Z0-9_]{2,40}$');

-- Down Migration
ALTER TABLE productos
  DROP CONSTRAINT ck_productos_codigo,
  DROP CONSTRAINT uq_productos_codigo,
  DROP COLUMN fotos,
  DROP COLUMN linea,
  DROP COLUMN codigo;
