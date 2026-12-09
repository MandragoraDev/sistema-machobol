-- Up Migration
-- Mensajes que el asistente no entendió (la confianza de la intención quedó bajo el umbral: nlu_fallback). Los
-- registra el servidor de acciones por la API interna en el momento en que ocurren, con las intenciones que el modelo
-- consideró más probables. Sirven para reentrenar el NLU con frases reales (docs/REENTRENAMIENTO_NLU.md) y para medir
-- cuántos mensajes no se entienden (npm run indicadores).
CREATE TABLE mensajes_no_entendidos (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cliente_id   INTEGER      NOT NULL REFERENCES clientes (id),
  texto        TEXT         NOT NULL,
  -- [{ "intencion": "consultar_parques", "confianza": 0.31 }, …]: hasta 3, de la más probable a la menos.
  intenciones  JSONB        NOT NULL DEFAULT '[]',
  -- Formulario activo cuando no se entendió (formulario_cotizacion, formulario_confirmar_pedido), o NULL.
  formulario   VARCHAR(60),
  creado_en    TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT ck_mensajes_no_entendidos_texto CHECK (length(btrim(texto)) > 0),
  CONSTRAINT ck_mensajes_no_entendidos_intenciones CHECK (jsonb_typeof(intenciones) = 'array')
);

CREATE INDEX ix_mensajes_no_entendidos_creado_en ON mensajes_no_entendidos (creado_en);

-- Como el resto de las tablas: la API pública de Supabase no la ve (ver 1793620807000_proteger-api-de-supabase).
ALTER TABLE mensajes_no_entendidos ENABLE ROW LEVEL SECURITY;

-- Down Migration
DROP TABLE mensajes_no_entendidos;
