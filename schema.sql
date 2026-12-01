-- =====================================================================
-- Esquema base de Tienda Pyme (SQLite).
--
-- Este archivo conserva la estructura original de usuarios, categorías,
-- productos y ventas para permitir la apertura de bases existentes.
-- Al iniciar el servidor, initializeDatabase() en server.js aplica
-- migraciones aditivas que incorporan clientes, pedidos, configuración,
-- movimientos de stock, revocación de tokens y los importes/impuestos de
-- ventas y sus detalles. No reemplaza ni elimina datos históricos.
--
-- Los precios guardados en detalle_ventas son snapshots históricos.
-- La vista inicial de este archivo es reemplazada por la vista extendida
-- durante la inicialización de las migraciones.
-- =====================================================================

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------
-- USUARIOS (vendedores / administradores)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS usuarios (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre         TEXT    NOT NULL,
    email          TEXT    NOT NULL UNIQUE,
    password_hash  TEXT    NOT NULL,
    rol            TEXT    NOT NULL DEFAULT 'vendedor'
                           CHECK (rol IN ('admin', 'vendedor')),
    activo         INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
    creado_en      TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- ---------------------------------------------------------------------
-- CATEGORIAS
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS categorias (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre      TEXT NOT NULL UNIQUE,
    descripcion TEXT
);

-- ---------------------------------------------------------------------
-- PRODUCTOS
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS productos (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    categoria_id    INTEGER NOT NULL
                    REFERENCES categorias(id)
                    ON UPDATE CASCADE ON DELETE RESTRICT,
    sku             TEXT    NOT NULL UNIQUE,
    nombre          TEXT    NOT NULL,
    descripcion     TEXT,
    precio_unitario NUMERIC(10,2) NOT NULL CHECK (precio_unitario >= 0),
    stock           INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
    stock_minimo    INTEGER NOT NULL DEFAULT 0 CHECK (stock_minimo >= 0),
    activo          INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1))
);

CREATE INDEX IF NOT EXISTS idx_productos_categoria ON productos(categoria_id);

-- ---------------------------------------------------------------------
-- VENTAS (cabecera)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ventas (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    usuario_id INTEGER NOT NULL
               REFERENCES usuarios(id)
               ON UPDATE CASCADE ON DELETE RESTRICT,
    fecha      TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_ventas_usuario ON ventas(usuario_id);
CREATE INDEX IF NOT EXISTS idx_ventas_fecha   ON ventas(fecha);

-- ---------------------------------------------------------------------
-- DETALLE_VENTAS (líneas de cada venta)
-- Clave primaria compuesta: un producto aparece una sola vez por venta.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS detalle_ventas (
    venta_id        INTEGER NOT NULL
                    REFERENCES ventas(id)
                    ON UPDATE CASCADE ON DELETE CASCADE,
    producto_id     INTEGER NOT NULL
                    REFERENCES productos(id)
                    ON UPDATE CASCADE ON DELETE RESTRICT,
    cantidad        INTEGER NOT NULL CHECK (cantidad > 0),
    precio_unitario NUMERIC(10,2) NOT NULL CHECK (precio_unitario >= 0), -- precio histórico
    PRIMARY KEY (venta_id, producto_id)
);

CREATE INDEX IF NOT EXISTS idx_detalle_producto ON detalle_ventas(producto_id);

-- ---------------------------------------------------------------------
-- VISTA: totales calculados (no duplicamos datos derivados)
-- ---------------------------------------------------------------------
CREATE VIEW IF NOT EXISTS v_ventas_totales AS
SELECT v.id                                        AS venta_id,
       v.usuario_id,
       v.fecha,
       COALESCE(SUM(d.cantidad * d.precio_unitario), 0) AS total
FROM ventas v
LEFT JOIN detalle_ventas d ON d.venta_id = v.id
GROUP BY v.id;
