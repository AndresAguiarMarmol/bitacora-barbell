'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createBaseState } = require('../assets/js/data.js');
const sec = require('../assets/js/security.js');

test('RF-15: sanitizeText limpia caracteres de control, recorta espacios y limita longitud', () => {
  assert.equal(sec.sanitizeText('  Día 4\u0000\u0007 P2P  '), 'Día 4 P2P');
  assert.equal(sec.sanitizeText('A'.repeat(250), 50).length, 50);
  assert.equal(sec.sanitizeText(null), '');
  assert.equal(sec.sanitizeText(12345), '12345');
});

test('RF-16: parseJsonSafely rechaza archivos > 1 MB, JSON inválido y claves Prototype Pollution', () => {
  const big = '{"a":"' + 'x'.repeat(sec.MAX_IMPORT_BYTES + 10) + '"}';
  const resBig = sec.parseJsonSafely(big);
  assert.equal(resBig.ok, false);
  assert.match(resBig.error, /1 MB/i);

  const resBad = sec.parseJsonSafely('{malformed');
  assert.equal(resBad.ok, false);

  const protoPayload = '{"liveBtcPrice": 50000, "__proto__": {"polluted": true}}';
  const resProto = sec.parseJsonSafely(protoPayload);
  assert.equal(resProto.ok, false);
  assert.match(resProto.error, /peligrosas|seguridad/i);

  const nestedCtor = '{"p2pRecords":[{"constructor":{"prototype":{"x":1}}}]}';
  const resCtor = sec.parseJsonSafely(nestedCtor);
  assert.equal(resCtor.ok, false);
});

test('RF-16: validateStateSchema acepta estado base válido y migra datos v1 compatibles', () => {
  const base = createBaseState();
  const valid = sec.validateStateSchema(base);
  assert.equal(valid.ok, true);
  assert.equal(valid.state.liveBtcPrice, 50000.0);
  assert.equal(valid.state.daps.length, 9);
  assert.equal(valid.state.btcPurchases.length, 2);

  // Compatibilidad con backups v1 del HTML original (sin id, kind ni renewalDisabled)
  const v1State = createBaseState();
  delete v1State.schemaVersion;
  v1State.daps.forEach((d) => {
    delete d.status;
    delete d.renewalDisabled;
  });
  v1State.btcPurchases.forEach((b) => {
    delete b.id;
    delete b.kind;
    delete b.dipId;
  });
  const migrated = sec.validateStateSchema(v1State);
  assert.equal(migrated.ok, true);
  assert.equal(migrated.state.daps[4].renewalDisabled, false); // DAP 5 Renovable
  assert.equal(migrated.state.daps[0].renewalDisabled, true);  // DAP 1 Fijo
  assert.equal(migrated.state.btcPurchases[0].kind, 'dca');
});

test('RF-16: validateStateSchema rechaza precios inválidos, NaN, negativos o estructura corrupta', () => {
  assert.equal(sec.validateStateSchema(null).ok, false);
  assert.equal(sec.validateStateSchema({}).ok, false);

  const badPrice = createBaseState();
  badPrice.liveBtcPrice = 0;
  assert.equal(sec.validateStateSchema(badPrice).ok, false);

  const negP2p = createBaseState();
  negP2p.p2pRecords[0].clp = -500;
  assert.equal(sec.validateStateSchema(negP2p).ok, false);

  const nanBtc = createBaseState();
  nanBtc.btcPurchases[0].btcNet = Number.NaN;
  assert.equal(sec.validateStateSchema(nanBtc).ok, false);

  const xssLabel = createBaseState();
  xssLabel.p2pRecords[0].label = '<script>alert(1)</script> Día X';
  const res = sec.validateStateSchema(xssLabel);
  assert.equal(res.ok, true);
  // Se preserva como texto plano seguro (nunca se inyectará vía innerHTML) y sin caracteres de control
  assert.equal(typeof res.state.p2pRecords[0].label, 'string');
});

test('RF-18: Web Crypto AES-GCM + PBKDF2 cifra y descifra correctamente, y falla ante clave errónea o manipulación', async () => {
  assert.equal(sec.isWebCryptoAvailable(), true);

  const base = createBaseState();
  await assert.rejects(() => sec.encryptVaultPayload(base, '123'), /6 caracteres/i);

  const envelope = await sec.encryptVaultPayload(base, 'MiClaveSegura2026!');
  assert.equal(sec.isEncryptedVaultPayload(envelope), true);
  assert.equal(envelope.format, 'barbell-vault-v1');
  assert.equal(envelope.kdf, 'PBKDF2-SHA256');
  assert.equal(envelope.iterations, sec.PBKDF2_ITERATIONS);

  const decrypted = await sec.decryptVaultPayload(envelope, 'MiClaveSegura2026!');
  assert.equal(decrypted.liveBtcPrice, base.liveBtcPrice);
  assert.equal(decrypted.daps.length, 9);
  assert.equal(decrypted.p2pRecords.length, 3);

  // Contraseña incorrecta
  await assert.rejects(
    () => sec.decryptVaultPayload(envelope, 'ClaveIncorrecta999'),
    (err) => err && err.code === 'INVALID_PASSPHRASE'
  );

  // Ciphertext manipulado (AEAD integrity)
  const tampered = { ...envelope, ciphertext: envelope.ciphertext.slice(0, -4) + 'AAAA' };
  await assert.rejects(
    () => sec.decryptVaultPayload(tampered, 'MiClaveSegura2026!'),
    (err) => err && err.code === 'INVALID_PASSPHRASE'
  );
});

test('RNF-3: safeStorageGet y safeStorageSet toleran bloqueos y QuotaExceededError sin lanzar excepción', () => {
  const brokenStorage = {
    getItem() { throw new Error('SecurityError'); },
    setItem() { throw new Error('QuotaExceededError'); },
    removeItem() { throw new Error('SecurityError'); },
  };
  assert.equal(sec.safeStorageGet(brokenStorage, 'k'), null);
  assert.equal(sec.safeStorageSet(brokenStorage, 'k', 'v'), false);
  assert.equal(sec.safeStorageRemove(brokenStorage, 'k'), false);

  const mem = new Map();
  const okStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };
  assert.equal(sec.safeStorageSet(okStorage, 'foo', 'bar'), true);
  assert.equal(sec.safeStorageGet(okStorage, 'foo'), 'bar');
  assert.equal(sec.safeStorageRemove(okStorage, 'foo'), true);
  assert.equal(sec.safeStorageGet(okStorage, 'foo'), null);
});
