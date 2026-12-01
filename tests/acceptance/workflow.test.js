'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Database = require('better-sqlite3');
const { createApp, initializeDatabase } = require('../../server');
const { hashPassword } = require('../../lib/security');

test('aceptación: pedido pendiente, confirmación y cancelación restituyen stock una sola vez', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tienda-pyme-accept-'));
  const db = new Database(path.join(dir, 'accept.db'));
  initializeDatabase(db);
  let server;
  t.after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (db.open) db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const adminHash = await hashPassword('AdminAceptacion2026!', 4);
  const sellerHash = await hashPassword('VendedorAceptacion2026!', 4);
  db.prepare("INSERT INTO usuarios (nombre,email,password_hash,rol) VALUES ('Admin','admin@accept.local',?,'admin')").run(adminHash);
  db.prepare("INSERT INTO usuarios (nombre,email,password_hash,rol) VALUES ('Vendedor','seller@accept.local',?,'vendedor')").run(sellerHash);
  db.prepare("INSERT INTO categorias (nombre) VALUES ('General')").run();
  const app = createApp({ db, jwtSecret: 'clave-de-aceptacion-con-mas-de-32-caracteres' });
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (route, options = {}, token = null) => {
    const headers = { ...(options.headers || {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (options.body) headers['Content-Type'] = 'application/json';
    const response = await fetch(base + route, { ...options, headers, body: options.body ? JSON.stringify(options.body) : undefined });
    return { status: response.status, body: await response.json() };
  };

  const adminLogin = await call('/api/auth/login', { method: 'POST', body: { email: 'admin@accept.local', password: 'AdminAceptacion2026!' } });
  const sellerLogin = await call('/api/auth/login', { method: 'POST', body: { email: 'seller@accept.local', password: 'VendedorAceptacion2026!' } });
  assert.equal(adminLogin.status, 200);
  assert.equal(sellerLogin.status, 200);
  const adminToken = adminLogin.body.token;
  const sellerToken = sellerLogin.body.token;

  const product = await call('/api/productos', { method: 'POST', body: { categoria_id: 1, sku: 'ACEPT-1', nombre: 'Artículo de aceptación', precio_unitario: 100, stock: 10, stock_minimo: 2 } }, adminToken);
  const customer = await call('/api/clientes', { method: 'POST', body: { nombre: 'Cliente', apellido: 'Aceptación' } }, sellerToken);
  assert.equal(product.status, 201);
  assert.equal(customer.status, 201);

  const order = await call('/api/pedidos', { method: 'POST', body: { cliente_id: customer.body.id, items: [{ producto_id: product.body.id, cantidad: 3 }] } }, sellerToken);
  assert.equal(order.status, 201);
  assert.equal(order.body.estado, 'PENDIENTE');
  assert.equal(db.prepare('SELECT stock FROM productos WHERE id=?').get(product.body.id).stock, 10);

  const confirmed = await call(`/api/pedidos/${order.body.id}/estado`, { method: 'PATCH', body: { estado: 'CONFIRMADO' } }, sellerToken);
  assert.equal(confirmed.status, 200);
  assert.equal(db.prepare('SELECT stock FROM productos WHERE id=?').get(product.body.id).stock, 7);

  const forbiddenCancel = await call(`/api/pedidos/${order.body.id}/estado`, { method: 'PATCH', body: { estado: 'CANCELADO' } }, sellerToken);
  assert.equal(forbiddenCancel.status, 403);
  const canceled = await call(`/api/pedidos/${order.body.id}/estado`, { method: 'PATCH', body: { estado: 'CANCELADO' } }, adminToken);
  assert.equal(canceled.status, 200);
  assert.equal(db.prepare('SELECT stock FROM productos WHERE id=?').get(product.body.id).stock, 10);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM movimientos_stock WHERE referencia_id=?').get(order.body.id).n, 2);
});
