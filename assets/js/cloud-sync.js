/**
 * Sincronización Zero-Knowledge E2EE con Firebase (Auth + Cloud Firestore)
 * - Lógica pura para construir/validar sobres cifrados `barbell-vault-v1` en Firestore
 * - Resolución explícita de conflictos nube vs. local
 * - Adaptador dinámico sobre Firebase Web SDK v11 ESM desde gstatic.com (cero compilación)
 * Exportación dual: navegador (window.BARBELL_CLOUD) y Node.js (module.exports).
 */
(function (root, factory) {
  const secMod =
    typeof module === 'object' && module.exports
      ? require('./security.js')
      : root.BARBELL_SECURITY;
  const exported = factory(secMod);
  if (typeof module === 'object' && module.exports) {
    module.exports = exported;
  }
  if (root) {
    root.BARBELL_CLOUD = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (SEC) {
  'use strict';

  const FIREBASE_SDK_VERSION = '11.10.0';
  const MAX_CIPHERTEXT_CHARS = 900000;

  function buildCloudDocument(
    vaultEnvelope,
    { schemaVersion = 2, clientId = 'web', nowMs = Date.now() } = {}
  ) {
    if (!SEC || !SEC.isEncryptedVaultPayload(vaultEnvelope)) {
      const err = new Error(
        'Solo se permiten sobres cifrados E2EE (barbell-vault-v1) para persistencia en la nube.'
      );
      err.code = 'UNENCRYPTED_PAYLOAD_REJECTED';
      throw err;
    }
    if (vaultEnvelope.ciphertext.length > MAX_CIPHERTEXT_CHARS) {
      const err = new Error('El sobre cifrado excede el tamaño máximo permitido para Firestore.');
      err.code = 'PAYLOAD_TOO_LARGE';
      throw err;
    }

    const safeClientId = SEC.sanitizeText(clientId || 'web', 64) || 'web';
    const ts = Number.isInteger(nowMs) && nowMs > 0 ? nowMs : Date.now();
    const ver = Number.isInteger(schemaVersion) && schemaVersion >= 1 && schemaVersion <= 10 ? schemaVersion : 2;

    return {
      encrypted: true,
      schemaVersion: ver,
      updatedAt: ts,
      clientId: safeClientId,
      vault: {
        format: vaultEnvelope.format,
        version: vaultEnvelope.version,
        kdf: vaultEnvelope.kdf,
        iterations: vaultEnvelope.iterations,
        salt: vaultEnvelope.salt,
        iv: vaultEnvelope.iv,
        ciphertext: vaultEnvelope.ciphertext,
      },
    };
  }

  function validateCloudDocument(docData) {
    if (!docData || typeof docData !== 'object' || Array.isArray(docData)) {
      return { ok: false, doc: null, error: 'Documento remoto vacío o inválido.' };
    }
    if (SEC && SEC.hasDangerousKeys(docData)) {
      return { ok: false, doc: null, error: 'Documento remoto rechazado por claves peligrosas.' };
    }
    if (docData.encrypted !== true) {
      return { ok: false, doc: null, error: 'El documento remoto no está cifrado E2EE.' };
    }
    if (!SEC || !SEC.isEncryptedVaultPayload(docData.vault)) {
      return { ok: false, doc: null, error: 'Sobre criptográfico remoto inválido.' };
    }
    if (
      !Number.isInteger(docData.updatedAt) ||
      docData.updatedAt <= 0 ||
      !Number.isInteger(docData.schemaVersion) ||
      docData.schemaVersion < 1
    ) {
      return { ok: false, doc: null, error: 'Metadatos de versión o fecha inválidos en la nube.' };
    }

    return {
      ok: true,
      error: null,
      doc: {
        encrypted: true,
        schemaVersion: docData.schemaVersion,
        updatedAt: docData.updatedAt,
        clientId: SEC.sanitizeText(docData.clientId || 'unknown', 64) || 'unknown',
        vault: docData.vault,
      },
    };
  }

  function decideSyncResolution({
    cloudDoc,
    localHasCustomData = false,
    localDirty = undefined,
    localUpdatedAt = 0,
    clientId = '',
  }) {
    // Si localDirty está definido, manda sobre localHasCustomData (evita falsos conflictos
    // cuando localStorage solo guarda una copia previa descargada de Firebase)
    const hasUnsyncedLocalChanges =
      typeof localDirty === 'boolean' ? localDirty : Boolean(localHasCustomData);

    if (!cloudDoc) {
      return 'upload_local';
    }
    if (
      cloudDoc.clientId === clientId &&
      Number.isFinite(localUpdatedAt) &&
      cloudDoc.updatedAt === localUpdatedAt &&
      !hasUnsyncedLocalChanges
    ) {
      return 'noop';
    }
    if (!hasUnsyncedLocalChanges) {
      return 'load_cloud';
    }
    if (Number.isFinite(localUpdatedAt) && localUpdatedAt === cloudDoc.updatedAt) {
      return 'noop';
    }
    return 'ask_conflict';
  }

  function mapFirebaseAuthError(code) {
    switch (code) {
      case 'auth/popup-closed-by-user':
      case 'auth/cancelled-popup-request':
        return 'Se canceló el inicio de sesión porque cerraste la ventana de Google.';
      case 'auth/popup-blocked':
        return 'El navegador bloqueó la ventana emergente de Google. Permite popups para este sitio.';
      case 'auth/unauthorized-domain':
        return 'Dominio no autorizado en Firebase Auth. Agrega este dominio en Authentication > Settings > Authorized domains.';
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        return 'Correo o contraseña incorrectos.';
      case 'auth/email-already-in-use':
        return 'Ese correo ya está registrado. Inicia sesión en lugar de crear una cuenta nueva.';
      case 'auth/weak-password':
        return 'La contraseña debe tener al menos 6 caracteres.';
      case 'auth/invalid-email':
        return 'El formato del correo electrónico no es válido.';
      case 'auth/too-many-requests':
        return 'Demasiados intentos fallidos. Espera unos minutos antes de reintentar.';
      case 'auth/network-request-failed':
        return 'Error de conexión de red. Verifica tu acceso a internet e intenta nuevamente.';
      default:
        return `Error de autenticación (${code || 'desconocido'}).`;
    }
  }

  /**
   * Cliente delgado para navegador que importa dinámicamente los ES Modules oficiales
   * de Firebase Web SDK desde gstatic.com (sin paso de compilación).
   */
  async function initFirebaseClient(firebaseConfig) {
    if (!firebaseConfig || !firebaseConfig.apiKey || !firebaseConfig.projectId) {
      throw new Error('Configuración de Firebase incompleta.');
    }

    const base = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}`;
    const [appMod, authMod, fsMod] = await Promise.all([
      import(`${base}/firebase-app.js`),
      import(`${base}/firebase-auth.js`),
      import(`${base}/firebase-firestore.js`),
    ]);

    const app =
      appMod.getApps().length > 0
        ? appMod.getApp()
        : appMod.initializeApp(firebaseConfig);
    const auth = authMod.getAuth(app);
    const db = fsMod.getFirestore(app);
    const googleProvider = new authMod.GoogleAuthProvider();
    googleProvider.setCustomParameters({ prompt: 'select_account' });

    // Completar resultado si venimos de signInWithRedirect en navegador móvil
    authMod.getRedirectResult(auth).catch(() => {});

    function userStateRef(uid) {
      return fsMod.doc(db, 'users', uid, 'barbell', 'state');
    }

    return {
      auth,
      db,
      onAuthStateChanged: (cb) => authMod.onAuthStateChanged(auth, cb),
      async signInWithGoogle() {
        try {
          return await authMod.signInWithPopup(auth, googleProvider);
        } catch (err) {
          const code = err && err.code;
          if (
            code === 'auth/popup-blocked' ||
            code === 'auth/operation-not-supported-in-this-environment'
          ) {
            return authMod.signInWithRedirect(auth, googleProvider);
          }
          throw err;
        }
      },
      signInWithEmail: (email, password) =>
        authMod.signInWithEmailAndPassword(auth, email, password),
      signUpWithEmail: (email, password) =>
        authMod.createUserWithEmailAndPassword(auth, email, password),
      signOut: () => authMod.signOut(auth),
      async readStateDoc(uid) {
        const snap = await fsMod.getDoc(userStateRef(uid));
        return snap.exists() ? snap.data() : null;
      },
      async writeStateDoc(uid, cloudDoc) {
        await fsMod.setDoc(userStateRef(uid), cloudDoc);
      },
      subscribeStateDoc(uid, onData, onError) {
        return fsMod.onSnapshot(
          userStateRef(uid),
          (snap) => onData(snap.exists() ? snap.data() : null, snap.metadata),
          (err) => {
            if (typeof onError === 'function') onError(err);
          }
        );
      },
    };
  }

  return {
    FIREBASE_SDK_VERSION,
    MAX_CIPHERTEXT_CHARS,
    buildCloudDocument,
    validateCloudDocument,
    decideSyncResolution,
    mapFirebaseAuthError,
    initFirebaseClient,
  };
});
