-- Up Migration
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

-- Down Migration
DROP TABLE movimientos_parque;
ALTER TABLE productos DROP CONSTRAINT ck_productos_stock_unidades, DROP COLUMN stock_unidades;
