'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createBaseState } = require('../assets/js/data.js');
const sec = require('../assets/js/security.js');
const cloud = require('../assets/js/cloud-sync.js');

test('RF-24: buildCloudDocument exige sobre cifrado E2EE y rechaza datos en texto plano', async () => {
  const plain = createBaseState();
  assert.throws(() => cloud.buildCloudDocument(plain), /cifrado|E2EE/i);

  const envelope = await sec.encryptVaultPayload(plain, 'ClaveMaestra2026!');
  const doc = cloud.buildCloudDocument(envelope, {
    schemaVersion: 2,
    clientId: 'web-test-1',
    nowMs: 1766284000000,
  });

  assert.equal(doc.encrypted, true);
  assert.equal(doc.schemaVersion, 2);
  assert.equal(doc.updatedAt, 1766284000000);
  assert.equal(doc.clientId, 'web-test-1');
  assert.equal(doc.vault.format, 'barbell-vault-v1');
});

test('RF-26, RF-30: validateCloudDocument valida sobres E2EE y rechaza documentos alterados o en texto plano', async () => {
  const plain = createBaseState();
  const envelope = await sec.encryptVaultPayload(plain, 'ClaveMaestra2026!');
  const doc = cloud.buildCloudDocument(envelope, { nowMs: 1766284000000 });

  const valid = cloud.validateCloudDocument(doc);
  assert.equal(valid.ok, true);
  assert.equal(valid.doc.vault.ciphertext, envelope.ciphertext);

  // Rechaza texto plano o encrypted !== true
  assert.equal(cloud.validateCloudDocument({ encrypted: false, vault: envelope }).ok, false);
  assert.equal(cloud.validateCloudDocument(plain).ok, false);
  assert.equal(cloud.validateCloudDocument(null).ok, false);

  // Ciclo E2EE completo: validar sobre remoto y descifrar con Web Crypto real
  const decrypted = await sec.decryptVaultPayload(valid.doc.vault, 'ClaveMaestra2026!');
  assert.equal(decrypted.liveBtcPrice, plain.liveBtcPrice);
  assert.equal(decrypted.daps.length, 9);
});

test('RF-28, RF-29: decideSyncResolution distingue nube vacía, carga remota, conflicto y no-op', () => {
  const fakeCloudDoc = { updatedAt: 2000, clientId: 'otro-equipo' };

  assert.equal(
    cloud.decideSyncResolution({
      cloudDoc: null,
      localHasCustomData: true,
      localUpdatedAt: 1000,
      clientId: 'mi-pc',
    }),
    'upload_local'
  );

  assert.equal(
    cloud.decideSyncResolution({
      cloudDoc: fakeCloudDoc,
      localHasCustomData: false,
      localUpdatedAt: 0,
      clientId: 'mi-pc',
    }),
    'load_cloud'
  );

  assert.equal(
    cloud.decideSyncResolution({
      cloudDoc: fakeCloudDoc,
      localHasCustomData: true,
      localUpdatedAt: 2500,
      clientId: 'mi-pc',
    }),
    'ask_conflict'
  );

  assert.equal(
    cloud.decideSyncResolution({
      cloudDoc: { updatedAt: 2000, clientId: 'mi-pc' },
      localHasCustomData: true,
      localUpdatedAt: 2000,
      clientId: 'mi-pc',
    }),
    'noop'
  );

  // Regresión móvil: caché local previa descargada de Firebase (localDirty = false)
  // SIEMPRE debe priorizar la versión más reciente de Firestore sin pedir conflicto falso
  assert.equal(
    cloud.decideSyncResolution({
      cloudDoc: { updatedAt: 3000, clientId: 'pc-escritorio' },
      localHasCustomData: true,
      localDirty: false,
      localUpdatedAt: 2000,
      clientId: 'celular-andres',
    }),
    'load_cloud'
  );

  // Solo pide conflicto si hubo edición local offline real (localDirty = true)
  assert.equal(
    cloud.decideSyncResolution({
      cloudDoc: { updatedAt: 3000, clientId: 'pc-escritorio' },
      localHasCustomData: true,
      localDirty: true,
      localUpdatedAt: 2000,
      clientId: 'celular-andres',
    }),
    'ask_conflict'
  );
});

test('RF-22: mapFirebaseAuthError traduce errores técnicos a mensajes accionables en español', () => {
  assert.match(cloud.mapFirebaseAuthError('auth/unauthorized-domain'), /dominio no autorizado/i);
  assert.match(cloud.mapFirebaseAuthError('auth/popup-closed-by-user'), /cerraste|canceló/i);
  assert.match(cloud.mapFirebaseAuthError('auth/invalid-credential'), /correo o contraseña/i);
  assert.match(cloud.mapFirebaseAuthError('auth/email-already-in-use'), /ya está registrado/i);
  assert.match(cloud.mapFirebaseAuthError('auth/weak-password'), /6 caracteres/i);
  assert.match(cloud.mapFirebaseAuthError('auth/network-request-failed'), /conexión|red/i);
});
