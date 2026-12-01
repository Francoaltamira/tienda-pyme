'use strict';

const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { HttpError } = require('./domain');

const b64url = (value) => Buffer.from(value).toString('base64url');
const parseDuration = (value = '8h') => {
  const match = String(value).trim().match(/^(\d+)(s|m|h|d)$/i);
  if (!match) throw new Error('JWT_EXPIRES_IN debe tener formato como 30m, 8h o 7d');
  const multiplier = { s: 1, m: 60, h: 3600, d: 86400 }[match[2].toLowerCase()];
  return Number(match[1]) * multiplier;
};

async function hashPassword(password, rounds = 12) {
  if (typeof password !== 'string' || password.length < 10) {
    throw new HttpError(400, 'La contraseña debe tener al menos 10 caracteres');
  }
  return bcrypt.hash(password, rounds);
}

async function verifyPassword(password, passwordHash) {
  if (typeof password !== 'string' || typeof passwordHash !== 'string' || !/^\$2[aby]\$/.test(passwordHash)) return false;
  return bcrypt.compare(password, passwordHash);
}

function signToken(user, secret, expiresIn = '8h') {
  if (!secret || Buffer.byteLength(secret) < 32) {
    throw new Error('JWT_SECRET debe estar configurado y tener al menos 32 caracteres');
  }
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: String(user.id),
    jti: crypto.randomUUID(),
    iat: now,
    exp: now + parseDuration(expiresIn),
  };
  const header = { alg: 'HS256', typ: 'JWT' };
  const content = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const signature = crypto.createHmac('sha256', secret).update(content).digest('base64url');
  return { token: `${content}.${signature}`, payload };
}

function verifyToken(token, secret) {
  if (!secret || Buffer.byteLength(secret) < 32) throw new Error('JWT_SECRET no está configurado correctamente');
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('Token inválido');
  const [encodedHeader, encodedPayload, signature] = parts;
  const header = JSON.parse(Buffer.from(encodedHeader, 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
  if (header.alg !== 'HS256' || header.typ !== 'JWT') throw new Error('Algoritmo JWT no permitido');
  const expected = crypto.createHmac('sha256', secret).update(`${encodedHeader}.${encodedPayload}`).digest();
  const received = Buffer.from(signature, 'base64url');
  if (received.length !== expected.length || !crypto.timingSafeEqual(received, expected)) throw new Error('Firma inválida');
  const now = Math.floor(Date.now() / 1000);
  if (!payload.sub || !payload.jti || !Number.isFinite(payload.exp) || payload.exp <= now) throw new Error('Token vencido o incompleto');
  return payload;
}

module.exports = { hashPassword, verifyPassword, signToken, verifyToken, parseDuration };
