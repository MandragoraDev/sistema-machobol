-- ====================================================================================================
-- MACHOBOL: creación completa de la base de datos en Supabase (SQL Editor)
--
-- Ejecutar UNA sola vez, sobre un proyecto vacío. Todo corre en una transacción: si algo falla, no queda nada a medias.
-- Generado el 2026-11-25 a partir de backend/src/db/migrations y del seed; actualizado el 2026-12-28 (18 migraciones).
-- No editar a mano: los cambios futuros se hacen con una migración nueva y `npm run db:migrate`.
--
-- Después de ejecutarlo, falta solo el usuario Administrador: lo crea `npm run db:seed` con los datos del .env
-- (ADMIN_EMAIL y ADMIN_PASSWORD), porque la contraseña se guarda hasheada con bcrypt.
-- ====================================================================================================

BEGIN;

-- ====================================================================================================
-- Registro de migraciones (tabla de node-pg-migrate): así `npm run db:migrate` no vuelve a aplicarlas
-- ====================================================================================================

CREATE TABLE public.pgmigrations (
  id     SERIAL PRIMARY KEY,
  name   varchar(255) NOT NULL,
  run_on timestamp NOT NULL
);

-- ====================================================================================================
-- Migración 1793620800000_tipos-y-funciones
-- ====================================================================================================

-- Tipos enumerados compartidos por varias tablas.
CREATE TYPE rol_usuario       AS ENUM ('ADMIN', 'VENTAS', 'TALLER');
CREATE TYPE tipo_porton       AS ENUM ('CORREDIZO', 'BATIENTE');
CREATE TYPE modo_precio       AS ENUM ('POR_M2', 'FIJO');
CREATE TYPE tipo_adicional    AS ENUM ('ACCESORIO', 'RECARGO');
CREATE TYPE tipo_movimiento   AS ENUM ('INGRESO', 'SALIDA', 'AJUSTE');
CREATE TYPE canal_pedido      AS ENUM ('WHATSAPP', 'PANEL');
CREATE TYPE estado_pago       AS ENUM ('PENDIENTE', 'CONFIRMADO', 'EXPIRADO', 'FALLIDO', 'REVISION');
CREATE TYPE direccion_mensaje AS ENUM ('IN', 'OUT');

-- Mantiene la columna actualizado_en en cada UPDATE.
CREATE FUNCTION fn_set_actualizado_en() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.actualizado_en := now();
  RETURN NEW;
END;
$$;

INSERT INTO public.pgmigrations (name, run_on) VALUES ('1793620800000_tipos-y-funciones', now());

-- ====================================================================================================
-- Migración 1793620801000_seguridad-y-clientes
-- ====================================================================================================

-- Convenciones de todo el esquema:
--   * Claves INTEGER (no BIGINT), porque node-postgres devuelve BIGINT como string.
--   * Todos los montos están en bolivianos (Bs), NUMERIC(12,2). El sistema no maneja otras monedas.

-- Personal interno con acceso al panel (RBAC).
CREATE TABLE usuarios (
  id              INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre          VARCHAR(120) NOT NULL,
  email           VARCHAR(160) NOT NULL,
  password_hash   VARCHAR(100) NOT NULL,
  rol             rol_usuario  NOT NULL,
  activo          BOOLEAN      NOT NULL DEFAULT true,
  creado_en       TIMESTAMPTZ  NOT NULL DEFAULT now(),
  actualizado_en  TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT uq_usuarios_email UNIQUE (email),
  CONSTRAINT ck_usuarios_email_minusculas CHECK (email = lower(email))
);

CREATE TRIGGER trg_usuarios_actualizado_en BEFORE UPDATE ON usuarios
  FOR EACH ROW EXECUTE FUNCTION fn_set_actualizado_en();

-- Clientes que escriben por WhatsApp. wa_id es el número E.164 sin "+", tal como lo envía Meta.
CREATE TABLE clientes (
  id              INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  wa_id           VARCHAR(15)  NOT NULL,
  nombre          VARCHAR(120),
  ci_nit          VARCHAR(20),
  direccion       TEXT,
  creado_en       TIMESTAMPTZ  NOT NULL DEFAULT now(),
  actualizado_en  TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT uq_clientes_wa_id UNIQUE (wa_id),
  CONSTRAINT ck_clientes_wa_id_formato CHECK (wa_id ~ '^[0-9]{8,15}$')
);

CREATE TRIGGER trg_clientes_actualizado_en BEFORE UPDATE ON clientes
  FOR EACH ROW EXECUTE FUNCTION fn_set_actualizado_en();

INSERT INTO public.pgmigrations (name, run_on) VALUES ('1793620801000_seguridad-y-clientes', now());

-- ====================================================================================================
-- Migración 1793620802000_catalogo-e-inventario
-- ====================================================================================================

CREATE TABLE categorias_producto (
  id              INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre          VARCHAR(80)  NOT NULL,
  descripcion     TEXT,
  activo          BOOLEAN      NOT NULL DEFAULT true,
  creado_en       TIMESTAMPTZ  NOT NULL DEFAULT now(),
  actualizado_en  TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT uq_categorias_producto_nombre UNIQUE (nombre)
);

CREATE TRIGGER trg_categorias_producto_actualizado_en BEFORE UPDATE ON categorias_producto
  FOR EACH ROW EXECUTE FUNCTION fn_set_actualizado_en();

-- Stock de madera, guardado solo en m². Las trocas (pulgadas × pies) se convierten al registrar el ingreso.
CREATE TABLE inventario_madera (
  id               INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  especie          VARCHAR(80)   NOT NULL,
  espesor_pulg     NUMERIC(5,2)  NOT NULL,
  stock_actual_m2  NUMERIC(12,4) NOT NULL DEFAULT 0,
  stock_minimo_m2  NUMERIC(12,4) NOT NULL DEFAULT 0,
  activo           BOOLEAN       NOT NULL DEFAULT true,
  creado_en        TIMESTAMPTZ   NOT NULL DEFAULT now(),
  actualizado_en   TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CONSTRAINT uq_inventario_madera_especie_espesor UNIQUE (especie, espesor_pulg),
  CONSTRAINT ck_inventario_madera_espesor CHECK (espesor_pulg > 0),
  -- Última defensa del descuento ACID: el stock nunca puede quedar negativo.
  CONSTRAINT ck_inventario_madera_stock_no_negativo CHECK (stock_actual_m2 >= 0),
  CONSTRAINT ck_inventario_madera_minimo CHECK (stock_minimo_m2 >= 0)
);

CREATE TRIGGER trg_inventario_madera_actualizado_en BEFORE UPDATE ON inventario_madera
  FOR EACH ROW EXECUTE FUNCTION fn_set_actualizado_en();

