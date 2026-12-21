/**
 * Configuración pública del cliente Web SDK de Firebase — Bitácora Estrategia Barbell
 * Proyecto exclusivo: bitacora-barbell-app
 * NOTA: Estos identificadores son públicos por diseño de Firebase Web SDK;
 * la seguridad real reside en Firebase Authentication, firestore.rules y cifrado E2EE AES-GCM-256.
 */
(function (root, factory) {
  const exported = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = exported;
  }
  if (root) {
    root.BARBELL_FIREBASE_CONFIG = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const FIREBASE_CONFIG = Object.freeze({
    projectId: 'bitacora-barbell-app',
    appId: '1:464542084457:web:ce07798d3897456f6021f8',
    storageBucket: 'bitacora-barbell-app.firebasestorage.app',
    apiKey: 'AIzaSyDkgI5AHO_nTMXkAaHvo8usokofho8-lGo',
    authDomain: 'bitacora-barbell-app.firebaseapp.com',
    messagingSenderId: '464542084457',
  });

  return {
    FIREBASE_ENABLED: true,
    FIREBASE_CONFIG,
  };
});
