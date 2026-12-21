/**
 * Módulo de Seguridad y Bóveda Cifrada — Bitácora Estrategia Barbell
 * - Sanitización de texto y protección anti-XSS
 * - Validación estricta de esquema JSON y anti-Prototype Pollution
 * - Cifrado local autenticado Web Crypto (AES-GCM-256 + PBKDF2-SHA256)
 * - Wrappers tolerantes a fallos para localStorage
 */
(function (root, factory) {
  const dataMod =
    typeof module === 'object' && module.exports
      ? require('./data.js')
      : root.BARBELL_DATA;
  const exported = factory(dataMod);
  if (typeof module === 'object' && module.exports) {
    module.exports = exported;
  }
  if (root) {
    root.BARBELL_SECURITY = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (DATA) {
  'use strict';

  const MAX_IMPORT_BYTES = 1024 * 1024; // 1 MB
  const PBKDF2_ITERATIONS = 210000;
  const MIN_PASSPHRASE_LENGTH = 6;
  const VAULT_FORMAT = 'barbell-vault-v1';
  const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

  function sanitizeText(value, maxLen = 160) {
    if (value === null || value === undefined) return '';
    // Elimina caracteres de control C0/C1 excepto saltos limpios convertidos a espacio
    const cleaned = String(value)
      .replace(/[\u0000-\u001F\u007F-\u009F]/g, '')
      .trim();
    return cleaned.slice(0, maxLen);
  }

  function isFinitePositive(n) {
    return typeof n === 'number' && Number.isFinite(n) && n > 0;
  }

  function isFiniteNonNegative(n) {
    return typeof n === 'number' && Number.isFinite(n) && n >= 0;
  }

  function hasDangerousKeys(obj, seen = new WeakSet()) {
    if (!obj || typeof obj !== 'object') return false;
    if (seen.has(obj)) return false;
    seen.add(obj);

    if (Array.isArray(obj)) {
      return obj.some((item) => hasDangerousKeys(item, seen));
    }

    for (const key of Object.keys(obj)) {
      if (DANGEROUS_KEYS.has(key)) return true;
      if (hasDangerousKeys(obj[key], seen)) return true;
    }
    return false;
  }

  function getUtf8ByteLength(str) {
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(str).length;
    }
    return str.length * 2;
  }

  function parseJsonSafely(rawText) {
    if (typeof rawText !== 'string' || !rawText.trim()) {
      return { ok: false, error: 'El archivo está vacío o no es texto JSON válido.' };
    }
    if (getUtf8ByteLength(rawText) > MAX_IMPORT_BYTES) {
      return { ok: false, error: 'El archivo excede el tamaño máximo permitido de 1 MB.' };
    }

    let foundDangerousKey = false;
    let parsed;
    try {
      parsed = JSON.parse(rawText, (key, value) => {
        if (DANGEROUS_KEYS.has(key)) {
          foundDangerousKey = true;
          return undefined;
        }
        return value;
      });
    } catch (_err) {
      return { ok: false, error: 'Error de sintaxis: el archivo no contiene JSON válido.' };
    }

    if (foundDangerousKey || hasDangerousKeys(parsed)) {
      return {
        ok: false,
        error: 'Archivo rechazado por seguridad: contiene claves peligrosas (__proto__/constructor/prototype).',
      };
    }

    return { ok: true, data: parsed };
  }

  function isEncryptedVaultPayload(obj) {
    return Boolean(
      obj &&
        typeof obj === 'object' &&
        !Array.isArray(obj) &&
        obj.format === VAULT_FORMAT &&
        obj.version === 1 &&
        typeof obj.salt === 'string' &&
        typeof obj.iv === 'string' &&
        typeof obj.ciphertext === 'string' &&
        isFinitePositive(obj.iterations)
    );
  }

  function validateStateSchema(candidate) {
    const errors = [];
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      return { ok: false, state: null, errors: ['El estado raíz debe ser un objeto JSON.'] };
    }
    if (hasDangerousKeys(candidate)) {
      return { ok: false, state: null, errors: ['El estado contiene claves prohibidas por seguridad.'] };
    }

    if (!isFinitePositive(candidate.liveBtcPrice)) {
      errors.push('liveBtcPrice debe ser un número positivo.');
    }
    const usdtPriceRef =
      candidate.usdtPriceRef === undefined ? 0.99951 : candidate.usdtPriceRef;
    if (!isFinitePositive(usdtPriceRef) || usdtPriceRef > 5) {
      errors.push('usdtPriceRef debe ser un número positivo razonable.');
    }
    if (!isFinitePositive(candidate.loanLiquidClp)) {
      errors.push('loanLiquidClp debe ser un número positivo.');
    }
    if (!isFinitePositive(candidate.monthlyInstallment)) {
      errors.push('monthlyInstallment debe ser un número positivo.');
    }
    if (!isFiniteNonNegative(candidate.personalAdjustmentClp)) {
      errors.push('personalAdjustmentClp debe ser un número >= 0.');
    }
    if (!isFiniteNonNegative(candidate.usdtSpotLockedExact)) {
      errors.push('usdtSpotLockedExact debe ser un número >= 0.');
    }
    if (!isFiniteNonNegative(candidate.usdtEarnAvailableExact)) {
      errors.push('usdtEarnAvailableExact debe ser un número >= 0.');
    }

    const requiredArrays = [
      'daps',
      'p2pRecords',
      'p2pPlanned',
      'btcPurchases',
      'dcaSchedule',
      'dipReserves',
      'preexisting',
    ];
    for (const arrKey of requiredArrays) {
      if (!Array.isArray(candidate[arrKey])) {
        errors.push(`El campo "${arrKey}" debe ser un arreglo.`);
      }
    }
    if (errors.length > 0) {
      return { ok: false, state: null, errors };
    }

    // Validar y normalizar DAPs
    const daps = [];
    for (let i = 0; i < candidate.daps.length; i++) {
      const d = candidate.daps[i];
      if (!d || typeof d !== 'object') {
        errors.push(`daps[${i}] inválido.`);
        continue;
      }
      if (
        !isFiniteNonNegative(d.capital) ||
        !isFiniteNonNegative(d.gain) ||
        !isFiniteNonNegative(d.final) ||
        !isFiniteNonNegative(d.excess)
      ) {
        errors.push(`daps[${i}] tiene montos numéricos inválidos.`);
        continue;
      }
      const type = d.type === 'Renovable' ? 'Renovable' : 'Fijo';
      const status = d.status === 'Rescatado' ? 'Rescatado' : 'Vigente';
      const renewalDisabled =
        typeof d.renewalDisabled === 'boolean' ? d.renewalDisabled : type !== 'Renovable';
      daps.push({
        id: sanitizeText(d.id || `DAP ${i + 1}`, 40),
        doc: sanitizeText(d.doc || '', 80),
        start: sanitizeText(d.start || '', 30),
        end: sanitizeText(d.end || '', 30),
        capital: d.capital,
        gain: d.gain,
        final: d.final,
        excess: d.excess,
        rate: sanitizeText(d.rate || '', 20),
        type,
        status,
        renewalDisabled,
      });
    }

    // Validar y normalizar P2P
    const p2pRecords = [];
    for (let i = 0; i < candidate.p2pRecords.length; i++) {
      const r = candidate.p2pRecords[i];
      if (!r || typeof r !== 'object' || !isFinitePositive(r.clp) || !isFinitePositive(r.usdt)) {
        errors.push(`p2pRecords[${i}] tiene montos CLP o USDT inválidos.`);
        continue;
      }
      p2pRecords.push({
        id: sanitizeText(r.id || `p2p-${i + 1}`, 60),
        label: sanitizeText(r.label || `P2P ${i + 1}`, 80),
        date: sanitizeText(r.date || '', 40),
        detail: sanitizeText(r.detail || '', 160),
        clp: r.clp,
        usdt: r.usdt,
        status: sanitizeText(r.status || 'Ejecutada', 30),
      });
    }

    // Validar y normalizar P2P Planned
    const p2pPlanned = [];
    for (let i = 0; i < candidate.p2pPlanned.length; i++) {
      const p = candidate.p2pPlanned[i];
      if (!p || typeof p !== 'object' || !isFiniteNonNegative(p.clp)) {
        errors.push(`p2pPlanned[${i}] inválido.`);
        continue;
      }
      p2pPlanned.push({
        id: sanitizeText(p.id || `plan-${i + 1}`, 60),
        label: sanitizeText(p.label || `Plan ${i + 1}`, 80),
        date: sanitizeText(p.date || 'Pendiente', 40),
        detail: sanitizeText(p.detail || '', 160),
        clp: p.clp,
      });
    }

    // Validar y normalizar Compras BTC
    const btcPurchases = [];
    for (let i = 0; i < candidate.btcPurchases.length; i++) {
      const b = candidate.btcPurchases[i];
      if (
        !b ||
        typeof b !== 'object' ||
        !isFinitePositive(b.usdt) ||
        !isFinitePositive(b.priceExec) ||
        !isFinitePositive(b.btcNet)
      ) {
        errors.push(`btcPurchases[${i}] tiene valores numéricos inválidos.`);
        continue;
      }
      const feeBtc = isFiniteNonNegative(b.feeBtc) ? b.feeBtc : 0;
      const btcGross = isFinitePositive(b.btcGross) ? b.btcGross : b.btcNet + feeBtc;
      const kind = b.kind === 'dip' ? 'dip' : 'dca';
      btcPurchases.push({
        id: sanitizeText(b.id || `btc-${i + 1}`, 60),
        label: sanitizeText(b.label || `Compra ${i + 1}`, 80),
        date: sanitizeText(b.date || '', 40),
        kind,
        dipId: b.dipId ? sanitizeText(b.dipId, 40) : null,
        usdt: b.usdt,
        priceExec: b.priceExec,
        btcGross,
        feeBtc,
        btcNet: b.btcNet,
        status: sanitizeText(b.status || 'Ejecutada', 30),
      });
    }

    // Validar calendario DCA
    const dcaSchedule = [];
    for (let i = 0; i < candidate.dcaSchedule.length; i++) {
      const s = candidate.dcaSchedule[i];
      if (!s || typeof s !== 'object' || !isFiniteNonNegative(s.estUsdt)) {
        errors.push(`dcaSchedule[${i}] inválido.`);
        continue;
      }
      dcaSchedule.push({
        id: sanitizeText(s.id || `dca-${i + 1}`, 40),
        label: sanitizeText(s.label || `Tramo ${i + 1}`, 80),
        date: sanitizeText(s.date || '', 40),
        estUsdt: s.estUsdt,
      });
    }

    // Validar reservas de caída
    const dipReserves = [];
    for (let i = 0; i < candidate.dipReserves.length; i++) {
      const r = candidate.dipReserves[i];
      if (
        !r ||
        typeof r !== 'object' ||
        !isFinitePositive(r.price) ||
        !isFiniteNonNegative(r.estUsdt)
      ) {
        errors.push(`dipReserves[${i}] inválido.`);
        continue;
      }
      dipReserves.push({
        id: sanitizeText(r.id || `dip-${i + 1}`, 40),
        level: sanitizeText(r.level || '', 20),
        date: sanitizeText(r.date || '', 40),
        pct: sanitizeText(r.pct || '10%', 20),
        price: r.price,
        btcGross: isFiniteNonNegative(r.btcGross) ? r.btcGross : 0,
        estUsdt: r.estUsdt,
        status: sanitizeText(r.status || 'Abierta (0%)', 40),
      });
    }

    // Validar cartera preexistente
    const preexisting = [];
    for (let i = 0; i < candidate.preexisting.length; i++) {
      const a = candidate.preexisting[i];
      if (
        !a ||
        typeof a !== 'object' ||
        !isFiniteNonNegative(a.qty) ||
        !isFiniteNonNegative(a.refPrice) ||
        !isFiniteNonNegative(a.value)
      ) {
        errors.push(`preexisting[${i}] inválido.`);
        continue;
      }
      preexisting.push({
        asset: sanitizeText(a.asset || '', 20),
        location: sanitizeText(a.location || '', 80),
        qty: a.qty,
        refPrice: a.refPrice,
        cost: a.cost === null || a.cost === undefined ? null : (isFiniteNonNegative(a.cost) ? a.cost : null),
        value: a.value,
        pnl: a.pnl === null || a.pnl === undefined ? null : (typeof a.pnl === 'number' && Number.isFinite(a.pnl) ? a.pnl : null),
      });
    }

    if (errors.length > 0) {
      return { ok: false, state: null, errors };
    }

    return {
      ok: true,
      errors: [],
      state: {
        schemaVersion: DATA ? DATA.SCHEMA_VERSION : 2,
        liveBtcPrice: candidate.liveBtcPrice,
        usdtPriceRef,
        loanLiquidClp: candidate.loanLiquidClp,
        monthlyInstallment: candidate.monthlyInstallment,
        personalAdjustmentClp: candidate.personalAdjustmentClp,
        usdtSpotLockedExact: candidate.usdtSpotLockedExact,
        usdtEarnAvailableExact: candidate.usdtEarnAvailableExact,
        daps,
        p2pRecords,
        p2pPlanned,
        btcPurchases,
        dcaSchedule,
        dipReserves,
        preexisting,
      },
    };
  }

  function isWebCryptoAvailable(cryptoImpl = globalThis.crypto) {
    return Boolean(
      cryptoImpl &&
        cryptoImpl.subtle &&
        typeof cryptoImpl.getRandomValues === 'function'
    );
  }

  function bytesToBase64(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  function base64ToBytes(b64) {
    const binary = atob(b64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  }

  async function deriveAesKey(passphrase, salt, iterations, cryptoImpl) {
    const encoder = new TextEncoder();
    const keyMaterial = await cryptoImpl.subtle.importKey(
      'raw',
      encoder.encode(passphrase),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );
    return cryptoImpl.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt,
        iterations,
        hash: 'SHA-256',
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function encryptVaultPayload(plainState, passphrase, cryptoImpl = globalThis.crypto) {
    if (!isWebCryptoAvailable(cryptoImpl)) {
      const err = new Error('Web Crypto API no está disponible en este contexto.');
      err.code = 'WEBCRYPTO_UNAVAILABLE';
      throw err;
    }
    if (typeof passphrase !== 'string' || passphrase.length < MIN_PASSPHRASE_LENGTH) {
      const err = new Error(`La clave debe tener al menos ${MIN_PASSPHRASE_LENGTH} caracteres.`);
      err.code = 'WEAK_PASSPHRASE';
      throw err;
    }

    const salt = new Uint8Array(16);
    const iv = new Uint8Array(12);
    cryptoImpl.getRandomValues(salt);
    cryptoImpl.getRandomValues(iv);

    const key = await deriveAesKey(passphrase, salt, PBKDF2_ITERATIONS, cryptoImpl);
    const plaintext = new TextEncoder().encode(JSON.stringify(plainState));
    const encryptedBuffer = await cryptoImpl.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      plaintext
    );

    return {
      format: VAULT_FORMAT,
      version: 1,
      kdf: 'PBKDF2-SHA256',
      iterations: PBKDF2_ITERATIONS,
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(encryptedBuffer)),
    };
  }

  async function decryptVaultPayload(vaultEnvelope, passphrase, cryptoImpl = globalThis.crypto) {
    if (!isWebCryptoAvailable(cryptoImpl)) {
      const err = new Error('Web Crypto API no está disponible en este contexto.');
      err.code = 'WEBCRYPTO_UNAVAILABLE';
      throw err;
    }
    if (!isEncryptedVaultPayload(vaultEnvelope)) {
      const err = new Error('El formato de la bóveda cifrada es inválido.');
      err.code = 'INVALID_VAULT';
      throw err;
    }

    let salt;
    let iv;
    let ciphertext;
    try {
      salt = base64ToBytes(vaultEnvelope.salt);
      iv = base64ToBytes(vaultEnvelope.iv);
      ciphertext = base64ToBytes(vaultEnvelope.ciphertext);
    } catch (_e) {
      const err = new Error('Datos cifrados corruptos.');
      err.code = 'INVALID_VAULT';
      throw err;
    }

    const key = await deriveAesKey(passphrase, salt, vaultEnvelope.iterations, cryptoImpl);
    let decryptedBuffer;
    try {
      decryptedBuffer = await cryptoImpl.subtle.decrypt(
        { name: 'AES-GCM', iv },
        key,
        ciphertext
      );
    } catch (_e) {
      const err = new Error('Clave incorrecta o archivo cifrado alterado.');
      err.code = 'INVALID_PASSPHRASE';
      throw err;
    }

    const jsonText = new TextDecoder().decode(decryptedBuffer);
    const parsed = parseJsonSafely(jsonText);
    if (!parsed.ok) {
      const err = new Error(parsed.error);
      err.code = 'INVALID_SCHEMA';
      throw err;
    }
    const validated = validateStateSchema(parsed.data);
    if (!validated.ok) {
      const err = new Error(validated.errors.join(' '));
      err.code = 'INVALID_SCHEMA';
      throw err;
    }
    return validated.state;
  }

  function safeStorageGet(storage, key) {
    try {
      return storage ? storage.getItem(key) : null;
    } catch (_e) {
      return null;
    }
  }

  function safeStorageSet(storage, key, value) {
    try {
      if (!storage) return false;
      storage.setItem(key, String(value));
      return true;
    } catch (_e) {
      return false;
    }
  }

  function safeStorageRemove(storage, key) {
    try {
      if (!storage) return false;
      storage.removeItem(key);
      return true;
    } catch (_e) {
      return false;
    }
  }

  return {
    MAX_IMPORT_BYTES,
    PBKDF2_ITERATIONS,
    MIN_PASSPHRASE_LENGTH,
    VAULT_FORMAT,
    sanitizeText,
    hasDangerousKeys,
    parseJsonSafely,
    isEncryptedVaultPayload,
    validateStateSchema,
    isWebCryptoAvailable,
    encryptVaultPayload,
    decryptVaultPayload,
    safeStorageGet,
    safeStorageSet,
    safeStorageRemove,
  };
});