-- Portones: precio en Bs por m² (cotizador paramétrico). Parques infantiles: precio fijo de catálogo en Bs.
CREATE TABLE productos (
  id              INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  categoria_id    INTEGER       NOT NULL REFERENCES categorias_producto (id),
  nombre          VARCHAR(120)  NOT NULL,
  descripcion     TEXT,
  tipo_porton     tipo_porton,
  modo_precio     modo_precio   NOT NULL,
  precio_m2       NUMERIC(12,2),
  precio_fijo     NUMERIC(12,2),
  -- Consumo de madera: área × factor_consumo × (1 + merma_pct / 100).
  madera_id       INTEGER       REFERENCES inventario_madera (id),
  factor_consumo  NUMERIC(6,3)  NOT NULL DEFAULT 1,
  merma_pct       NUMERIC(5,2)  NOT NULL DEFAULT 10,
  activo          BOOLEAN       NOT NULL DEFAULT true,
  creado_en       TIMESTAMPTZ   NOT NULL DEFAULT now(),
  actualizado_en  TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CONSTRAINT uq_productos_nombre UNIQUE (nombre),
  CONSTRAINT ck_productos_modo_precio CHECK (
    (modo_precio = 'POR_M2'
      AND tipo_porton IS NOT NULL
      AND precio_m2 IS NOT NULL AND precio_m2 > 0
      AND precio_fijo IS NULL)
    OR
    (modo_precio = 'FIJO'
      AND tipo_porton IS NULL
      AND precio_fijo IS NOT NULL AND precio_fijo > 0
      AND precio_m2 IS NULL)
  ),
  CONSTRAINT ck_productos_factor_consumo CHECK (factor_consumo > 0),
  CONSTRAINT ck_productos_merma CHECK (merma_pct BETWEEN 0 AND 100)
);

CREATE INDEX ix_productos_categoria ON productos (categoria_id);

CREATE TRIGGER trg_productos_actualizado_en BEFORE UPDATE ON productos
  FOR EACH ROW EXECUTE FUNCTION fn_set_actualizado_en();

-- Adicionales que se suman al subtotal antes del redondeo:
--   ACCESORIO: componente del portón (motor, puerta de ingreso).
--   RECARGO: cargo del servicio (p. ej. transporte/viáticos fuera de la ciudad).
CREATE TABLE accesorios (
  id                      INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo                  VARCHAR(40)    NOT NULL,
  nombre                  VARCHAR(120)   NOT NULL,
  tipo_adicional          tipo_adicional NOT NULL DEFAULT 'ACCESORIO',
  precio                  NUMERIC(12,2)  NOT NULL,
  -- NULL = compatible con ambos tipos de portón.
  tipo_porton_compatible  tipo_porton,
  activo                  BOOLEAN        NOT NULL DEFAULT true,
  creado_en               TIMESTAMPTZ    NOT NULL DEFAULT now(),
  actualizado_en          TIMESTAMPTZ    NOT NULL DEFAULT now(),
  CONSTRAINT uq_accesorios_codigo UNIQUE (codigo),
  CONSTRAINT ck_accesorios_precio CHECK (precio >= 0),
  CONSTRAINT ck_accesorios_recargo_sin_tipo_porton CHECK (
    tipo_adicional = 'ACCESORIO' OR tipo_porton_compatible IS NULL
  )
);

CREATE TRIGGER trg_accesorios_actualizado_en BEFORE UPDATE ON accesorios
  FOR EACH ROW EXECUTE FUNCTION fn_set_actualizado_en();

INSERT INTO public.pgmigrations (name, run_on) VALUES ('1793620802000_catalogo-e-inventario', now());

-- ====================================================================================================
-- Migración 1793620803000_pedidos-y-produccion
-- ====================================================================================================

-- Estado comercial del pedido (COTIZADO, PENDIENTE_PAGO, EN_PRODUCCION, ...).
CREATE TABLE estados_pedido (
  id              INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo          VARCHAR(30)  NOT NULL,
  nombre          VARCHAR(60)  NOT NULL,
  descripcion     TEXT,
  creado_en       TIMESTAMPTZ  NOT NULL DEFAULT now(),
  actualizado_en  TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT uq_estados_pedido_codigo UNIQUE (codigo)
);

CREATE TRIGGER trg_estados_pedido_actualizado_en BEFORE UPDATE ON estados_pedido
  FOR EACH ROW EXECUTE FUNCTION fn_set_actualizado_en();

-- Las 11 fases de producción, de "Aserradero" (1) a "Instalación" (11).
CREATE TABLE fases_produccion (
  id              INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  orden           SMALLINT     NOT NULL,
  nombre          VARCHAR(80)  NOT NULL,
  descripcion     TEXT,
  creado_en       TIMESTAMPTZ  NOT NULL DEFAULT now(),
  actualizado_en  TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT uq_fases_produccion_orden UNIQUE (orden),
  CONSTRAINT uq_fases_produccion_nombre UNIQUE (nombre),
  CONSTRAINT ck_fases_produccion_orden CHECK (orden BETWEEN 1 AND 11)
);

CREATE TRIGGER trg_fases_produccion_actualizado_en BEFORE UPDATE ON fases_produccion
  FOR EACH ROW EXECUTE FUNCTION fn_set_actualizado_en();

-- Un pedido nace como cotización y avanza por estados y fases. Montos en Bs, congelados al cotizar.
CREATE TABLE pedidos (
  id                   INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo               VARCHAR(20)   NOT NULL,
  cliente_id           INTEGER       NOT NULL REFERENCES clientes (id),
  producto_id          INTEGER       NOT NULL REFERENCES productos (id),
  -- Medidas: solo para productos cotizados por m². El área la calcula la propia BD.
  alto_m               NUMERIC(5,2),
  ancho_m              NUMERIC(5,2),
  area_m2              NUMERIC(10,4) GENERATED ALWAYS AS (alto_m * ancho_m) STORED,
  precio_m2_aplicado   NUMERIC(12,2),
  subtotal_base        NUMERIC(12,2) NOT NULL,
  -- Suma de accesorios y recargos (pedido_accesorios).
  total_adicionales    NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_exacto         NUMERIC(12,2) NOT NULL,
  total_final          NUMERIC(12,2) NOT NULL,
  -- Madera que se descontará cuando se confirme el pago.
  madera_id            INTEGER       REFERENCES inventario_madera (id),
  madera_requerida_m2  NUMERIC(12,4) NOT NULL DEFAULT 0,
  estado_id            INTEGER       NOT NULL REFERENCES estados_pedido (id),
  fase_actual_id       INTEGER       REFERENCES fases_produccion (id),
  canal                canal_pedido  NOT NULL,
  -- NULL cuando el pedido lo generó el asistente de WhatsApp.
  creado_por           INTEGER       REFERENCES usuarios (id),
  observaciones        TEXT,
  creado_en            TIMESTAMPTZ   NOT NULL DEFAULT now(),
  actualizado_en       TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CONSTRAINT uq_pedidos_codigo UNIQUE (codigo),
  CONSTRAINT ck_pedidos_medidas_completas CHECK (num_nulls(alto_m, ancho_m, precio_m2_aplicado) IN (0, 3)),
  CONSTRAINT ck_pedidos_medidas_positivas CHECK (alto_m > 0 AND ancho_m > 0 AND precio_m2_aplicado > 0),
  CONSTRAINT ck_pedidos_montos_no_negativos CHECK (subtotal_base >= 0 AND total_adicionales >= 0 AND total_final >= 0),
  CONSTRAINT ck_pedidos_total_exacto CHECK (total_exacto = subtotal_base + total_adicionales),
  -- Regla de negocio: un portón cotizado por m² se redondea al múltiplo de 100 Bs más cercano (empate hacia arriba).
  CONSTRAINT ck_pedidos_redondeo_100 CHECK (
    precio_m2_aplicado IS NULL OR total_final = round(total_exacto / 100) * 100
  ),
  CONSTRAINT ck_pedidos_madera CHECK (
    madera_requerida_m2 >= 0 AND (madera_requerida_m2 = 0 OR madera_id IS NOT NULL)
  )
);

