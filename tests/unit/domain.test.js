'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  calcularImportes,
  validarItems,
  validarTransicionPedido,
  validarRangoFechas,
  HttpError,
} = require('../../lib/domain');

test('calcula IVA agregado al precio neto', () => {
  const result = calcularImportes(100, 2, 21, false);
  assert.equal(result.subtotal, 200);
  assert.equal(result.iva, 42);
  assert.equal(result.total, 242);
});

test('discrimina IVA cuando el precio ya lo incluye', () => {
  const result = calcularImportes(121, 1, 21, true);
  assert.equal(result.subtotal, 100);
  assert.equal(result.iva, 21);
  assert.equal(result.total, 121);
});

test('redondea importes a centavos', () => {
  const result = calcularImportes(10.01, 3, 21, false);
  assert.equal(result.subtotal, 30.03);
  assert.equal(result.iva, 6.31);
  assert.equal(result.total, 36.34);
});

test('agrupa líneas repetidas de un mismo producto', () => {
  assert.deepEqual(validarItems([{ producto_id: 3, cantidad: 1 }, { producto_id: 3, cantidad: 2 }]), [{ producto_id: 3, cantidad: 3 }]);
});

test('rechaza cantidades inválidas', () => {
  assert.throws(() => validarItems([{ producto_id: 3, cantidad: 0 }]), HttpError);
});

test('valida transiciones de pedidos permitidas', () => {
  assert.equal(validarTransicionPedido('PENDIENTE', 'CONFIRMADO'), true);
  assert.equal(validarTransicionPedido('CONFIRMADO', 'CANCELADO'), true);
  assert.equal(validarTransicionPedido('COMPLETADO', 'CANCELADO'), false);
});

test('valida rango de fechas', () => {
  assert.deepEqual(validarRangoFechas('2026-01-01', '2026-01-31'), { desde: '2026-01-01', hasta: '2026-01-31' });
  assert.throws(() => validarRangoFechas('2026-02-30', '2026-03-01'), HttpError);
  assert.throws(() => validarRangoFechas('2026-02-02', '2026-02-01'), HttpError);
});
