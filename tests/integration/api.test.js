'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Database = require('better-sqlite3');
const { createApp, initializeDatabase } = require('../../server');
const { hashPassword } = require('../../lib/security');

let tempDir, db, server, baseUrl, adminToken, sellerToken;

async function request(route, options = {}, token = undefined) {
  const headers = { ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.body) headers['Content-Type'] = 'application/json';
  const response = await fetch(baseUrl + route, { ...options, headers, body: options.body ? JSON.stringify(options.body) : undefined });
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

test('API: autenticación, roles, producto, cliente y venta con stock atómico', async (t) => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tienda-pyme-test-'));
  db = new Database(path.join(tempDir, 'test.db'));
  initializeDatabase(db);
  const adminHash = await hashPassword('AdminClave2026!', 4);
  const sellerHash = await hashPassword('VendedorClave2026!', 4);
  db.prepare("INSERT INTO usuarios (nombre,email,password_hash,rol) VALUES ('Admin','admin@test.local',?,'admin')").run(adminHash);
  db.prepare("INSERT INTO usuarios (nombre,email,password_hash,rol) VALUES ('Vendedor','seller@test.local',?,'vendedor')").run(sellerHash);
  db.prepare("INSERT INTO categorias (nombre) VALUES ('General')").run();

  const app = createApp({ db, jwtSecret: 'clave-de-prueba-segura-con-mas-de-32-caracteres' });
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (db && db.open) db.close();
    if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
  });

  const unauthenticated = await request('/api/productos');
  assert.equal(unauthenticated.status, 401);

  const adminLogin = await request('/api/auth/login', { method: 'POST', body: { email: 'admin@test.local', password: 'AdminClave2026!' } });
  assert.equal(adminLogin.status, 200);
  adminToken = adminLogin.data.token;
  const sellerLogin = await request('/api/auth/login', { method: 'POST', body: { email: 'seller@test.local', password: 'VendedorClave2026!' } });
  assert.equal(sellerLogin.status, 200);
  sellerToken = sellerLogin.data.token;

  const forbidden = await request('/api/reportes/inventario', {}, sellerToken);
  assert.equal(forbidden.status, 403);

  const product = await request('/api/productos', { method: 'POST', body: { categoria_id: 1, sku: 'TEST-01', nombre: 'Producto de prueba', precio_unitario: 100, stock: 5, stock_minimo: 1 } }, adminToken);
  assert.equal(product.status, 201);
  const customer = await request('/api/clientes', { method: 'POST', body: { nombre: 'Cliente', apellido: 'Prueba', email: 'cliente@test.local' } }, sellerToken);
  assert.equal(customer.status, 201);

  const sale = await request('/api/ventas', { method: 'POST', body: { cliente_id: customer.data.id, metodo_pago: 'EFECTIVO', items: [{ producto_id: product.data.id, cantidad: 2 }] } }, sellerToken);
  assert.equal(sale.status, 201);
  assert.equal(sale.data.subtotal, 200);
  assert.equal(sale.data.iva, 42);
  assert.equal(sale.data.total, 242);
  assert.equal(db.prepare('SELECT stock FROM productos WHERE id=?').get(product.data.id).stock, 3);

  const failedSale = await request('/api/ventas', { method: 'POST', body: { metodo_pago: 'TARJETA', items: [{ producto_id: product.data.id, cantidad: 99 }] } }, sellerToken);
  assert.equal(failedSale.status, 409);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ventas').get().n, 1);

  const deleted = await request(`/api/productos/${product.data.id}`, { method: 'DELETE' }, adminToken);
  assert.equal(deleted.status, 200);
  assert.equal(db.prepare('SELECT activo FROM productos WHERE id=?').get(product.data.id).activo, 0);

});
