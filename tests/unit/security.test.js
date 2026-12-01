'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { hashPassword, verifyPassword, signToken, verifyToken } = require('../../lib/security');

const secret = 'clave-de-prueba-segura-con-mas-de-32-caracteres';

test('bcrypt genera hash y verifica contraseña', async () => {
  const hash = await hashPassword('ClaveSegura2026!', 4);
  assert.match(hash, /^\$2[aby]\$/);
  assert.equal(await verifyPassword('ClaveSegura2026!', hash), true);
  assert.equal(await verifyPassword('otra-clave', hash), false);
});

test('JWT firmado se puede validar y expone el identificador', () => {
  const signed = signToken({ id: 17 }, secret, '5m');
  const payload = verifyToken(signed.token, secret);
  assert.equal(payload.sub, '17');
  assert.ok(payload.jti);
});

test('JWT rechaza una firma incorrecta', () => {
  const signed = signToken({ id: 17 }, secret, '5m');
  const parts = signed.token.split('.');
  parts[2] = `${parts[2][0] === 'A' ? 'B' : 'A'}${parts[2].slice(1)}`;
  assert.throws(() => verifyToken(parts.join('.'), secret));
});