CREATE INDEX ix_pedidos_cliente ON pedidos (cliente_id);
CREATE INDEX ix_pedidos_estado ON pedidos (estado_id);
CREATE INDEX ix_pedidos_fase_actual ON pedidos (fase_actual_id) WHERE fase_actual_id IS NOT NULL;

CREATE TRIGGER trg_pedidos_actualizado_en BEFORE UPDATE ON pedidos
  FOR EACH ROW EXECUTE FUNCTION fn_set_actualizado_en();

-- Accesorios y recargos del pedido, con su precio congelado al cotizar.
CREATE TABLE pedido_accesorios (
  pedido_id        INTEGER       NOT NULL REFERENCES pedidos (id) ON DELETE CASCADE,
  accesorio_id     INTEGER       NOT NULL REFERENCES accesorios (id),
  precio_aplicado  NUMERIC(12,2) NOT NULL,
  creado_en        TIMESTAMPTZ   NOT NULL DEFAULT now(),
  PRIMARY KEY (pedido_id, accesorio_id),
  CONSTRAINT ck_pedido_accesorios_precio CHECK (precio_aplicado >= 0)
);

-- Bitácora de solo inserción: cada paso de un pedido por las fases del Kanban.
CREATE TABLE historial_fases (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pedido_id    INTEGER      NOT NULL REFERENCES pedidos (id),
  fase_id      INTEGER      NOT NULL REFERENCES fases_produccion (id),
  -- NULL cuando el cambio es automático (p. ej. pago confirmado → fase 1).
  usuario_id   INTEGER      REFERENCES usuarios (id),
  observacion  TEXT,
  creado_en    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX ix_historial_fases_pedido ON historial_fases (pedido_id, creado_en);

INSERT INTO public.pgmigrations (name, run_on) VALUES ('1793620803000_pedidos-y-produccion', now());

-- ====================================================================================================
-- Migración 1793620804000_movimientos-pagos-mensajes
-- ====================================================================================================

-- Kardex de madera (solo inserción). cantidad_m2 lleva signo: positivo entra, negativo sale.
CREATE TABLE movimientos_inventario (
  id                   INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  madera_id            INTEGER          NOT NULL REFERENCES inventario_madera (id),
  tipo                 tipo_movimiento  NOT NULL,
  cantidad_m2          NUMERIC(12,4)    NOT NULL,
  stock_resultante_m2  NUMERIC(12,4)    NOT NULL,
  -- Medidas originales de la troca (solo en INGRESO), como trazabilidad.
  piezas               INTEGER,
  ancho_pulg           NUMERIC(6,2),
  largo_pies           NUMERIC(6,2),
  pedido_id            INTEGER          REFERENCES pedidos (id),
  usuario_id           INTEGER          REFERENCES usuarios (id),
  motivo               TEXT,
  creado_en            TIMESTAMPTZ      NOT NULL DEFAULT now(),
  CONSTRAINT ck_movimientos_signo CHECK (
    (tipo = 'INGRESO' AND cantidad_m2 > 0)
    OR (tipo = 'SALIDA' AND cantidad_m2 < 0)
    OR (tipo = 'AJUSTE' AND cantidad_m2 <> 0)
  ),
  CONSTRAINT ck_movimientos_stock_resultante CHECK (stock_resultante_m2 >= 0),
  CONSTRAINT ck_movimientos_troca_completa CHECK (
    (tipo = 'INGRESO') = (piezas IS NOT NULL AND ancho_pulg IS NOT NULL AND largo_pies IS NOT NULL)
  ),
  CONSTRAINT ck_movimientos_troca_positiva CHECK (piezas > 0 AND ancho_pulg > 0 AND largo_pies > 0),
  CONSTRAINT ck_movimientos_salida_con_pedido CHECK (tipo <> 'SALIDA' OR pedido_id IS NOT NULL),
  CONSTRAINT ck_movimientos_ajuste_con_motivo CHECK (
    tipo <> 'AJUSTE' OR (motivo IS NOT NULL AND length(btrim(motivo)) > 0)
  )
);

CREATE INDEX ix_movimientos_madera ON movimientos_inventario (madera_id, creado_en DESC);
-- Red de seguridad ACID: un pedido descuenta madera una sola vez.
CREATE UNIQUE INDEX ux_movimientos_salida_por_pedido ON movimientos_inventario (pedido_id) WHERE tipo = 'SALIDA';

-- Cobros QR en Bs. Se exige el pago total: el servicio de pagos cobra siempre el total_final del pedido.
CREATE TABLE pagos_qr (
  id              INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pedido_id       INTEGER       NOT NULL REFERENCES pedidos (id),
  transaccion_id  VARCHAR(64)   NOT NULL,
  monto           NUMERIC(12,2) NOT NULL,
  estado          estado_pago   NOT NULL DEFAULT 'PENDIENTE',
  qr_payload      TEXT,
  expira_en       TIMESTAMPTZ   NOT NULL,
  confirmado_en   TIMESTAMPTZ,
  creado_en       TIMESTAMPTZ   NOT NULL DEFAULT now(),
  actualizado_en  TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CONSTRAINT uq_pagos_qr_transaccion UNIQUE (transaccion_id),
  CONSTRAINT ck_pagos_qr_monto CHECK (monto > 0)
);

CREATE INDEX ix_pagos_qr_pedido ON pagos_qr (pedido_id);
-- Un pedido no puede tener dos pagos confirmados.
CREATE UNIQUE INDEX ux_pagos_qr_confirmado_por_pedido ON pagos_qr (pedido_id) WHERE estado = 'CONFIRMADO';

CREATE TRIGGER trg_pagos_qr_actualizado_en BEFORE UPDATE ON pagos_qr
  FOR EACH ROW EXECUTE FUNCTION fn_set_actualizado_en();

-- Auditoría de la conversación y deduplicación de webhooks reenviados por Meta.
CREATE TABLE mensajes_whatsapp (
  id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- NULL solo en salientes cuyo envío falló antes de que Meta asignara un id.
  wa_message_id  VARCHAR(128),
  cliente_id     INTEGER            NOT NULL REFERENCES clientes (id),
  direccion      direccion_mensaje  NOT NULL,
  contenido      JSONB              NOT NULL,
  creado_en      TIMESTAMPTZ        NOT NULL DEFAULT now(),
  CONSTRAINT uq_mensajes_whatsapp_wa_message_id UNIQUE (wa_message_id),
  CONSTRAINT ck_mensajes_entrantes_con_id CHECK (direccion = 'OUT' OR wa_message_id IS NOT NULL)
);

CREATE INDEX ix_mensajes_whatsapp_cliente ON mensajes_whatsapp (cliente_id, creado_en);

INSERT INTO public.pgmigrations (name, run_on) VALUES ('1793620804000_movimientos-pagos-mensajes', now());

-- ====================================================================================================
-- Migración 1793620805000_cobro-exacto-y-precios-por-madera
-- ====================================================================================================

-- 1. Cobro exacto (decisión del 2026-11-06): el total ya no se redondea a múltiplos de 100 Bs.
--    Se cobra el monto exacto, con centavos si los hay.
ALTER TABLE pedidos DROP CONSTRAINT ck_pedidos_redondeo_100;

-- Las cotizaciones aún sin pagar pasan al monto exacto, y sus QR pendientes vencen (cobraban el monto anterior).
-- Los pedidos ya pagados conservan el total que efectivamente se cobró.
UPDATE pagos_qr SET estado = 'EXPIRADO'
WHERE estado = 'PENDIENTE'
  AND pedido_id IN (SELECT id FROM pedidos WHERE total_final <> total_exacto);

UPDATE pedidos SET total_final = total_exacto
WHERE total_final <> total_exacto
  AND estado_id IN (SELECT id FROM estados_pedido WHERE codigo IN ('COTIZADO', 'PENDIENTE_PAGO'));

-- 2. El precio por m² depende del tipo de portón Y de la madera que elige el cliente.
CREATE TABLE precios_porton (
  producto_id     INTEGER        NOT NULL REFERENCES productos (id),
  madera_id       INTEGER        NOT NULL REFERENCES inventario_madera (id),
  precio_m2       NUMERIC(12,2)  NOT NULL,
  creado_en       TIMESTAMPTZ    NOT NULL DEFAULT now(),
  actualizado_en  TIMESTAMPTZ    NOT NULL DEFAULT now(),
  PRIMARY KEY (producto_id, madera_id),
  CONSTRAINT ck_precios_porton_precio CHECK (precio_m2 > 0)
);

CREATE INDEX ix_precios_porton_madera ON precios_porton (madera_id);

CREATE TRIGGER trg_precios_porton_actualizado_en BEFORE UPDATE ON precios_porton
  FOR EACH ROW EXECUTE FUNCTION fn_set_actualizado_en();

-- Los precios vigentes (uno por producto, para la madera fija del producto) pasan a la tabla nueva.
INSERT INTO precios_porton (producto_id, madera_id, precio_m2)
SELECT id, madera_id, precio_m2
FROM productos
WHERE modo_precio = 'POR_M2' AND madera_id IS NOT NULL AND precio_m2 IS NOT NULL;

-- El producto ya no tiene precio ni madera propios: los define precios_porton.
ALTER TABLE productos DROP CONSTRAINT ck_productos_modo_precio;
ALTER TABLE productos DROP COLUMN precio_m2, DROP COLUMN madera_id;
ALTER TABLE productos ADD CONSTRAINT ck_productos_modo_precio CHECK (
  (modo_precio = 'POR_M2' AND tipo_porton IS NOT NULL AND precio_fijo IS NULL)
  OR
  (modo_precio = 'FIJO' AND tipo_porton IS NULL AND precio_fijo IS NOT NULL AND precio_fijo > 0)
);

INSERT INTO public.pgmigrations (name, run_on) VALUES ('1793620805000_cobro-exacto-y-precios-por-madera', now());

-- ====================================================================================================
-- Migración 1793620806000_logistica-y-trazabilidad
-- ====================================================================================================

-- 1. Estado operativo: tras la fase 10 (control de calidad y despacho) el pedido sale "en ruta" hacia la
--    instalación (fase 11), y al cerrarla queda entregado e instalado.
INSERT INTO estados_pedido (codigo, nombre, descripcion)
VALUES ('EN_RUTA', 'En ruta / instalación', 'Despachado del taller; en camino o en instalación (fase 11).')
ON CONFLICT (codigo) DO NOTHING;

UPDATE estados_pedido
SET nombre = 'Entregado / instalado', descripcion = 'Fase 11 (instalación) completada.'
WHERE codigo = 'ENTREGADO';

-- 2. Calendario logístico: fecha en que se instalará el portón.
ALTER TABLE pedidos ADD COLUMN fecha_instalacion DATE;
CREATE INDEX ix_pedidos_fecha_instalacion ON pedidos (fecha_instalacion) WHERE fecha_instalacion IS NOT NULL;

-- 3. Trazabilidad: historial inmutable de cada cambio de estado o de fase de un pedido.
CREATE TABLE historial_pedido (
  id                  INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pedido_id           INTEGER      NOT NULL REFERENCES pedidos (id),
  estado_anterior_id  INTEGER      REFERENCES estados_pedido (id),
  estado_nuevo_id     INTEGER      NOT NULL REFERENCES estados_pedido (id),
  fase_anterior_id    INTEGER      REFERENCES fases_produccion (id),
  fase_nueva_id       INTEGER      REFERENCES fases_produccion (id),
  -- NULL cuando el cambio lo hizo el sistema (p. ej. el pago confirmado por la pasarela).
  usuario_id          INTEGER      REFERENCES usuarios (id),
  motivo              TEXT,
  -- clock_timestamp(): la hora exacta del cambio, no la del inicio de la transacción.
  creado_en           TIMESTAMPTZ  NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX ix_historial_pedido_pedido ON historial_pedido (pedido_id, id);

-- Inmutable: ni la API ni nadie con acceso a la BD puede corregir o borrar lo que ya pasó.
CREATE FUNCTION fn_historial_pedido_inmutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'El historial de pedidos es inmutable: no se puede %.',
    CASE TG_OP WHEN 'UPDATE' THEN 'modificar un registro' ELSE 'borrar un registro' END
    USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER trg_historial_pedido_inmutable BEFORE UPDATE OR DELETE ON historial_pedido
  FOR EACH ROW EXECUTE FUNCTION fn_historial_pedido_inmutable();

-- Cada alta de pedido y cada cambio de estado o fase queda registrado, venga del código que venga.
-- Quién lo hizo y por qué llegan en variables de la transacción (set_config('machobol.usuario_id' / 'machobol.motivo')).
CREATE FUNCTION fn_registrar_historial_pedido() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.estado_id IS NOT DISTINCT FROM OLD.estado_id
     AND NEW.fase_actual_id IS NOT DISTINCT FROM OLD.fase_actual_id THEN
    RETURN NEW;
  END IF;
  INSERT INTO historial_pedido (pedido_id, estado_anterior_id, estado_nuevo_id, fase_anterior_id, fase_nueva_id, usuario_id, motivo)
  VALUES (
    NEW.id,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.estado_id END,
    NEW.estado_id,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.fase_actual_id END,
    NEW.fase_actual_id,
    NULLIF(current_setting('machobol.usuario_id', true), '')::int,
    NULLIF(current_setting('machobol.motivo', true), '')
  );
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_pedidos_historial AFTER INSERT OR UPDATE OF estado_id, fase_actual_id ON pedidos
  FOR EACH ROW EXECUTE FUNCTION fn_registrar_historial_pedido();

-- Lo que ya registraba historial_fases pasa a la tabla nueva…
INSERT INTO historial_pedido (pedido_id, estado_nuevo_id, fase_nueva_id, usuario_id, motivo, creado_en)
SELECT h.pedido_id, (SELECT id FROM estados_pedido WHERE codigo = 'EN_PRODUCCION'), h.fase_id, h.usuario_id, h.observacion, h.creado_en
FROM historial_fases h
ORDER BY h.id;

-- …y los pedidos sin ningún registro reciben uno con su estado actual, para que todos tengan trazabilidad.
INSERT INTO historial_pedido (pedido_id, estado_nuevo_id, fase_nueva_id, motivo)
SELECT p.id, p.estado_id, p.fase_actual_id, 'Estado vigente al activar la trazabilidad'
FROM pedidos p
WHERE NOT EXISTS (SELECT 1 FROM historial_pedido h WHERE h.pedido_id = p.id)
ORDER BY p.id;

DROP TABLE historial_fases;

INSERT INTO public.pgmigrations (name, run_on) VALUES ('1793620806000_logistica-y-trazabilidad', now());

-- ====================================================================================================
-- Migración 1793620807000_proteger-api-de-supabase
-- ====================================================================================================

-- Supabase publica el esquema `public` por su API REST (PostgREST) a los roles `anon` y `authenticated`, que se
-- usan con la publishable key, una clave pensada para ir en el navegador. Este sistema no usa esa API: el backend
-- se conecta directo a PostgreSQL. Sin este bloqueo, cualquiera con la URL del proyecto y esa clave podría leer o
-- modificar las tablas (usuarios, clientes, pagos...).
--
-- 1) RLS activado en todas las tablas y sin políticas: `anon` y `authenticated` no ven ni tocan ninguna fila.
--    El dueño de las tablas (el rol con el que se conecta el backend) no está sujeto a RLS, así que la aplicación
--    funciona igual, también en el PostgreSQL local.
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END
$$;

-- 2) Además se quitan los permisos de esos roles, también para las tablas que se creen en el futuro.
--    Solo en Supabase: en un PostgreSQL común esos roles no existen y este bloque no hace nada.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
  END IF;
