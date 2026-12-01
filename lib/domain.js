'use strict';

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

const roundMoney = (amount) => Math.round(Number(amount) * 100) / 100;
const toCents = (amount) => Math.round(Number(amount) * 100);
const fromCents = (cents) => Number((cents / 100).toFixed(2));

/**
 * Calcula importes usando centavos enteros para evitar errores de coma flotante.
 * Si ivaIncluido es true, el precio de lista ya incluye IVA y se discrimina.
 * Si es false, el IVA se agrega al precio neto.
 */
function calcularImportes(precioUnitario, cantidad, ivaPorcentaje, ivaIncluido = false) {
  const precioCentavos = toCents(precioUnitario);
  const qty = Number(cantidad);
  const ivaPct = Number(ivaPorcentaje);
  if (!Number.isSafeInteger(precioCentavos) || precioCentavos < 0) {
    throw new HttpError(400, 'Precio inválido');
  }
  if (!Number.isInteger(qty) || qty <= 0) throw new HttpError(400, 'La cantidad debe ser un entero mayor que cero');
  if (!Number.isFinite(ivaPct) || ivaPct < 0 || ivaPct > 100) throw new HttpError(400, 'Porcentaje de IVA inválido');

  const base = precioCentavos * qty;
  if (!Number.isSafeInteger(base)) throw new HttpError(400, 'El importe de la operación supera el límite permitido');
  let subtotalCentavos;
  let ivaCentavos;
  let totalCentavos;
  if (ivaIncluido) {
    totalCentavos = base;
    subtotalCentavos = Math.round((base * 100) / (100 + ivaPct));
    ivaCentavos = totalCentavos - subtotalCentavos;
  } else {
    subtotalCentavos = base;
    ivaCentavos = Math.round((subtotalCentavos * ivaPct) / 100);
    totalCentavos = subtotalCentavos + ivaCentavos;
  }
  return {
    subtotal: fromCents(subtotalCentavos),
    iva: fromCents(ivaCentavos),
    total: fromCents(totalCentavos),
    subtotalCentavos,
    ivaCentavos,
    totalCentavos,
  };
}

function validarItems(items) {
  if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'La operación no contiene productos');
  const agrupados = new Map();
  for (const item of items) {
    const productoId = Number(item.producto_id ?? item.productoId);
    const cantidad = Number(item.cantidad);
    if (!Number.isSafeInteger(productoId) || productoId <= 0 || !Number.isSafeInteger(cantidad) || cantidad <= 0) {
      throw new HttpError(400, 'Producto o cantidad inválidos');
    }
    const acumulada = (agrupados.get(productoId) || 0) + cantidad;
    if (!Number.isSafeInteger(acumulada)) throw new HttpError(400, 'La cantidad total supera el límite permitido');
    agrupados.set(productoId, acumulada);
  }
  return [...agrupados].map(([producto_id, cantidad]) => ({ producto_id, cantidad }));
}

const TRANSICIONES_PEDIDO = Object.freeze({
  PENDIENTE: ['CONFIRMADO', 'CANCELADO'],
  CONFIRMADO: ['EN_PREPARACION', 'CANCELADO'],
  EN_PREPARACION: ['COMPLETADO', 'CANCELADO'],
  COMPLETADO: [],
  CANCELADO: [],
});

function validarTransicionPedido(actual, siguiente) {
  return Boolean(TRANSICIONES_PEDIDO[actual]?.includes(siguiente));
}

function validarRangoFechas(desde, hasta) {
  const esFecha = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
  if (desde && !esFecha(desde)) throw new HttpError(400, 'La fecha inicial debe tener formato YYYY-MM-DD');
  if (hasta && !esFecha(hasta)) throw new HttpError(400, 'La fecha final debe tener formato YYYY-MM-DD');
  if (desde && hasta && desde > hasta) throw new HttpError(400, 'La fecha inicial no puede ser posterior a la fecha final');
  return { desde: desde || null, hasta: hasta || null };
}

module.exports = {
  HttpError,
  roundMoney,
  toCents,
  fromCents,
  calcularImportes,
  validarItems,
  TRANSICIONES_PEDIDO,
  validarTransicionPedido,
  validarRangoFechas,
};
