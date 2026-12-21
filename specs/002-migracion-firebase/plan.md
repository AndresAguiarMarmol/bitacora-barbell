# Plan Técnico — Spec 002 (Migración a Firebase + E2EE)

## 1. Archivos Involucrados y Responsabilidades

| Archivo | Acción | Responsabilidad única | Cobertura RF |
| :--- | :--- | :--- | :--- |
| `firebase.json`, `.firebaserc`, `firestore.indexes.json` | Crear | Configuración declarativa de Firebase CLI (`auth`, `firestore`) apuntando al proyecto exclusivo `bitacora-barbell-app`. | RF-22, RF-30 |
| `firestore.rules` | Crear (vía `firestore-rules-author`) | Reglas de seguridad Firestore con denegación por defecto, propiedad estricta `request.auth.uid == userId`, validación estricta de claves/tipos del sobre E2EE `barbell-vault-v1` y límites de tamaño. | RF-24, RF-30 |
| `assets/js/firebase-config.js` | Crear | Configuración pública Web SDK obtenida vía `firebase apps:sdkconfig` y metadatos de conexión (sin PII ni secretos). | RF-22, RNF-6 |
| `assets/js/cloud-sync.js` | Crear | Lógica pura de sobres E2EE para Firestore (`buildCloudDocument`, `validateCloudDocument`, `decideSyncResolution`) + adaptador delgado sobre Firebase Web SDK ESM (`https://www.gstatic.com/firebasejs/11.10.0/...`) con soporte dual navegador/Node para `node --test`. | RF-22..RF-31 |
| `index.html` | Modificar | Ampliar CSP solo a orígenes oficiales de Firebase/Google Auth, añadir controles de cuenta/nube en `<header>`, modal `<dialog id="authModal">` (Google + Email/Password), modal `<dialog id="cloudConflictModal">` (resolución nube vs. local) y botón de migración directa desde JSON local. | RF-22, RF-28, RF-29, RNF-7, RNF-8 |
| `assets/js/main.js` | Modificar | Conectar ciclo de vida `onAuthStateChanged`, cifrado E2EE obligatorio antes de escribir en Firestore, suscripción en tiempo real (`onSnapshot`), resolución de conflictos, migración de respaldo local y limpieza total al cerrar sesión. | RF-22..RF-31 |
| `assets/css/custom.css` | Modificar | Estilos de píldora de estado nube (`synced`, `syncing`, `offline`, `error`) y formularios de autenticación accesibles en Claro/Oscuro. | RF-25, RNF-8 |
| `tests/cloud-sync.test.js` y `tests/integrity.test.js` | Crear / Modificar | Pruebas unitarias (`node --test`) con mocks de Auth/Firestore y verificación de CSP Firebase + guardia Zero-PII + `firestore.rules`. | RF-22..RF-31, RNF-6 |

---

## 2. Modelo de Datos en Cloud Firestore (Zero-Knowledge E2EE)

Ruta única por usuario: `users/{uid}/barbell/state`

```json
{
  "encrypted": true,
  "schemaVersion": 2,
  "updatedAt": 1766284000000,
  "clientId": "web-a1b2c3",
  "vault": {
    "format": "barbell-vault-v1",
    "version": 1,
    "kdf": "PBKDF2-SHA256",
    "iterations": 210000,
    "salt": "<base64-16B>",
    "iv": "<base64-12B>",
    "ciphertext": "<base64-AES-GCM-256>"
  }
}
```
- **Ningún dato financiero** (ni precios, ni montos CLP/USDT/BTC, ni nombres de bancos/contrapartes) reside en claro en Firestore.
- `firestore.rules` exige `request.resource.data.encrypted == true` y valida que `vault.format == 'barbell-vault-v1'`, impidiendo escrituras sin cifrar incluso si un cliente modificado intenta enviar texto plano.

---

## 3. Lógica Pura (`assets/js/cloud-sync.js`)

```javascript
function buildCloudDocument(vaultEnvelope, { schemaVersion = 2, clientId = 'web', nowMs = Date.now() } = {}) { ... }
function validateCloudDocument(docData) { ... } // { ok, doc, error }
function decideSyncResolution({ cloudDoc, localHasCustomData, localUpdatedAt }) { ... }
// retorna: 'load_cloud' | 'upload_local' | 'ask_conflict' | 'noop'
function mapFirebaseAuthError(code) { ... } // mensajes claros en español
function createCloudAdapter({ authSdk, firestoreSdk, config }) { ... }
```