END
$$;

INSERT INTO public.pgmigrations (name, run_on) VALUES ('1793620807000_proteger-api-de-supabase', now());

-- ====================================================================================================
-- Migración 1793620808000_venta-con-reunion-y-anticipo
-- ====================================================================================================

-- Sprint 6 (decisión del 2026-11-25): el bot no cobra. Cotiza un precio referencial y agenda una reunión con un asesor;
-- el precio final y los pagos se acuerdan en persona, y la fabricación empieza con un anticipo (50 %, editable).

-- 1. Estados de la venta. PENDIENTE_PAGO (esperaba el QR de la pasarela) deja de usarse; se conserva porque el
--    historial inmutable lo menciona.
INSERT INTO estados_pedido (codigo, nombre, descripcion) VALUES
  ('REUNION_SOLICITADA', 'Reunión solicitada', 'El cliente aceptó la cotización y pidió una reunión con un asesor.'),
  ('REUNION_AGENDADA', 'Reunión agendada', 'El asesor fijó la reunión para acordar el precio final y los pagos.')
ON CONFLICT (codigo) DO NOTHING;
UPDATE estados_pedido SET descripcion = 'Ya no se usa: esperaba el pago del QR de la pasarela (hasta el Sprint 5).'
WHERE codigo = 'PENDIENTE_PAGO';
UPDATE estados_pedido SET descripcion = 'Anticipo recibido, pero sin madera suficiente para iniciar la producción.'
WHERE codigo = 'REVISION_STOCK';

