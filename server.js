'use strict';

// Sistema Web de Gestión para Pymes — Express + SQLite.
// La base existente se conserva y se amplía mediante migraciones idempotentes.

const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const Database = require('better-sqlite3');
const { HttpError, calcularImportes, validarItems, validarTransicionPedido, validarRangoFechas, roundMoney } = require('./lib/domain');
const { hashPassword, verifyPassword, signToken, verifyToken } = require('./lib/security');

function loadEnv(file = path.join(__dirname, '.env')) {
  if (!fs.existsSync(file)) return;
  const content = fs.readFileSync(file, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const index = trimmed.indexOf('=');
    if (index < 1) continue;
    const key = trimmed.slice(0, index).trim();
    let value = trimmed.slice(index + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

function hasColumn(db, table, column) {
  return db.prepare(`PRAGMA table_info(${table})`).all().some((row) => row.name === column);
}

function addColumnIfMissing(db, table, column, definition) {
  if (!hasColumn(db, table, column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

function tableExists(db, table) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table));
}

function backupBeforeMigration(db, dbPath) {
  const hasCore = tableExists(db, 'usuarios') && tableExists(db, 'productos');
  if (!hasCore) return null;
  const requiredTables = ['clientes', 'pedidos', 'pedido_items', 'configuracion', 'movimientos_stock', 'tokens_revocados'];
  const needsMigration = requiredTables.some((table) => !tableExists(db, table))
    || !hasColumn(db, 'ventas', 'metodo_pago')
    || !hasColumn(db, 'ventas', 'total')
    || !hasColumn(db, 'detalle_ventas', 'subtotal');
  if (!needsMigration || !fs.existsSync(dbPath) || fs.statSync(dbPath).size === 0) return null;

  // El checkpoint incorpora WAL/SHM al archivo principal antes de copiarlo.
  db.pragma('wal_checkpoint(TRUNCATE)');
  const backupDir = path.join(__dirname, 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDir, `tienda-antes-migracion-${stamp}.db`);
  fs.copyFileSync(dbPath, backupPath);
  console.log(`Respaldo previo a migración: ${backupPath}`);
  return backupPath;
}

function initializeDatabase(db) {
  db.pragma('foreign_keys = ON');
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');
  db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));

  // Tablas nuevas: se crean antes de agregar la referencia opcional desde ventas.
  db.exec(`
    CREATE TABLE IF NOT EXISTS configuracion (
      clave TEXT PRIMARY KEY,
      valor TEXT NOT NULL,
      actualizado_en TEXT NOT NULL DEFAULT (datetime('now'))
    );
    INSERT OR IGNORE INTO configuracion (clave, valor) VALUES ('iva_porcentaje', '21');
    INSERT OR IGNORE INTO configuracion (clave, valor) VALUES ('iva_incluido', '0');

    CREATE TABLE IF NOT EXISTS clientes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      apellido TEXT NOT NULL DEFAULT '',
      dni TEXT UNIQUE,
      cuit TEXT UNIQUE,
      email TEXT,
      telefono TEXT,
      eliminado_en TEXT,
      creado_en TEXT NOT NULL DEFAULT (datetime('now')),
      actualizado_en TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS pedidos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cliente_id INTEGER NOT NULL REFERENCES clientes(id) ON DELETE RESTRICT,
      usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
      estado TEXT NOT NULL DEFAULT 'PENDIENTE'
        CHECK (estado IN ('PENDIENTE','CONFIRMADO','EN_PREPARACION','COMPLETADO','CANCELADO')),
      stock_descontado INTEGER NOT NULL DEFAULT 0 CHECK (stock_descontado IN (0,1)),
      iva_porcentaje INTEGER NOT NULL DEFAULT 21,
      subtotal REAL NOT NULL DEFAULT 0,
      iva REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL DEFAULT 0,
      creado_en TEXT NOT NULL DEFAULT (datetime('now')),
      actualizado_en TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS pedido_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pedido_id INTEGER NOT NULL REFERENCES pedidos(id) ON DELETE CASCADE,
      producto_id INTEGER NOT NULL REFERENCES productos(id) ON DELETE RESTRICT,
      sku_snapshot TEXT NOT NULL,
      nombre_snapshot TEXT NOT NULL,
      cantidad INTEGER NOT NULL CHECK (cantidad > 0),
      precio_unitario REAL NOT NULL CHECK (precio_unitario >= 0),
      subtotal REAL NOT NULL DEFAULT 0,
      iva REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS movimientos_stock (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      producto_id INTEGER NOT NULL REFERENCES productos(id) ON DELETE RESTRICT,
      delta INTEGER NOT NULL,
      motivo TEXT NOT NULL CHECK (motivo IN ('VENTA','PEDIDO_CONFIRMADO','PEDIDO_CANCELADO','AJUSTE_MANUAL')),
      referencia_id INTEGER,
      usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
      creado_en TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS tokens_revocados (
      jti TEXT PRIMARY KEY,
      expira_en INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_clientes_nombre ON clientes(nombre, apellido);
    CREATE INDEX IF NOT EXISTS idx_pedidos_fecha ON pedidos(creado_en);
    CREATE INDEX IF NOT EXISTS idx_pedidos_cliente ON pedidos(cliente_id);
    CREATE INDEX IF NOT EXISTS idx_pedido_items_producto ON pedido_items(producto_id);
    CREATE INDEX IF NOT EXISTS idx_movimientos_producto ON movimientos_stock(producto_id);
  `);

  // Migración aditiva de las tablas originales. No elimina ni reconstruye datos existentes.
  const ventasYaTeniaTotal = hasColumn(db, 'ventas', 'total');
  addColumnIfMissing(db, 'ventas', 'metodo_pago', "TEXT NOT NULL DEFAULT 'EFECTIVO'");
  addColumnIfMissing(db, 'ventas', 'iva_porcentaje', 'INTEGER NOT NULL DEFAULT 21');
  addColumnIfMissing(db, 'ventas', 'subtotal', 'REAL NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'ventas', 'iva', 'REAL NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'ventas', 'total', 'REAL NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'ventas', 'cliente_id', 'INTEGER REFERENCES clientes(id) ON DELETE RESTRICT');
  addColumnIfMissing(db, 'detalle_ventas', 'subtotal', 'REAL NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'detalle_ventas', 'iva', 'REAL NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'detalle_ventas', 'total', 'REAL NOT NULL DEFAULT 0');
  if (!ventasYaTeniaTotal) db.prepare('UPDATE ventas SET iva_porcentaje = 0 WHERE iva = 0').run();

  // Completa los totales de las ventas históricas sin cambiar los importes que ya tenían.
  db.exec(`
    UPDATE detalle_ventas
       SET subtotal = CASE WHEN subtotal = 0 THEN ROUND(cantidad * precio_unitario, 2) ELSE subtotal END,
           total = CASE WHEN total = 0 THEN ROUND(cantidad * precio_unitario, 2) ELSE total END
     WHERE subtotal = 0 OR total = 0;
    UPDATE ventas
       SET subtotal = (SELECT COALESCE(SUM(d.subtotal), 0) FROM detalle_ventas d WHERE d.venta_id = ventas.id),
           total = (SELECT COALESCE(SUM(d.total), 0) FROM detalle_ventas d WHERE d.venta_id = ventas.id)
     WHERE subtotal = 0 AND total = 0;
    DROP VIEW IF EXISTS v_ventas_totales;
    CREATE VIEW v_ventas_totales AS
      SELECT v.id AS venta_id, v.usuario_id, v.fecha,
             COALESCE(v.total, SUM(d.cantidad * d.precio_unitario), 0) AS total,
             COALESCE(v.subtotal, SUM(d.subtotal), 0) AS subtotal,
             COALESCE(v.iva, SUM(d.iva), 0) AS iva,
             v.metodo_pago, v.cliente_id
        FROM ventas v LEFT JOIN detalle_ventas d ON d.venta_id = v.id
       GROUP BY v.id;
  `);

  // Normaliza roles heredados a minúsculas, respetando la restricción original.
  db.prepare("UPDATE usuarios SET rol = lower(rol) WHERE rol IN ('ADMIN','VENDEDOR')").run();
}

function createApp({ db, jwtSecret = process.env.JWT_SECRET, jwtExpiresIn = process.env.JWT_EXPIRES_IN || '8h' }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.get('/', (req, res) => res.redirect('/login.html'));
  app.use(express.static(path.join(__dirname, 'public')));

  const selectUser = db.prepare('SELECT id, nombre, email, rol, activo FROM usuarios WHERE id = ? AND activo = 1');
  const getConfig = db.prepare('SELECT valor FROM configuracion WHERE clave = ?');
  const setConfig = db.prepare(`INSERT INTO configuracion (clave, valor, actualizado_en)
    VALUES (?, ?, datetime('now')) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor, actualizado_en = datetime('now')`);

  function autenticar(req, res, next) {
    try {
      const [scheme, token] = String(req.headers.authorization || '').split(' ');
      if (scheme !== 'Bearer' || !token) throw new HttpError(401, 'Debés iniciar sesión para continuar');
      const payload = verifyToken(token, jwtSecret);
      const revoked = db.prepare('SELECT 1 FROM tokens_revocados WHERE jti = ? AND expira_en > ?').get(payload.jti, Math.floor(Date.now() / 1000));
      if (revoked) throw new HttpError(401, 'La sesión fue cerrada. Iniciá sesión nuevamente');
      const user = selectUser.get(Number(payload.sub));
      if (!user) throw new HttpError(401, 'La cuenta no está activa o no existe');
      req.usuario = user;
      req.tokenPayload = payload;
      next();
    } catch (error) {
      next(error instanceof HttpError ? error : new HttpError(401, 'La sesión venció o no es válida. Volvé a iniciar sesión'));
    }
  }

  const autorizar = (...roles) => (req, res, next) => {
    if (!req.usuario || !roles.includes(req.usuario.rol)) return next(new HttpError(403, 'No tenés permisos para realizar esta acción'));
    next();
  };

  const admin = [autenticar, autorizar('admin')];
  const personal = [autenticar, autorizar('admin', 'vendedor')];

  const productoSql = `SELECT p.id, p.categoria_id, c.nombre AS categoria, p.sku, p.nombre,
      p.descripcion, p.precio_unitario, p.stock, p.stock_minimo, p.activo,
      (p.stock <= p.stock_minimo) AS bajo_minimo
    FROM productos p JOIN categorias c ON c.id = p.categoria_id`;

  function validarProducto(body = {}) {
    const p = {
      categoria_id: Number(body.categoria_id),
      sku: String(body.sku ?? '').trim(),
      nombre: String(body.nombre ?? '').trim(),
      descripcion: body.descripcion ? String(body.descripcion).trim() : null,
      precio_unitario: Number(body.precio_unitario),
      stock: Number(body.stock),
      stock_minimo: Number(body.stock_minimo ?? 0),
      activo: body.activo === false || body.activo === 0 ? 0 : 1,
    };
    if (!p.sku || !p.nombre) throw new HttpError(400, 'SKU y nombre son obligatorios');
    if (!Number.isSafeInteger(p.categoria_id) || !db.prepare('SELECT 1 FROM categorias WHERE id = ?').get(p.categoria_id)) throw new HttpError(400, 'Categoría inválida');
    if (!Number.isFinite(p.precio_unitario) || p.precio_unitario < 0) throw new HttpError(400, 'Precio inválido');
    if (!Number.isSafeInteger(p.stock) || p.stock < 0) throw new HttpError(400, 'Stock inválido');
    if (!Number.isSafeInteger(p.stock_minimo) || p.stock_minimo < 0) throw new HttpError(400, 'Stock mínimo inválido');
    return p;
  }

  function validarCliente(body = {}) {
    const c = {
      nombre: String(body.nombre ?? '').trim(),
      apellido: String(body.apellido ?? '').trim(),
      dni: String(body.dni ?? '').trim() || null,
      cuit: String(body.cuit ?? '').trim() || null,
      email: String(body.email ?? '').trim() || null,
      telefono: String(body.telefono ?? '').trim() || null,
    };
    if (!c.nombre) throw new HttpError(400, 'El nombre del cliente es obligatorio');
    if (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) throw new HttpError(400, 'El correo electrónico no es válido');
    return c;
  }

  function getIvaConfig() {
    const pct = Number(getConfig.get('iva_porcentaje')?.valor ?? 21);
    const included = getConfig.get('iva_incluido')?.valor === '1';
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) throw new HttpError(500, 'La configuración del IVA no es válida');
    return { porcentaje: pct, incluido: included };
  }

  function calculateItems(items, iva) {
    const lineas = [];
    let subtotal = 0;
    let ivaTotal = 0;
    let total = 0;
    for (const item of items) {
      const producto = db.prepare('SELECT id, sku, nombre, precio_unitario, stock, activo FROM productos WHERE id = ?').get(item.producto_id);
      if (!producto || !producto.activo) throw new HttpError(404, `El producto ${item.producto_id} no está disponible`);
      const importes = calcularImportes(producto.precio_unitario, item.cantidad, iva.porcentaje, iva.incluido);
      subtotal = roundMoney(subtotal + importes.subtotal);
      ivaTotal = roundMoney(ivaTotal + importes.iva);
      total = roundMoney(total + importes.total);
      lineas.push({ producto, cantidad: item.cantidad, ...importes });
    }
    return { lineas, subtotal, iva: ivaTotal, total };
  }

  function getPedido(id, usuario) {
    const pedido = db.prepare(`SELECT p.*, c.nombre || ' ' || c.apellido AS cliente,
        u.nombre AS vendedor FROM pedidos p JOIN clientes c ON c.id = p.cliente_id
        JOIN usuarios u ON u.id = p.usuario_id WHERE p.id = ?`).get(id);
    if (!pedido) throw new HttpError(404, 'Pedido no encontrado');
    if (usuario.rol !== 'admin' && pedido.usuario_id !== usuario.id) throw new HttpError(403, 'No tenés permiso para consultar este pedido');
    pedido.items = db.prepare('SELECT * FROM pedido_items WHERE pedido_id = ? ORDER BY id').all(id);
    return pedido;
  }

  // Estado y autenticación
  app.get('/api/auth/status', (req, res) => {
    const adminCount = db.prepare("SELECT COUNT(*) AS n FROM usuarios WHERE rol = 'admin' AND activo = 1").get().n;
    res.json({ needsBootstrap: adminCount === 0 });
  });

  app.post('/api/auth/bootstrap', async (req, res) => {
    const adminCount = db.prepare("SELECT COUNT(*) AS n FROM usuarios WHERE rol = 'admin' AND activo = 1").get().n;
    if (adminCount > 0) throw new HttpError(409, 'El administrador inicial ya fue creado');
    const nombre = String(req.body?.nombre ?? '').trim();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = req.body?.password;
    if (!nombre || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Ingresá nombre y correo electrónico válidos');
    const passwordHash = await hashPassword(password);
    // Revalidación después del hash para cerrar la carrera entre dos primeros registros.
    const alreadyCreated = db.prepare("SELECT 1 FROM usuarios WHERE rol = 'admin' AND activo = 1 LIMIT 1").get();
    if (alreadyCreated) throw new HttpError(409, 'El administrador inicial ya fue creado');
    const info = db.prepare("INSERT INTO usuarios (nombre, email, password_hash, rol, activo) VALUES (?, ?, ?, 'admin', 1)").run(nombre, email, passwordHash);
    res.status(201).json({ id: Number(info.lastInsertRowid), mensaje: 'Administrador creado. Ya podés iniciar sesión.' });
  });

  app.post('/api/auth/login', async (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = req.body?.password;
    if (!email || typeof password !== 'string') throw new HttpError(400, 'Correo y contraseña son obligatorios');
    const user = db.prepare('SELECT id, nombre, email, password_hash, rol, activo FROM usuarios WHERE lower(email) = lower(?)').get(email);
    if (!user || !user.activo || !(await verifyPassword(password, user.password_hash))) throw new HttpError(401, 'Correo o contraseña incorrectos');
    const signed = signToken(user, jwtSecret, jwtExpiresIn);
    res.json({ token: signed.token, usuario: { id: user.id, nombre: user.nombre, email: user.email, rol: user.rol } });
  });

  app.get('/api/auth/me', autenticar, (req, res) => res.json({ usuario: req.usuario }));

  app.post('/api/auth/logout', autenticar, (req, res) => {
    db.prepare('INSERT OR REPLACE INTO tokens_revocados (jti, expira_en) VALUES (?, ?)').run(req.tokenPayload.jti, req.tokenPayload.exp);
    res.json({ mensaje: 'Sesión cerrada correctamente' });
  });

  // Usuarios: solo Administrador puede consultar y crear cuentas.
  app.get('/api/usuarios', ...admin, (req, res) => {
    res.json(db.prepare('SELECT id, nombre, email, rol, activo, creado_en FROM usuarios ORDER BY nombre').all());
  });

  app.post('/api/usuarios', ...admin, async (req, res) => {
    const nombre = String(req.body?.nombre ?? '').trim();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = req.body?.password;
    const rol = String(req.body?.rol ?? '').toLowerCase();
    if (!nombre || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Nombre y correo válidos son obligatorios');
    if (!['admin', 'vendedor'].includes(rol)) throw new HttpError(400, 'Rol inválido');
    const passwordHash = await hashPassword(password);
    const info = db.prepare('INSERT INTO usuarios (nombre, email, password_hash, rol, activo) VALUES (?, ?, ?, ?, 1)').run(nombre, email, passwordHash, rol);
    res.status(201).json({ id: Number(info.lastInsertRowid), nombre, email, rol });
  });

  app.patch('/api/usuarios/:id/estado', ...admin, (req, res) => {
    const activo = req.body?.activo ? 1 : 0;
    if (Number(req.params.id) === req.usuario.id && !activo) throw new HttpError(400, 'No podés desactivar tu propia cuenta');
    const result = db.prepare('UPDATE usuarios SET activo = ? WHERE id = ?').run(activo, req.params.id);
    if (!result.changes) throw new HttpError(404, 'Usuario no encontrado');
    res.json({ mensaje: activo ? 'Usuario activado' : 'Usuario desactivado' });
  });

  // Categorías
  app.get('/api/categorias', ...personal, (req, res) => {
    res.json(db.prepare('SELECT id, nombre FROM categorias ORDER BY nombre').all());
  });

  // Productos: baja lógica por activo=0. Los registros nunca se borran físicamente.
  app.get('/api/productos', ...personal, (req, res) => {
    const includeInactive = req.query.incluir_inactivos === 'true' && req.usuario.rol === 'admin';
    const rows = db.prepare(productoSql + (includeInactive ? '' : ' WHERE p.activo = 1') + ' ORDER BY p.nombre').all();
    res.json(rows.map((row) => ({ ...row, activo: !!row.activo, bajo_minimo: !!row.bajo_minimo })));
  });

  app.get('/api/productos/:id', ...personal, (req, res) => {
    const row = db.prepare(productoSql + ' WHERE p.id = ?').get(req.params.id);
    if (!row || (!row.activo && req.usuario.rol !== 'admin')) throw new HttpError(404, 'Producto no encontrado');
    res.json({ ...row, activo: !!row.activo, bajo_minimo: !!row.bajo_minimo });
  });

  app.post('/api/productos', ...admin, (req, res) => {
    const p = validarProducto(req.body);
    const info = db.prepare(`INSERT INTO productos
      (categoria_id, sku, nombre, descripcion, precio_unitario, stock, stock_minimo, activo)
      VALUES (@categoria_id, @sku, @nombre, @descripcion, @precio_unitario, @stock, @stock_minimo, @activo)`).run(p);
    res.status(201).json(db.prepare(productoSql + ' WHERE p.id = ?').get(info.lastInsertRowid));
  });

  app.put('/api/productos/:id', ...admin, (req, res) => {
    const p = validarProducto(req.body);
    const result = db.prepare(`UPDATE productos SET categoria_id=@categoria_id, sku=@sku,
      nombre=@nombre, descripcion=@descripcion, precio_unitario=@precio_unitario,
      stock=@stock, stock_minimo=@stock_minimo, activo=@activo WHERE id=@id`).run({ ...p, id: Number(req.params.id) });
    if (!result.changes) throw new HttpError(404, 'Producto no encontrado');
    res.json(db.prepare(productoSql + ' WHERE p.id = ?').get(req.params.id));
  });

  app.delete('/api/productos/:id', ...admin, (req, res) => {
    const result = db.prepare('UPDATE productos SET activo = 0 WHERE id = ? AND activo = 1').run(req.params.id);
    if (!result.changes) throw new HttpError(404, 'Producto no encontrado o ya eliminado');
    res.json({ mensaje: 'Producto eliminado lógicamente. Se conserva el historial.' });
  });

  // Clientes
  app.get('/api/clientes', ...personal, (req, res) => {
    const q = String(req.query.q ?? '').trim();
    const rows = q
      ? db.prepare(`SELECT * FROM clientes WHERE eliminado_en IS NULL
          AND (lower(nombre || ' ' || apellido) LIKE lower(?) OR dni LIKE ? OR cuit LIKE ? OR email LIKE ?)
          ORDER BY nombre, apellido`).all(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`)
      : db.prepare('SELECT * FROM clientes WHERE eliminado_en IS NULL ORDER BY nombre, apellido').all();
    res.json(rows);
  });

  app.get('/api/clientes/:id', ...personal, (req, res) => {
    const row = db.prepare('SELECT * FROM clientes WHERE id = ? AND eliminado_en IS NULL').get(req.params.id);
    if (!row) throw new HttpError(404, 'Cliente no encontrado');
    res.json(row);
  });

  app.post('/api/clientes', ...personal, (req, res) => {
    const c = validarCliente(req.body);
    const info = db.prepare(`INSERT INTO clientes (nombre, apellido, dni, cuit, email, telefono)
      VALUES (@nombre, @apellido, @dni, @cuit, @email, @telefono)`).run(c);
    res.status(201).json(db.prepare('SELECT * FROM clientes WHERE id = ?').get(info.lastInsertRowid));
  });

  app.put('/api/clientes/:id', ...personal, (req, res) => {
    const c = validarCliente(req.body);
    const result = db.prepare(`UPDATE clientes SET nombre=@nombre, apellido=@apellido, dni=@dni,
      cuit=@cuit, email=@email, telefono=@telefono, actualizado_en=datetime('now')
      WHERE id=@id AND eliminado_en IS NULL`).run({ ...c, id: Number(req.params.id) });
    if (!result.changes) throw new HttpError(404, 'Cliente no encontrado');
    res.json(db.prepare('SELECT * FROM clientes WHERE id = ?').get(req.params.id));
  });

  app.delete('/api/clientes/:id', ...admin, (req, res) => {
    const result = db.prepare("UPDATE clientes SET eliminado_en=datetime('now'), actualizado_en=datetime('now') WHERE id = ? AND eliminado_en IS NULL").run(req.params.id);
    if (!result.changes) throw new HttpError(404, 'Cliente no encontrado o ya eliminado');
    res.json({ mensaje: 'Cliente eliminado lógicamente' });
  });

  // Ventas: usuario_id siempre se obtiene de la sesión, nunca del body.
  const registrarVenta = db.transaction((usuario, clienteId, metodoPago, items, iva) => {
    if (!['EFECTIVO', 'TARJETA', 'TRANSFERENCIA'].includes(metodoPago)) throw new HttpError(400, 'Método de pago inválido');
    if (clienteId !== null) {
      const customer = db.prepare('SELECT id FROM clientes WHERE id = ? AND eliminado_en IS NULL').get(clienteId);
      if (!customer) throw new HttpError(404, 'Cliente no encontrado');
    }
    const calculo = calculateItems(items, iva);
    for (const line of calculo.lineas) {
      const updated = db.prepare('UPDATE productos SET stock = stock - ? WHERE id = ? AND activo = 1 AND stock >= ?').run(line.cantidad, line.producto.id, line.cantidad);
      if (updated.changes !== 1) throw new HttpError(409, `Stock insuficiente para ${line.producto.nombre}`);
    }
    const ventaInfo = db.prepare(`INSERT INTO ventas
      (usuario_id, cliente_id, metodo_pago, iva_porcentaje, subtotal, iva, total)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(usuario.id, clienteId, metodoPago, iva.porcentaje, calculo.subtotal, calculo.iva, calculo.total);
    const ventaId = Number(ventaInfo.lastInsertRowid);
    const insDetail = db.prepare(`INSERT INTO detalle_ventas
      (venta_id, producto_id, cantidad, precio_unitario, subtotal, iva, total)
      VALUES (?, ?, ?, ?, ?, ?, ?)`);
    const insMovement = db.prepare(`INSERT INTO movimientos_stock
      (producto_id, delta, motivo, referencia_id, usuario_id) VALUES (?, ?, 'VENTA', ?, ?)`);
    for (const line of calculo.lineas) {
      insDetail.run(ventaId, line.producto.id, line.cantidad, line.producto.precio_unitario, line.subtotal, line.iva, line.total);
      insMovement.run(line.producto.id, -line.cantidad, ventaId, usuario.id);
    }
    return { venta_id: ventaId, subtotal: calculo.subtotal, iva: calculo.iva, iva_porcentaje: iva.porcentaje, total: calculo.total, metodo_pago: metodoPago, lineas: calculo.lineas.map((l) => ({ producto_id: l.producto.id, nombre: l.producto.nombre, cantidad: l.cantidad, subtotal: l.subtotal, iva: l.iva, total: l.total })) };
  });

  app.post('/api/ventas', ...personal, (req, res) => {
    const items = validarItems(req.body?.items);
    const clienteId = req.body?.cliente_id ? Number(req.body.cliente_id) : null;
    if (clienteId !== null && (!Number.isSafeInteger(clienteId) || clienteId <= 0)) throw new HttpError(400, 'Cliente inválido');
    const metodoPago = String(req.body?.metodo_pago ?? '').toUpperCase();
    const result = registrarVenta(req.usuario, clienteId, metodoPago, items, getIvaConfig());
    res.status(201).json(result);
  });

  app.get('/api/ventas', ...personal, (req, res) => {
    const { desde, hasta } = validarRangoFechas(req.query.desde, req.query.hasta);
    const where = [];
    const params = [];
    if (req.usuario.rol !== 'admin') { where.push('v.usuario_id = ?'); params.push(req.usuario.id); }
    if (desde) { where.push('date(v.fecha) >= date(?)'); params.push(desde); }
    if (hasta) { where.push('date(v.fecha) <= date(?)'); params.push(hasta); }
    const sql = `SELECT v.id AS venta_id, v.fecha, u.nombre AS vendedor, c.nombre || ' ' || COALESCE(c.apellido,'') AS cliente,
      v.metodo_pago, v.subtotal, v.iva, v.iva_porcentaje, v.total
      FROM ventas v JOIN usuarios u ON u.id=v.usuario_id LEFT JOIN clientes c ON c.id=v.cliente_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY v.id DESC LIMIT 200`;
    res.json(db.prepare(sql).all(...params));
  });

  app.get('/api/ventas/:id', ...personal, (req, res) => {
    const venta = db.prepare(`SELECT v.*, u.nombre AS vendedor, c.nombre || ' ' || COALESCE(c.apellido,'') AS cliente
      FROM ventas v JOIN usuarios u ON u.id=v.usuario_id LEFT JOIN clientes c ON c.id=v.cliente_id WHERE v.id=?`).get(req.params.id);
    if (!venta) throw new HttpError(404, 'Venta no encontrada');
    if (req.usuario.rol !== 'admin' && venta.usuario_id !== req.usuario.id) throw new HttpError(403, 'No tenés permiso para consultar esta venta');
    venta.items = db.prepare(`SELECT d.*, p.sku, p.nombre FROM detalle_ventas d JOIN productos p ON p.id=d.producto_id WHERE d.venta_id=?`).all(req.params.id);
    res.json(venta);
  });

  // Pedidos
  const crearPedido = db.transaction((usuario, clienteId, items, iva) => {
    const customer = db.prepare('SELECT id FROM clientes WHERE id=? AND eliminado_en IS NULL').get(clienteId);
    if (!customer) throw new HttpError(404, 'Cliente no encontrado');
    const calculo = calculateItems(items, iva);
    const pedidoInfo = db.prepare(`INSERT INTO pedidos (cliente_id, usuario_id, iva_porcentaje, subtotal, iva, total)
      VALUES (?, ?, ?, ?, ?, ?)`).run(clienteId, usuario.id, iva.porcentaje, calculo.subtotal, calculo.iva, calculo.total);
    const pedidoId = Number(pedidoInfo.lastInsertRowid);
    const insert = db.prepare(`INSERT INTO pedido_items (pedido_id, producto_id, sku_snapshot, nombre_snapshot,
      cantidad, precio_unitario, subtotal, iva, total) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const line of calculo.lineas) insert.run(pedidoId, line.producto.id, line.producto.sku, line.producto.nombre,
      line.cantidad, line.producto.precio_unitario, line.subtotal, line.iva, line.total);
    return pedidoId;
  });

  app.get('/api/pedidos', ...personal, (req, res) => {
    const where = req.usuario.rol === 'admin' ? '' : 'WHERE p.usuario_id = ?';
    const params = req.usuario.rol === 'admin' ? [] : [req.usuario.id];
    const rows = db.prepare(`SELECT p.id, p.estado, p.creado_en, p.subtotal, p.iva, p.total,
      c.nombre || ' ' || c.apellido AS cliente, u.nombre AS vendedor
      FROM pedidos p JOIN clientes c ON c.id=p.cliente_id JOIN usuarios u ON u.id=p.usuario_id
      ${where} ORDER BY p.id DESC LIMIT 200`).all(...params);
    res.json(rows);
  });

  app.get('/api/pedidos/:id', ...personal, (req, res) => res.json(getPedido(Number(req.params.id), req.usuario)));

  app.post('/api/pedidos', ...personal, (req, res) => {
    const clienteId = Number(req.body?.cliente_id);
    if (!Number.isSafeInteger(clienteId) || clienteId <= 0) throw new HttpError(400, 'Seleccioná un cliente');
    const items = validarItems(req.body?.items);
    const pedidoId = crearPedido(req.usuario, clienteId, items, getIvaConfig());
    res.status(201).json(getPedido(pedidoId, req.usuario));
  });

  app.patch('/api/pedidos/:id/estado', ...personal, (req, res) => {
    const nextState = String(req.body?.estado ?? '').toUpperCase();
    const operation = db.transaction(() => {
      const pedido = db.prepare('SELECT * FROM pedidos WHERE id=?').get(req.params.id);
      if (!pedido) throw new HttpError(404, 'Pedido no encontrado');
      if (req.usuario.rol !== 'admin' && pedido.usuario_id !== req.usuario.id) throw new HttpError(403, 'No tenés permiso para modificar este pedido');
      if (!validarTransicionPedido(pedido.estado, nextState)) throw new HttpError(409, `No se permite cambiar de ${pedido.estado} a ${nextState}`);
      if (req.usuario.rol !== 'admin' && ['CONFIRMADO', 'EN_PREPARACION'].includes(pedido.estado) && nextState === 'CANCELADO') {
        throw new HttpError(403, 'Solo el Administrador puede cancelar un pedido confirmado o en preparación');
      }
      const items = db.prepare('SELECT * FROM pedido_items WHERE pedido_id=?').all(pedido.id);
      if (nextState === 'CONFIRMADO' && !pedido.stock_descontado) {
        for (const item of items) {
          const update = db.prepare('UPDATE productos SET stock=stock-? WHERE id=? AND activo=1 AND stock>=?').run(item.cantidad, item.producto_id, item.cantidad);
          if (update.changes !== 1) throw new HttpError(409, `Stock insuficiente para ${item.nombre_snapshot}`);
          db.prepare(`INSERT INTO movimientos_stock (producto_id, delta, motivo, referencia_id, usuario_id)
            VALUES (?, ?, 'PEDIDO_CONFIRMADO', ?, ?)`).run(item.producto_id, -item.cantidad, pedido.id, req.usuario.id);
        }
        db.prepare('UPDATE pedidos SET stock_descontado=1 WHERE id=?').run(pedido.id);
      }
      if (nextState === 'CANCELADO' && pedido.stock_descontado) {
        for (const item of items) {
          db.prepare('UPDATE productos SET stock=stock+? WHERE id=?').run(item.cantidad, item.producto_id);
          db.prepare(`INSERT INTO movimientos_stock (producto_id, delta, motivo, referencia_id, usuario_id)
            VALUES (?, ?, 'PEDIDO_CANCELADO', ?, ?)`).run(item.producto_id, item.cantidad, pedido.id, req.usuario.id);
        }
        db.prepare('UPDATE pedidos SET stock_descontado=0 WHERE id=?').run(pedido.id);
      }
      db.prepare("UPDATE pedidos SET estado=?, actualizado_en=datetime('now') WHERE id=?").run(nextState, pedido.id);
    });
    operation();
    res.json(getPedido(Number(req.params.id), req.usuario));
  });

  // Reportes exclusivos del Administrador.
  app.get('/api/reportes/ventas', ...admin, (req, res) => {
    const { desde, hasta } = validarRangoFechas(req.query.desde, req.query.hasta);
    const where = [];
    const params = [];
    if (desde) { where.push('date(fecha) >= date(?)'); params.push(desde); }
    if (hasta) { where.push('date(fecha) <= date(?)'); params.push(hasta); }
    const condition = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const resumen = db.prepare(`SELECT COUNT(*) AS operaciones, ROUND(COALESCE(SUM(subtotal),0),2) AS subtotal,
      ROUND(COALESCE(SUM(iva),0),2) AS iva, ROUND(COALESCE(SUM(total),0),2) AS total
      FROM ventas ${condition}`).get(...params);
    const pagos = db.prepare(`SELECT metodo_pago, COUNT(*) AS operaciones, ROUND(SUM(total),2) AS total
      FROM ventas ${condition} GROUP BY metodo_pago ORDER BY total DESC`).all(...params);
    res.json({ ...resumen, pagos, desde, hasta });
  });

  app.get('/api/reportes/productos-mas-vendidos', ...admin, (req, res) => {
    const { desde, hasta } = validarRangoFechas(req.query.desde, req.query.hasta);
    const where = [];
    const params = [];
    if (desde) { where.push('date(v.fecha) >= date(?)'); params.push(desde); }
    if (hasta) { where.push('date(v.fecha) <= date(?)'); params.push(hasta); }
    const condition = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = db.prepare(`SELECT d.producto_id, p.sku, p.nombre, SUM(d.cantidad) AS unidades,
      ROUND(SUM(CASE WHEN d.total > 0 THEN d.total ELSE d.cantidad*d.precio_unitario END),2) AS facturacion
      FROM detalle_ventas d JOIN ventas v ON v.id=d.venta_id JOIN productos p ON p.id=d.producto_id
      ${condition} GROUP BY d.producto_id, p.sku, p.nombre ORDER BY unidades DESC, facturacion DESC LIMIT 50`).all(...params);
    res.json(rows);
  });

  app.get('/api/reportes/inventario', ...admin, (req, res) => {
    const rows = db.prepare(`SELECT p.id, p.sku, p.nombre, c.nombre AS categoria, p.precio_unitario,
      p.stock, p.stock_minimo, CASE WHEN p.stock <= p.stock_minimo THEN 1 ELSE 0 END AS bajo_minimo
      FROM productos p JOIN categorias c ON c.id=p.categoria_id WHERE p.activo=1 ORDER BY bajo_minimo DESC, p.nombre`).all();
    res.json(rows);
  });

  app.get('/api/configuracion/venta', ...personal, (req, res) => res.json(getIvaConfig()));
  app.get('/api/configuracion', ...admin, (req, res) => res.json(getIvaConfig()));
  app.put('/api/configuracion', ...admin, (req, res) => {
    const pct = Number(req.body?.iva_porcentaje);
    const included = Boolean(req.body?.iva_incluido);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) throw new HttpError(400, 'El IVA debe estar entre 0 y 100');
    setConfig.run('iva_porcentaje', String(pct));
    setConfig.run('iva_incluido', included ? '1' : '0');
    res.json(getIvaConfig());
  });

  app.get('/api/health', (req, res) => res.json({ status: 'ok', database: 'sqlite' }));
  app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta no encontrada' }));
  app.use((err, req, res, next) => {
    let status = err.status || 500;
    let message = err.message || 'Error interno del servidor';
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') { status = 409; message = 'Ya existe un registro con ese valor único'; }
    else if (err.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') { status = 400; message = 'La referencia seleccionada no existe o está siendo utilizada'; }
    else if (err.code === 'SQLITE_CONSTRAINT_CHECK') { status = 400; message = 'Uno de los valores está fuera del rango permitido'; }
    else if (err.code === 'SQLITE_CONSTRAINT_NOTNULL') { status = 400; message = 'Falta completar un dato obligatorio'; }
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Error interno del servidor' : message });
  });

  return app;
}

async function bootstrapAdminFromEnvironment(db) {
  const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email && !password) return;
  if (!email || !password) throw new Error('Para crear el administrador inicial definí ADMIN_EMAIL y ADMIN_PASSWORD en .env');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('ADMIN_EMAIL no tiene un formato válido');
  const exists = db.prepare("SELECT 1 FROM usuarios WHERE rol='admin' AND activo=1 LIMIT 1").get();
  if (exists) return;
  if (password.length < 10) throw new Error('ADMIN_PASSWORD debe tener al menos 10 caracteres');
  const name = process.env.ADMIN_NAME || 'Administrador';
  const passwordHash = await hashPassword(password);
  db.prepare("INSERT INTO usuarios (nombre,email,password_hash,rol,activo) VALUES (?, ?, ?, 'admin', 1)").run(name, email, passwordHash);
  console.log(`Administrador inicial creado: ${email}`);
}

async function start() {
  loadEnv();
  if (!process.env.JWT_SECRET || Buffer.byteLength(process.env.JWT_SECRET) < 32) {
    throw new Error('Configurá JWT_SECRET en .env con al menos 32 caracteres antes de iniciar el servidor');
  }
  const dbPath = path.resolve(process.env.DB_PATH || path.join(__dirname, 'tienda.db'));
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  backupBeforeMigration(db, dbPath);
  initializeDatabase(db);
  await bootstrapAdminFromEnvironment(db);
  const app = createApp({ db });
  const port = Number(process.env.PORT || 3000);
  const server = app.listen(port, () => {
    console.log(`Sistema Tienda Pyme disponible en http://localhost:${port}`);
    console.log('Inicio de sesión: http://localhost:' + port + '/login.html');
  });
  const close = () => server.close(() => { db.close(); process.exit(0); });
  process.on('SIGINT', close);
  process.on('SIGTERM', close);
  return { app, server, db };
}

if (require.main === module) {
  loadEnv();
  start().catch((error) => { console.error('No se pudo iniciar el sistema:', error.message); process.exit(1); });
}

module.exports = { createApp, initializeDatabase, bootstrapAdminFromEnvironment, backupBeforeMigration, loadEnv, start };
