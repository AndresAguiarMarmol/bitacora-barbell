# memory.md — Memoria del proyecto (Bitácora Estrategia Barbell)

Registro de todo lo que debe preservarse entre sesiones de trabajo: estructura de datos, claves de persistencia, decisiones técnicas/seguridad vigentes e historial de cambios.
**Los agentes deben leer este archivo antes de empezar y actualizarlo al terminar cada tarea** (ver `AGENTS.md`).

---

## 1. Estructura de datos y persistencia

### A. Persistencia en `localStorage`
- **Clave:** `bitacora_barbell_v5_20122026`
  - **Contenido:** Estado JSON plano de la bitácora (cuando la bóveda está desactivada) o sobre cifrado `barbell-vault-v1` (`{ format, version, kdf, iterations, salt, iv, ciphertext }`) cuando la bóveda AES-GCM está activa.
  - **Tolerancia a fallos:** Envuelta en `try/catch` para entornos sin acceso a `localStorage` o cuota excedida.
- **Clave:** `theme`
  - **Valores posibles:** `"dark"` | `"light"` (ausente = sigue preferencia del sistema vía `<meta name="color-scheme" content="light dark">`).
- **Clave:** `barbell_privacy_mode`
  - **Valores posibles:** `"on"` | `"off"` (oculta/difumina montos monetarios y cantidades de criptoactivos en pantalla).
- **Clave:** `barbell_autolock_minutes`
  - **Valores posibles:** Número entero de minutos (`5`, `10`, `15`, `30`, `0` para desactivar auto-bloqueo cuando la bóveda está activa; por defecto `10`).
- **Clave:** `barbell_cloud_meta`
  - **Contenido:** Metadatos no sensibles de sincronización `{ uid, updatedAt, dirty }` para distinguir caché descargada de la nube frente a ediciones offline reales y evitar falsos conflictos o datos desactualizados al recargar en móvil.

### B. Fuente única de datos (`BARBELL_BASE_STATE`)
Definida en `assets/js/data.js` con una **Plantilla Demo sin PII** (para despliegue seguro en GitHub Pages HTTPS):
- `schemaVersion`: `2`
- `liveBtcPrice`, `usdtPriceRef`, `loanLiquidClp`, `monthlyInstallment`, `personalAdjustmentClp`
- `daps[]`: 9 depósitos a plazo (`id`, `doc`, `start`, `end`, `capital`, `gain`, `final`, `excess`, `rate`, `type`, `status`, `renewalDisabled`)
- `p2pRecords[]`: compras P2P ejecutadas (`id`, `label`, `date`, `detail`, `clp`, `usdt`, `status`)
- `p2pPlanned[]`: tramos P2P pendientes (`id`, `label`, `date`, `detail`, `clp`)
- `btcPurchases[]`: compras BTC Spot Barbell (`id`, `label`, `date`, `kind` [`"dca"` | `"dip"`], `usdt`, `priceExec`, `btcGross`, `feeBtc`, `btcNet`, `dipId`, `status`)
- `usdtSpotLockedExact`, `usdtEarnAvailableExact`
- `dcaSchedule[]`: calendario de 5 tramos DCA de 14% c/u
- `dipReserves[]`: 3 órdenes límite oportunistas `-5%`, `-10%`, `-15%`
- `preexisting[]`: Cartera Preexistente estrictamente excluida (`BTC`, `SOL`, `XRP`)

### C. Persistencia en la Nube (Firebase Auth + Cloud Firestore E2EE)
- **Proyecto Firebase:** `bitacora-barbell-app` (Web App `1:464542084457:web:ce07798d3897456f6021f8`).
- **Base de datos:** Cloud Firestore Standard Edition `(default)` en `southamerica-west1`.
- **Ruta del documento por usuario:** `users/{uid}/barbell/state`
- **Estructura obligatoria (exigida en `firestore.rules`):**
  `{ encrypted: true, schemaVersion: 2, updatedAt: <int ms>, clientId: <string>, vault: { format: "barbell-vault-v1", version: 1, kdf: "PBKDF2-SHA256", iterations: 210000, salt, iv, ciphertext } }`.
- **Proveedores de Auth activos:** Google Sign-In + Email/Password (aislamiento estricto `request.auth.uid == userId`).

---

## 2. Decisiones vigentes

- **Publicación segura Zero-PII en GitHub Pages:** La app se publica en HTTPS mediante el repositorio público dedicado `AndresAguiarMarmol/bitacora-barbell` (sin historial previo ni datos personales). Los datos reales del propietario se mantienen únicamente en un respaldo local (`*.backup.json`, excluido en `.gitignore`) para importarlos directamente en el navegador y cifrarlos con la Bóveda AES-GCM.
- **Sin paso de compilación:** HTML5 + Tailwind CDN + CSS personalizado + Vanilla JS modular ejecutable con `file://`, servidor estático o GitHub Pages HTTPS.
- **Seguridad cliente en capas:**
  1. Cero `innerHTML` con interpolación de datos; todo el DOM dinámico se construye con nodos DOM y `textContent`.
  2. `<meta http-equiv="Content-Security-Policy">` sin scripts inline (`tailwind.config` en `assets/js/tailwind-config.js`) y `connect-src` limitado exclusivamente a `'self'` y `https://api.binance.com`.
  3. Validación estricta de esquema JSON + bloqueo de Prototype Pollution + límite 1 MB + guardia automática Zero-PII en `tests/integrity.test.js`.
  4. Bóveda opcional con Web Crypto (`AES-GCM` 256-bit + `PBKDF2-SHA256` 210.000 iteraciones) para cifrar `localStorage` y backups JSON, con auto-bloqueo por inactividad.
  5. Modo Privacidad (blur de cifras) persistente en `localStorage`.