---

## 4. Flujo de Autenticación, Cifrado E2EE y Migración

```text
1. Usuario pulsa "Nube / Cuenta" -> abre <dialog id="authModal"> (Google Sign-In o Email/Password).
2. onAuthStateChanged(user):
   - Si user == null: desuscribir onSnapshot, mostrar estado "Local", limpiar datos privados si venía de sesión autenticada y volver a Plantilla Demo.
   - Si user != null:
     a) Consultar users/{uid}/barbell/state.
     b) Si EXISTE documento remoto válido:
        - Si no hay cambios locales sin subir: guardar sobre remoto en localStorage y solicitar PIN maestro en #vaultLockScreen (o descifrar automáticamente si ya está desbloqueado con la misma clave).
        - Si existen cambios locales distintos: abrir #cloudConflictModal para elegir "Usar nube" o "Sobrescribir nube con local".
     c) Si NO EXISTE documento remoto (primera migración):
        - Abrir flujo guiado: usuario elige importar su respaldo JSON real (ej. barbell-datos-reales-20-12-2026.backup.json) o usar el estado local actual + definir su clave maestra E2EE (>= 6 caracteres) -> cifrar con AES-GCM-256 -> setDoc(users/{uid}/barbell/state) -> activar onSnapshot.
3. Cada modificación de estado con sesión activa + bóveda desbloqueada:
   - Encriptar con SEC.encryptVaultPayload(state, activeVaultPassphrase)
   - Guardar en localStorage (offline-first) y escribir en Firestore (con debounce 450ms para evitar escrituras excesivas al tipear precio BTC).
   - Ignorar eco propio en onSnapshot comparando clientId + updatedAt.
```

---

## 5. Decisiones Técnicas y Alternativas Descartadas

1. **Firebase Modular Web SDK vía ES Modules CDN oficial (`gstatic.com/firebasejs/11.10.0/`) sin bundler:**
   - *Alternativa descartada:* Introducir Vite/Webpack + `npm install firebase`. Rechazada por violar el Principio #1 de la Constitución (cero compilación).
2. **Cifrado E2EE obligatorio exigido también en `firestore.rules` (`encrypted == true` y `vault.format == 'barbell-vault-v1'`):**
   - *Alternativa descartada:* Guardar arrays `daps`/`p2pRecords`/`btcPurchases` en texto plano en Firestore. Rechazada por decisión explícita del usuario (A2) para blindar confidencialidad financiera total.
3. **Documento único `users/{uid}/barbell/state` en lugar de subcolecciones por operación:**
   - *Alternativa descartada:* Subcolecciones separadas (`daps`, `p2p`, `btc`). Rechazada porque con cifrado E2EE un único sobre autenticado AEAD (`< 15 KB`) reduce lecturas/escrituras a 1 operación atómica (permaneciendo ampliamente dentro de la capa gratuita Spark de Firestore) y evita filtrar metadatos como cantidad de operaciones.
4. **CSP estrictamente acotado para Firebase Auth + Firestore:**
   - Se añaden únicamente `https://www.gstatic.com` y `https://apis.google.com` en `script-src`, `https://*.firebaseapp.com` y `https://accounts.google.com` en `frame-src`, y `https://*.googleapis.com https://*.firebaseio.com https://securetoken.googleapis.com https://identitytoolkit.googleapis.com` en `connect-src`.

---

## 6. Estrategia de Pruebas (`node --test`)
- `tests/cloud-sync.test.js`:
  - Verifica `buildCloudDocument` rechazando objetos no cifrados (RF-24).
  - Verifica `validateCloudDocument` contra documentos malformados o sin cifrar (RF-26, RF-30).
  - Verifica `decideSyncResolution` en los 4 escenarios: nube nueva, solo nube, solo local, conflicto simultáneo (RF-28, RF-29).
  - Verifica `mapFirebaseAuthError` para todos los códigos comunes de Auth (RF-22).
  - Verifica flujo end-to-end mockeado de guardado cifrado + lectura + descifrado con Web Crypto real en Node 22 (RF-24, RF-25, RF-26).
- `tests/integrity.test.js`:
  - Verifica presencia de `firestore.rules`, ausencia de PII en `firebase-config.js` y todos los archivos rastreados, cero sinks XSS y CSP válido.