-- Los pedidos que esperaban el QR vuelven a cotizados (el trigger lo deja en el historial con este motivo).
SELECT set_config('machobol.usuario_id', '', true),
       set_config('machobol.motivo', 'Cambio del proceso de venta: el cobro QR se reemplaza por la reunión con un asesor', true);
UPDATE pedidos SET estado_id = (SELECT id FROM estados_pedido WHERE codigo = 'COTIZADO')
WHERE estado_id = (SELECT id FROM estados_pedido WHERE codigo = 'PENDIENTE_PAGO');
SELECT set_config('machobol.motivo', '', true);

-- 2. Pagos registrados a mano por el Admin (reemplazan a pagos_qr). Un pago no se borra ni se edita: se anula.
CREATE TYPE metodo_pago AS ENUM ('QR', 'EFECTIVO', 'TRANSFERENCIA', 'CHEQUE');

CREATE TABLE pagos (
  id                INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pedido_id         INTEGER       NOT NULL REFERENCES pedidos (id),
  monto             NUMERIC(12,2) NOT NULL,
  metodo            metodo_pago   NOT NULL,
  -- Número de cheque, de transacción o de comprobante.
  referencia        VARCHAR(80),
  observacion       TEXT,
  -- NULL en los pagos que llegaron por la pasarela QR (hasta el Sprint 5).
  registrado_por    INTEGER       REFERENCES usuarios (id),
  anulado_en        TIMESTAMPTZ,
  anulado_por       INTEGER       REFERENCES usuarios (id),
  motivo_anulacion  TEXT,
  creado_en         TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CONSTRAINT ck_pagos_monto CHECK (monto > 0),
  CONSTRAINT ck_pagos_anulacion_completa CHECK (
    (anulado_en IS NULL AND anulado_por IS NULL AND motivo_anulacion IS NULL)
    OR (anulado_en IS NOT NULL AND motivo_anulacion IS NOT NULL AND length(btrim(motivo_anulacion)) > 0)
  )
);