- **Precio BTC live opcional:** Entrada manual siempre disponible + botón explícito "Live" que consulta `https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT` con timeout de 6s y fallback seguro.
- **Aislamiento de compras DCA vs Caídas:** Las compras BTC registran `kind: "dca" | "dip"`. Las compras DCA descuentan de `usdtEarnAvailableExact`; las de reserva de caída descuentan de `usdtSpotLockedExact` y actualizan el estado de la orden límite correspondiente.
- **Estándar visual y accesibilidad:** Modales con `<dialog>` nativo (`showModal()`, `returnValue` limpiado al cerrar, `overscroll-behavior: contain`), pestañas ARIA con indicador no dependiente solo de color, numerales tabulares, modo Claro/Oscuro sincronizado con `<meta name="color-scheme">`, estilos `@media print` y footer obligatorio `Análisis/Diseño de Andrés Aguiar | Santiago de Chile`.

---

## 3. Historial de cambios

### 2026-12-21 — Diagnóstico en vivo de Firestore y sincronización inmediata en botón Importar (v2.3)
- Corregido el flujo del botón **Importar** del encabezado (`inputImportJson`): si el usuario ya inició sesión en Firebase, solicita el PIN E2EE si falta y sube inmediatamente el respaldo importado a Firestore (`pushStateToCloudNow`) en lugar de quedar solo en local.
- Añadido panel de diagnóstico en vivo dentro del modal **Cuenta** mostrando estado en pantalla (`Plantilla Demo` vs `Datos propios`), estado real de Firestore (fecha + tamaño cifrado en KB o vacío) y código exacto del último error Firebase si ocurre.
- Actualizada versión visible (`v2.3 E2EE`) y cache-busting `?v=20261221b` en `index.html`; 21/21 pruebas en verde.

### 2026-12-21 — Corrección de sincronización móvil E2EE y protección anti-sobrescritura Demo
- Persistidos metadatos no sensibles (`barbell_cloud_meta`: `{ uid, updatedAt, dirty }`) para distinguir caché remota frente a ediciones offline reales y asegurar que la nube siempre mande al recargar o cambiar de dispositivo.
- Blindado el guardado de clave en Bóveda (`formVaultConfig`) para verificar antes si existe un documento cifrado en Firestore y descifrarlo en lugar de sobrescribirlo con la Plantilla Demo.
- Añadido fallback automático `signInWithRedirect` + `getRedirectResult` para navegadores móviles con popups bloqueados, botón manual **Descargar / Recargar datos desde Firebase**, actualización de `connect-src` en CSP y cache-busting `?v=20261221` en `index.html`.
- Añadidas pruebas de regresión en `tests/cloud-sync.test.js` (21/21 en verde) y publicado en GitHub Pages.

### 2026-12-20 — Migración a Firebase Auth + Cloud Firestore con Cifrado E2EE (Spec 002)
- Aprovisionado proyecto Firebase exclusivo `bitacora-barbell-app`, Web App `bitacora-barbell-web`, Auth (`Google Sign-In` + `Email/Password`) y Cloud Firestore Standard `(default)`.
- Redactadas por `firestore-rules-author` y desplegadas las reglas `firestore.rules` con denegación por defecto, aislamiento por `uid` (`allow list: if false`) y validación estricta del sobre E2EE `barbell-vault-v1` en `create` y `update`.
- Implementados `assets/js/firebase-config.js`, `assets/js/cloud-sync.js`, suite `tests/cloud-sync.test.js` y la UI de cuenta/migración/conflictos en `index.html`, `assets/css/custom.css` y `assets/js/main.js` (limpieza de datos privados al cerrar sesión y tolerancia offline).
- Suite completa verificada en verde (`node --test tests/*.test.js`), Zero-PII verificado y cambios desplegados a GitHub Pages (`AndresAguiarMarmol/bitacora-barbell`).

### 2026-12-20 — Publicación segura Zero-PII en GitHub Pages (`bitacora-barbell`)
- Exportados los datos financieros reales del usuario a un respaldo local excluido de Git (`barbell-datos-reales-20-12-2026.backup.json`) validado contra el esquema oficial.
- Anonimizada `BARBELL_BASE_STATE` en `assets/js/data.js` con una Plantilla Demo, hechos dinámicos los encabezados de monto/cuota en `index.html` y `assets/js/main.js`, y añadida prueba automatizada Zero-PII en `tests/integrity.test.js` (`17/17` en verde).
- Publicada la aplicación con historial Git limpio en `https://github.com/AndresAguiarMarmol/bitacora-barbell` y habilitado **GitHub Pages HTTPS** (`https://andresaguiarmarmol.github.io/bitacora-barbell/`) para uso seguro con Bóveda Web Crypto AES-GCM en escritorio y móvil.

### 2026-12-20 — Implementación completa (T1–T8) y suite SDD
- Implementada la aplicación modular (`data.js`, `security.js`, `barbell.js`, `tailwind-config.js`, `main.js`, `custom.css`, `index.html`) y las suites `tests/barbell.test.js`, `tests/security.test.js` y `tests/integrity.test.js`.