CREATE INDEX ix_pagos_pedido ON pagos (pedido_id);
CREATE INDEX ix_pagos_creado_en ON pagos (creado_en) WHERE anulado_en IS NULL;

CREATE FUNCTION fn_pagos_solo_anulacion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Un pago no se borra: se anula con un motivo.' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.anulado_en IS NOT NULL
     OR (NEW.pedido_id, NEW.monto, NEW.metodo, NEW.referencia, NEW.observacion, NEW.registrado_por, NEW.creado_en)
        IS DISTINCT FROM
        (OLD.pedido_id, OLD.monto, OLD.metodo, OLD.referencia, OLD.observacion, OLD.registrado_por, OLD.creado_en) THEN
    RAISE EXCEPTION 'Un pago registrado no se modifica: solo se puede anular, una vez.' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_pagos_solo_anulacion BEFORE UPDATE OR DELETE ON pagos
  FOR EACH ROW EXECUTE FUNCTION fn_pagos_solo_anulacion();

-- El dinero que ya entró por la pasarela pasa a la tabla nueva; los QR pendientes, vencidos o fallidos no eran pagos.
INSERT INTO pagos (pedido_id, monto, metodo, referencia, observacion, creado_en)
SELECT pedido_id, monto, 'QR', transaccion_id, 'Pago por la pasarela QR (hasta el Sprint 5)', COALESCE(confirmado_en, actualizado_en)
FROM pagos_qr
WHERE estado IN ('CONFIRMADO', 'REVISION')
ORDER BY id;

DROP TABLE pagos_qr;
DROP TYPE estado_pago;

-- 3. Datos del negocio que responde el bot y número del encargado que recibe los avisos (una sola fila, la carga el seed).
CREATE TABLE configuracion_negocio (
  id                  SMALLINT      PRIMARY KEY DEFAULT 1,
  ciudad              VARCHAR(80)   NOT NULL,
  direccion           TEXT          NOT NULL,
  maps_url            VARCHAR(300),
  horarios            TEXT          NOT NULL,
  formas_pago         TEXT          NOT NULL,
  tiempo_fabricacion  TEXT          NOT NULL,
  cobertura           TEXT          NOT NULL,
  -- Porcentaje del precio acordado que debe estar pagado para iniciar la producción.
  anticipo_pct        NUMERIC(5,2)  NOT NULL DEFAULT 50,
  -- WhatsApp del encargado (solo dígitos, con código de país) que recibe los avisos de madera y de reuniones.
  whatsapp_avisos     VARCHAR(15),
  actualizado_por     INTEGER       REFERENCES usuarios (id),
  creado_en           TIMESTAMPTZ   NOT NULL DEFAULT now(),
  actualizado_en      TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CONSTRAINT ck_configuracion_negocio_unica CHECK (id = 1),
  CONSTRAINT ck_configuracion_negocio_anticipo CHECK (anticipo_pct > 0 AND anticipo_pct <= 100),
  CONSTRAINT ck_configuracion_negocio_whatsapp CHECK (whatsapp_avisos ~ '^[0-9]{8,15}$')
);

CREATE TRIGGER trg_configuracion_negocio_actualizado_en BEFORE UPDATE ON configuracion_negocio
  FOR EACH ROW EXECUTE FUNCTION fn_set_actualizado_en();

-- 4. Pedido: reunión con el asesor y traslado. total_final pasa a ser el precio final acordado (nace igual al referencial).
ALTER TABLE pedidos
  ADD COLUMN fecha_reunion        TIMESTAMPTZ,
  ADD COLUMN preferencia_reunion  TEXT,
  -- Instalación a 45 minutos o más de la ciudad: el adicional por el traslado se acuerda en la reunión.
  ADD COLUMN fuera_ciudad         BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX ix_pedidos_fecha_reunion ON pedidos (fecha_reunion) WHERE fecha_reunion IS NOT NULL;

UPDATE pedidos p SET fuera_ciudad = true
WHERE EXISTS (
  SELECT 1 FROM pedido_accesorios pa JOIN accesorios a ON a.id = pa.accesorio_id
  WHERE pa.pedido_id = p.id AND a.codigo = 'TRANSPORTE_VIATICOS'
);

-- 5. El recargo fijo de 150 Bs por transporte se retira (las cotizaciones anteriores lo conservan).
UPDATE accesorios SET activo = false WHERE codigo = 'TRANSPORTE_VIATICOS';

-- 6. El historial registra también los cambios del precio acordado, con su motivo.
ALTER TABLE historial_pedido
  ADD COLUMN total_anterior  NUMERIC(12,2),
  ADD COLUMN total_nuevo     NUMERIC(12,2);

CREATE OR REPLACE FUNCTION fn_registrar_historial_pedido() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  cambio_total boolean := false;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    cambio_total := NEW.total_final IS DISTINCT FROM OLD.total_final;
    IF NEW.estado_id IS NOT DISTINCT FROM OLD.estado_id
       AND NEW.fase_actual_id IS NOT DISTINCT FROM OLD.fase_actual_id
       AND NOT cambio_total THEN
      RETURN NEW;
    END IF;
  END IF;
  INSERT INTO historial_pedido (pedido_id, estado_anterior_id, estado_nuevo_id, fase_anterior_id, fase_nueva_id,
                                total_anterior, total_nuevo, usuario_id, motivo)
  VALUES (
    NEW.id,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.estado_id END,
    NEW.estado_id,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.fase_actual_id END,
    NEW.fase_actual_id,
    CASE WHEN cambio_total THEN OLD.total_final END,
    CASE WHEN cambio_total THEN NEW.total_final END,
    NULLIF(current_setting('machobol.usuario_id', true), '')::int,
    NULLIF(current_setting('machobol.motivo', true), '')
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER trg_pedidos_historial ON pedidos;
CREATE TRIGGER trg_pedidos_historial AFTER INSERT OR UPDATE OF estado_id, fase_actual_id, total_final ON pedidos
  FOR EACH ROW EXECUTE FUNCTION fn_registrar_historial_pedido();

-- 7. Las tablas nuevas, protegidas como las demás frente a la API pública de Supabase (ver 1793620807000).
ALTER TABLE pagos ENABLE ROW LEVEL SECURITY;
ALTER TABLE configuracion_negocio ENABLE ROW LEVEL SECURITY;

INSERT INTO public.pgmigrations (name, run_on) VALUES ('1793620808000_venta-con-reunion-y-anticipo', now());

-- ====================================================================================================
-- Migración 1793620809000_catalogo-de-parques
-- ====================================================================================================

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

INSERT INTO public.pgmigrations (name, run_on) VALUES ('1793620809000_catalogo-de-parques', now());

-- ====================================================================================================
-- Migración 1793620810000_registro-de-no-entendidos
-- ====================================================================================================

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

INSERT INTO public.pgmigrations (name, run_on) VALUES ('1793620810000_registro-de-no-entendidos', now());

-- ====================================================================================================
-- Migración 1793620811000_fotos-de-parques
-- ====================================================================================================

-- Solo actualiza las fotos de dos parques que ya existen; en una base nueva no cambia nada (los carga el seed, abajo).
INSERT INTO public.pgmigrations (name, run_on) VALUES ('1793620811000_fotos-de-parques', now());

-- ====================================================================================================
-- Migración 1793620812000_cotizacion-de-portones-por-ventas
-- ====================================================================================================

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

INSERT INTO public.pgmigrations (name, run_on) VALUES ('1793620812000_cotizacion-de-portones-por-ventas', now());

-- ====================================================================================================
-- Migración 1793620813000_materiales-y-disenos-de-portones
-- ====================================================================================================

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

INSERT INTO public.pgmigrations (name, run_on) VALUES ('1793620813000_materiales-y-disenos-de-portones', now());

-- ====================================================================================================
-- Migración 1793620814000_porton-elevadizo-y-propuesta-de-ventas
-- ====================================================================================================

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

INSERT INTO public.pgmigrations (name, run_on) VALUES ('1793620814000_porton-elevadizo-y-propuesta-de-ventas', now());

-- ====================================================================================================
-- Migración 1793620815000_accesorios-sin-precio-fijo
-- ====================================================================================================

-- Accesorios sin precio fijo (pedido del dueño, 2026-12-27). El precio del motor, de la puerta peatonal y de los demás
-- accesorios varía, así que no hay un precio de catálogo: Ventas los marca en su propuesta (salen en la proforma y en
-- la ficha del pedido) y su costo lo incluye en el precio que cotiza.

-- 1. El precio del accesorio pasa a ser opcional: NULL = sin precio fijo, el cotizador no lo suma. Se borran los de hoy.
ALTER TABLE accesorios ALTER COLUMN precio DROP NOT NULL;
UPDATE accesorios SET precio = NULL WHERE tipo_adicional = 'ACCESORIO';

-- 2. En el pedido, un accesorio sin precio fijo se guarda sin precio. Los pedidos anteriores conservan el que se congeló.
ALTER TABLE pedido_accesorios ALTER COLUMN precio_aplicado DROP NOT NULL;

INSERT INTO public.pgmigrations (name, run_on) VALUES ('1793620815000_accesorios-sin-precio-fijo', now());

-- ====================================================================================================
-- Migración 1793620816000_quitar-diseno-horizontal-de-aluminio
-- ====================================================================================================

-- El dueño retira el diseño corredizo «Horizontal de aluminio», cuya foto tenía el logo de AluMad (2026-12-28).
-- Quedan 5 diseños: 2 corredizos, 2 batientes y 1 elevadizo. Un pedido que lo hubiera elegido queda como «Otro diseño».
UPDATE pedidos SET diseno_id = NULL
WHERE diseno_id = (SELECT id FROM disenos_porton WHERE codigo = 'CORREDIZO_HORIZONTAL_ALUMINIO');
DELETE FROM disenos_porton WHERE codigo = 'CORREDIZO_HORIZONTAL_ALUMINIO';

INSERT INTO public.pgmigrations (name, run_on) VALUES ('1793620816000_quitar-diseno-horizontal-de-aluminio', now());

-- ====================================================================================================
-- Migración 1793620817000_inventario-de-parques
-- ====================================================================================================

-- Inventario de parques (pedido del dueño, 2026-12-28): cuántos parques de cada modelo hay. Es interno: el asistente no
-- lo muestra y el pedido sigue igual. El personal registra los que llegan y los que salen; la venta descuenta uno sola,
-- al iniciar la producción del pedido (el mismo momento en que un portón descuenta su madera).

-- 1. Unidades en stock de cada modelo. Solo los parques las llevan: los portones se cotizan por m².
ALTER TABLE productos
  ADD COLUMN stock_unidades INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT ck_productos_stock_unidades CHECK (stock_unidades >= 0 AND (modo_precio = 'FIJO' OR stock_unidades = 0));

-- 2. Movimientos: INGRESO (llegaron) o SALIDA (se fueron, o los vendió un pedido), con el stock que quedó.
CREATE TABLE movimientos_parque (
  id                INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  producto_id       INTEGER          NOT NULL REFERENCES productos (id),
  tipo              tipo_movimiento  NOT NULL,
  cantidad          INTEGER          NOT NULL,
  stock_resultante  INTEGER          NOT NULL,
  pedido_id         INTEGER          REFERENCES pedidos (id),
  usuario_id        INTEGER          REFERENCES usuarios (id),
  motivo            TEXT,
  creado_en         TIMESTAMPTZ      NOT NULL DEFAULT now(),
  CONSTRAINT ck_movimientos_parque_signo CHECK (
    (tipo = 'INGRESO' AND cantidad > 0) OR (tipo = 'SALIDA' AND cantidad < 0)
  ),
  CONSTRAINT ck_movimientos_parque_stock CHECK (stock_resultante >= 0)
);

CREATE INDEX ix_movimientos_parque_creado ON movimientos_parque (creado_en DESC, id DESC);
-- Un pedido descuenta su parque una sola vez.
CREATE UNIQUE INDEX ux_movimientos_parque_por_pedido ON movimientos_parque (pedido_id) WHERE pedido_id IS NOT NULL;

-- Como las demás tablas: solo el backend la lee (la API pública de Supabase no tiene permisos).
ALTER TABLE movimientos_parque ENABLE ROW LEVEL SECURITY;

INSERT INTO public.pgmigrations (name, run_on) VALUES ('1793620817000_inventario-de-parques', now());

-- ====================================================================================================
-- Datos base del sistema (equivalente a `npm run db:seed`, sin el usuario Administrador)
-- ====================================================================================================

INSERT INTO categorias_producto (nombre, descripcion) VALUES
  ('Portones', 'Portones de madera cotizados por m².'),
  ('Parques infantiles', 'Parques infantiles con precio fijo de catálogo.')
ON CONFLICT (nombre) DO NOTHING;

-- Madera de ejemplo (stock 0): el stock se carga desde el panel, registrando una troca en Inventario.
INSERT INTO inventario_madera (especie, espesor_pulg, stock_minimo_m2) VALUES ('Cedro', 1, 20)
ON CONFLICT (especie, espesor_pulg) DO NOTHING;

INSERT INTO productos (categoria_id, nombre, tipo_porton, modo_precio)
SELECT c.id, v.nombre, v.tipo::tipo_porton, 'POR_M2'
FROM categorias_producto c, (VALUES
  ('Portón Corredizo', 'CORREDIZO'),
  ('Portón Batiente', 'BATIENTE'),
  ('Portón Elevadizo de Paneles', 'ELEVADIZO')
) AS v(nombre, tipo)
WHERE c.nombre = 'Portones'
ON CONFLICT (nombre) DO NOTHING;

-- Precios aprobados para Cedro 1″ (Bs/m²); los de otras maderas, y los del elevadizo, los fija el Admin en el panel.
INSERT INTO precios_porton (producto_id, madera_id, precio_m2)
SELECT p.id, m.id, v.precio
FROM (VALUES
  ('Portón Corredizo', 2470),
  ('Portón Batiente', 2500)
) AS v(nombre, precio)
JOIN productos p ON p.nombre = v.nombre
JOIN inventario_madera m ON m.especie = 'Cedro' AND m.espesor_pulg = 1
ON CONFLICT (producto_id, madera_id) DO NOTHING;

-- Parques infantiles: precio fijo de catálogo (lista de precios de gerencia, 2026-12-02). Las fotos están en
-- frontend/public/parques. Los parques con accesorios de fibra y los miradores los cotiza un asesor.
INSERT INTO productos (categoria_id, codigo, nombre, linea, descripcion, modo_precio, precio_fijo, fotos)
SELECT c.id, v.codigo, v.nombre, v.linea, v.descripcion, 'FIJO', v.precio, v.fotos
FROM categorias_producto c, (VALUES
  ('MINI_KINDER', 'Parque Mini Kinder', 'Gama Kinder', NULL, 8000, ARRAY['parques/mini-kinder-1.jpg', 'parques/mini-kinder-2.jpg', 'parques/mini-kinder-3.jpg']),
  ('KINDER_ESPECIAL', 'Parque Kinder Especial', 'Gama Kinder', NULL, 15000, ARRAY['parques/kinder-especial-1.jpg', 'parques/kinder-especial-2.jpg', 'parques/kinder-especial-3.jpg']),
  ('KINDER_MEDIANO', 'Parque Kinder Mediano', 'Gama Kinder', NULL, 25000, ARRAY['parques/kinder-mediano-1.jpg', 'parques/kinder-mediano-2.jpg']),
  ('KINDER_GRANDE', 'Parque Kinder Grande', 'Gama Kinder', NULL, 45000, ARRAY['parques/kinder-grande-1.jpg', 'parques/kinder-grande-2.jpg', 'parques/kinder-grande-3.jpg']),
  ('ESTANDAR_MEDIANO', 'Parque Estándar Mediano', 'Estándar / Especial', NULL, 20000, ARRAY['parques/estandar-mediano-1.jpg', 'parques/estandar-mediano-2.jpg', 'parques/estandar-mediano-3.jpg']),
  ('ESTANDAR_GRANDE', 'Parque Estándar Grande', 'Estándar / Especial', NULL, 28000, ARRAY['parques/estandar-grande-1.jpg', 'parques/estandar-grande-2.jpg', 'parques/estandar-grande-3.jpg']),
  ('ESPECIAL_MEDIANO', 'Parque Especial Mediano', 'Estándar / Especial', NULL, 22000, ARRAY['parques/especial-mediano-1.jpg', 'parques/especial-mediano-2.jpg', 'parques/especial-mediano-3.jpg']),
  ('MUNICIPAL_MEDIANO', 'Parque Municipal Mediano', 'Parques municipales', 'Con resbalines de plancha.', 58000, ARRAY['parques/municipal-mediano-1.jpg', 'parques/municipal-mediano-2.jpg', 'parques/municipal-mediano-3.jpg'])
) AS v(codigo, nombre, linea, descripcion, precio, fotos)
WHERE c.nombre = 'Parques infantiles'
ON CONFLICT (nombre) DO NOTHING;

-- Accesorios sin precio fijo (2026-12-27): su precio varía, así que Ventas lo incluye en el precio que cotiza.
INSERT INTO accesorios (codigo, nombre, tipo_adicional, tipo_porton_compatible)
SELECT codigo, nombre, tipo::tipo_adicional, compatible::tipo_porton FROM (VALUES
  ('MOTOR_CORREDIZO', 'Motor para portón corredizo', 'ACCESORIO', 'CORREDIZO'),
  ('MOTOR_BATIENTE', 'Motor para portón batiente', 'ACCESORIO', 'BATIENTE'),
  ('PUERTA_INGRESO', 'Puerta de ingreso peatonal', 'ACCESORIO', NULL)
) AS v(codigo, nombre, tipo, compatible)
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO estados_pedido (codigo, nombre, descripcion) VALUES
  ('COTIZACION_SOLICITADA', 'Cotización solicitada', 'El cliente pidió por WhatsApp la cotización de un portón; Ventas la revisa y le envía la proforma con el precio.'),
  ('COTIZADO', 'Cotizado', 'Cotización enviada al cliente, con precio de Ventas o del catálogo.'),
  ('REUNION_SOLICITADA', 'Reunión solicitada', 'El cliente aceptó la cotización y pidió una reunión con un asesor.'),
  ('REUNION_AGENDADA', 'Reunión agendada', 'El asesor fijó la reunión para acordar el precio final y los pagos.'),
  ('EN_PRODUCCION', 'En producción', 'Anticipo recibido y madera descontada; avanza por las fases 1 a 10.'),
  ('EN_RUTA', 'En ruta / instalación', 'Despachado del taller; en camino o en instalación (fase 11).'),
  ('ENTREGADO', 'Entregado / instalado', 'Fase 11 (instalación) completada.'),
  ('CANCELADO', 'Cancelado', 'Pedido anulado.'),
  ('REVISION_STOCK', 'Revisión de stock', 'Anticipo recibido, pero sin madera suficiente para iniciar la producción.')
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO fases_produccion (orden, nombre) VALUES
  (1, 'Aserradero'),
  (2, 'Secado'),
  (3, 'Cepillado'),
  (4, 'Corte y dimensionado'),
  (5, 'Armado de estructura'),
  (6, 'Lijado'),
  (7, 'Tratamiento / inmunizado'),
  (8, 'Acabado (barniz / pintura)'),
  (9, 'Montaje de herrajes y accesorios'),
  (10, 'Control de calidad y despacho'),
  (11, 'Instalación')
ON CONFLICT (orden) DO NOTHING;

-- Datos del negocio que responde el bot (el Admin los edita en Configuración) y anticipo para iniciar la producción.
INSERT INTO configuracion_negocio (id, ciudad, direccion, maps_url, horarios, formas_pago, tiempo_fabricacion, cobertura, anticipo_pct)
VALUES (1, 'Santa Cruz de la Sierra', '4to anillo y calle Las Anguilas, a una cuadra de la radial 19', 'https://maps.app.goo.gl/ygjFbw5tswdSbFnv9', 'De 7:30 a 21:00', 'QR, efectivo, transferencia y cheque', 'De 3 semanas a 1 mes por portón', 'Instalamos a nivel nacional. Si el lugar queda a 45 minutos o más de la ciudad, el traslado tiene un costo adicional que se acuerda con el asesor.', 50)
ON CONFLICT (id) DO NOTHING;

COMMIT;
