# Plan Técnico — Spec 001 (Bitácora Estrategia Barbell)

## 1. Archivos Involucrados y Responsabilidades

| Archivo | Acción | Responsabilidad única | Cobertura RF |
| :--- | :--- | :--- | :--- |
| `assets/js/data.js` | Reemplazar | Fuente única de datos base (Plantilla Demo Zero-PII `BARBELL_BASE_STATE`), versión de esquema (`SCHEMA_VERSION = 2`) y constantes de negocio. Exportación dual navegador/Node. | RF-1, RF-4, RF-12, RF-20 |
| `assets/js/barbell.js` | Crear | Lógica financiera pura: `computeMetrics`, `computeTakeProfitLadder`, mutadores inmutables (P2P, BTC DCA/Caída, DAP estado), validación de reglas de negocio y generador de CSV. Fecha `hoy` inyectada. | RF-1..RF-13, RF-19 |
| `assets/js/security.js` | Crear | Seguridad cliente pura + Web Crypto: saneamiento de texto, `validateStateSchema` (anti-Prototype Pollution, tipos, rangos, límite 1 MB), cifrado/descifrado `AES-GCM` + `PBKDF2-SHA256` (`barbell-vault-v1`), lectura/escritura segura de `localStorage`. | RF-15, RF-16, RF-18, RNF-3 |
| `assets/js/tailwind-config.js` | Crear | Configuración externa de Tailwind CDN (`darkMode: 'class'`, tipografía `Inter`, tokens de superficie) eliminando la necesidad de scripts inline en `index.html`. | RF-21, RNF-1 |
| `assets/css/custom.css` | Reemplazar | Tokens `:root` (claro/oscuro con `<meta name="color-scheme">`), numerales tabulares (`tabular-nums`), modo privacidad (`.privacy-active .sensitive-value`), `<dialog>` (`overscroll-behavior: contain`), pestañas con indicador `::after`, tablas responsivas y `@media print`. | RF-17, RF-19, RF-21, RNF-1, RNF-2 |
| `index.html` | Crear | Estructura HTML5 semántica, `<meta http-equiv="Content-Security-Policy">`, `<meta name="color-scheme">`, CDN pineados con SRI (Chart.js 4.4.7, Lucide 0.469.0), 6 paneles de pestañas, formularios, modales `<dialog>` nativos (Restaurar, Confirmar eliminación, Editar registro, Bóveda de seguridad) y footer oficial. | RF-1..RF-21, RNF-1..RNF-5 |
| `assets/js/main.js` | Reemplazar | Controlador UI: construcción 100% segura del DOM (`createEl` / `textContent`, cero `innerHTML` con datos), renderizado de Chart.js reactivo al tema, eventos de formularios/CRUD, fetch opcional a Binance con `AbortController` (timeout 6s), gestión de bóveda y auto-bloqueo, tema y toasts accesibles. | RF-1..RF-21 |
| `tests/barbell.test.js` | Crear | Pruebas unitarias (`node --test`) para métricas, separación Preexistente, DAP, P2P, BTC DCA vs Caídas, Take-Profit, CSV y casos límite. | RF-1..RF-13, RF-19 |
| `tests/security.test.js` | Crear | Pruebas unitarias (`node --test`) para validación de esquema JSON, anti-Prototype Pollution, neutralización XSS, cifrado/descifrado AES-GCM/PBKDF2, clave incorrecta y almacenamiento resiliente. | RF-15, RF-16, RF-18 |
| `README.md` y `.gitignore` | Crear | Documentación de uso/seguridad y exclusión de backups locales sensibles. | Publicación GitHub |

Limpieza de plantilla heredada (`cv-web`): eliminar `assets/js/i18n.js`, `assets/js/search.js`, `tests/i18n.test.js`, `tests/search.test.js`.

---

## 2. Lógica Pura y Modelos de Datos

### `assets/js/barbell.js` (RF-1..RF-13, RF-19)
```javascript
function cloneState(state) { ... }
function computeMetrics(state) { ... }
function computeTakeProfitLadder(avgBtcEffective, btcNetTotal, percentages = [20, 40, 60, 80, 100]) { ... }
function addP2PRecord(state, { label, clp, usdt, detail }, hoy = new Date()) { ... }
function updateP2PRecord(state, id, patch) { ... }
function deleteP2PRecord(state, id) { ... }
function addBtcPurchase(state, { label, kind, usdt, priceExec, btcNet, feeBtc = 0, dipId = null }, hoy = new Date()) { ... }
function deleteBtcPurchase(state, id) { ... }
function toggleDapRenewalDisabled(state, dapId) { ... }
function toggleDapRedeemed(state, dapId) { ... }
function getPendingRenewableDaps(state) { ... }
function buildOperationsCsv(state) { ... }
function formatClp(n) { ... }
function formatUsd(n, decimals = 2) { ... }
```

### `assets/js/security.js` (RF-15, RF-16, RF-18)
```javascript
const MAX_IMPORT_BYTES = 1024 * 1024; // 1 MB
const PBKDF2_ITERATIONS = 210000;

function sanitizeText(value, maxLen = 160) { ... }
function hasDangerousKeys(obj) { ... }
function stripDangerousKeys(value) { ... }
function validateStateSchema(candidate) { ... } // retorna { ok, state, errors }
function isEncryptedVaultPayload(obj) { ... }
function isWebCryptoAvailable(cryptoImpl = globalThis.crypto) { ... }
async function encryptVaultPayload(plainState, passphrase, cryptoImpl = globalThis.crypto) { ... }
async function decryptVaultPayload(vaultEnvelope, passphrase, cryptoImpl = globalThis.crypto) { ... }
function safeStorageGet(storage, key) { ... }
function safeStorageSet(storage, key, value) { ... }
```

---

## 3. Algoritmos y Flujo de Datos

### A. Cálculo de Métricas y Aislamiento de Cartera Preexistente (RF-1, RF-3, RF-11, RF-12)
```text
1. Sumar capital, ganancia, monto final y excedente de state.daps.
2. Sumar clp y usdt de state.p2pRecords; calcular avgRateClpUsdt = p2pUsdtTotal > 0 ? p2pClpTotal / p2pUsdtTotal : 1064.62.
3. Calcular saldo Itaú:
   - itauPostDap = loanLiquidClp - dapCapital - p2pClpTotal - personalAdjustmentClp
   - itauPreDap  = loanLiquidClp - p2pClpTotal - personalAdjustmentClp
4. Filtrar solo state.btcPurchases (exclusivamente Barbell):
   - btcUsdtSpent = sum(b.usdt)
   - btcNetTotal  = sum(b.btcNet)
   - avgBtcEffective = btcNetTotal > 0 ? btcUsdtSpent / btcNetTotal : 45077.80
   - dcaCount = count(b.kind === 'dca'), dipCount = count(b.kind === 'dip')
5. Calcular caja USDT Barbell explícita:
   - usdtRemaining = max(0, usdtSpotLockedExact) + max(0, usdtEarnAvailableExact)
6. Calcular valoración Barbell:
   - btcValueUsdt = btcNetTotal * liveBtcPrice
   - btcPnlUsdt   = btcValueUsdt - btcUsdtSpent
   - totalBarbellUsd = btcValueUsdt + (usdtRemaining * usdtPriceRef)
7. Calcular Cartera Preexistente POR SEPARADO (jamás entra en pasos 4-6):
   - preTotalUsd = sum(a.asset === 'BTC' ? a.qty * liveBtcPrice : a.value)
```

### B. Emparejamiento DCA vs. Reservas en Caídas (RF-9, RF-10)
```text
- Cada compra BTC lleva `kind: 'dca' | 'dip'` y opcionalmente `dipId`.
- La tabla "Calendario Escalonado 15 Días" empareja solo compras con `kind === 'dca'` en orden, nunca mezclándose con compras de caída.
- Si `kind === 'dca'`: descuenta `usdt` de `usdtEarnAvailableExact` (advirtiendo si excede).
- Si `kind === 'dip'`: descuenta `usdt` de `usdtSpotLockedExact` y marca el registro correspondiente en `dipReserves` como `"Ejecutada"`.
- Al eliminar una compra BTC: revierte exactamente el saldo USDT al bolsillo de origen (`Earn` o `Spot`) y devuelve la reserva `dip` a `"Abierta (0%)"` si corresponde.
```

### C. Cifrado de Bóveda AES-GCM + PBKDF2 (RF-18)
```text
Cifrar(plainState, passphrase):
1. Validar passphrase.length >= 6 y disponibilidad de crypto.subtle.
2. Generar salt aleatorio (16 bytes) e iv aleatorio (12 bytes).
3. Derivar clave AES-GCM-256 mediante PBKDF2-SHA256 (210.000 iteraciones).
4. Serializar JSON de plainState -> UTF-8 -> AES-GCM.encrypt(iv, key, bytes).
5. Retornar { format: 'barbell-vault-v1', version: 1, kdf: 'PBKDF2-SHA256', iterations: 210000, salt: b64, iv: b64, ciphertext: b64 }.

Descifrar(envelope, passphrase):
1. Verificar format === 'barbell-vault-v1', salt, iv y ciphertext válidos.
2. Derivar clave con salt e iterations del sobre.
3. Ejecutar AES-GCM.decrypt; si falla autenticación (clave errónea o manipulación), lanzar error controlado 'INVALID_PASSPHRASE'.
4. Parsear JSON resultante y pasarlo por validateStateSchema().
```

### D. Importación Segura de Respaldos JSON (RF-16)
```text
1. Verificar file.size <= 1 MB.
2. Parsear JSON en try/catch; inspeccionar claves peligrosas (__proto__, constructor, prototype).
3. Si isEncryptedVaultPayload(parsed): abrir <dialog> pidiendo contraseña para descifrar.
4. Si es JSON plano: ejecutar validateStateSchema(parsed).
5. Solo si ok === true: aplicar estado, persistir (cifrado si bóveda activa) y re-renderizar.
6. En cualquier error: mostrar toast de error descriptivo y mantener estado previo intacto.
```

---

## 4. Interfaz, Diseño Visual y Componentes del DOM

Siguiendo las guías de **Modern Web Guidance**, **frontend-design** y `plantilla_base_apps_skill_md.md`:

- **Dirección estética ("Private Barbell Cockpit"):**
  - **Modo Oscuro (default):** Canvas `#090E1A`, tarjetas `#111827`, bordes `#1F2937`, texto `#F8FAFC`, secundario `#94A3B8`, acento Barbell `#10B981`, DAP `#3B82F6`, Preexistente/Alerta `#F59E0B`, Negativo `#F43F5E`.
  - **Modo Claro:** Canvas `#F8F9FA`, superficies `#FFFFFF`, bordes `#E2E8F0`, tinta `#0F172A`, secundario `#475569`, acentos reforzados AA (`#047857`, `#1D4ED8`, `#B45309`, `#BE123C`).
  - **Tipografía:** `Inter` con `font-variant-numeric: tabular-nums` en todas las cifras financieras.
- **Encabezado (`<header>`):** Identidad compacta, input numérico de BTC Actual + botón "Actualizar BTC" (Binance API con indicador de carga), y controles de barra: Modo Privacidad (ojo), Bóveda (candado), Tema Claro/Oscuro, Imprimir PDF, Exportar (JSON/CSV), Importar JSON, Restaurar Base.
- **Pestañas accesibles (`role="tablist"`):** 6 botones `<button type="button" role="tab" aria-selected="...">` en fila horizontal desplazable (`scrollIntoView`), indicador visual con borde inferior `::after` (cumple WCAG 1.4.1 sin depender solo del color) y soporte de teclado `ArrowLeft`/`ArrowRight`/`Home`/`End`.
- **Tablas responsivas:** Envueltas en `<div class="table-wrapper" tabindex="0" role="region" aria-labelledby="...">` con encabezados `sticky`, `<th scope="col">` y `<th scope="row">`.
- **Modales nativos (`<dialog>`):**
  - `#resetModal`: confirmación de restauración con `autofocus` en "Cancelar".
  - `#confirmDeleteModal`: confirmación genérica para eliminar P2P o compra BTC.
  - `#editModal`: edición segura de registros P2P.
  - `#vaultModal`: activar/desactivar/cambiar PIN, configurar auto-bloqueo, bloquear ahora, o desbloquear al iniciar/importar respaldo cifrado.
  - Todos usan `showModal()`, `overscroll-behavior: contain` en `dialog:modal` y `dialog::backdrop`, y limpian `dialog.returnValue = ''` en `close`.
- **Notificaciones Toast:** Contenedor `<div role="region" aria-label="Notificaciones" aria-live="polite">` con botón de cierre accesible (sin superponerse a modales abiertos).
- **Construcción segura del DOM:** Todo render dinámico usa un helper `el(tag, attrs, children)` que asigna texto exclusivamente mediante `textContent` / `createTextNode`. Cero `innerHTML` con datos de negocio.
- **Pie de página (`<footer>`):** Firma institucional obligatoria: `Análisis/Diseño de Andrés Aguiar | Santiago de Chile • Bitácora Estrategia Barbell (Datos locales)`.

---

## 5. Decisiones Técnicas y Alternativas Descartadas

1. **Construcción programática del DOM (`createElement` + `textContent`) en lugar de `innerHTML` con escape manual:**
   - *Alternativa descartada:* Mantener template literals en `innerHTML` aplicando `escapeHtml()`. Rechazada porque un único campo olvidado reintroduce XSS; construir nodos DOM elimina la clase de vulnerabilidad por construcción.
2. **CSP restrictivo + configuración Tailwind en archivo externo (`assets/js/tailwind-config.js`):**
   - *Alternativa descartada:* Dejar `<script>tailwind.config = ...</script>` inline en `index.html`, lo cual obligaría a debilitar `script-src` con `'unsafe-inline'`. Externalizar la config mantiene `script-src` sin `'unsafe-inline'`.
3. **Web Crypto nativo (`AES-GCM` + `PBKDF2-SHA256`) sin librerías externas de criptografía:**
   - *Alternativa descartada:* Importar CryptoJS por CDN. Rechazada por peso innecesario, menor auditoría y porque Web Crypto es nativo, estándar FIPS/W3C, autenticado (AEAD) y 100% testeable en Node 22 (`globalThis.crypto.subtle`).
4. **Emparejamiento por `kind: "dca" | "dip"` en compras BTC:**
   - *Alternativa descartada:* Emparejar `dcaSchedule[idx]` con `btcPurchases[idx]` (bug del HTML original). Rechazada porque cualquier compra de caída ejecutada antes de terminar los 5 tramos DCA corrompe la tabla del calendario.
5. **Consulta manual bajo demanda al endpoint público de Binance (`BTCUSDT`):**
   - *Alternativa descartada:* Polling automático cada X segundos. Rechazada para respetar la naturaleza local-first, evitar tráfico innecesario y no sobreescribir simulaciones manuales de precio que el usuario quiera probar.
6. **Publicación Zero-PII en GitHub Pages (`bitacora-barbell`) + respaldo local real excluido de Git:**
   - *Alternativa descartada:* Subir cuentas bancarias y saldos reales a un repositorio público o reescribir un historial antiguo que ya tuvo datos reales. Rechazada para garantizar confidencialidad absoluta y habilitar HTTPS nativo para Web Crypto AES-GCM.

---

## 6. Estrategia de Pruebas y Cobertura de RF (`node --test`)

- **`tests/barbell.test.js`:**
  - RF-1, RF-3, RF-12: Verifica exactitud de `computeMetrics` sobre el estado base (`itauPostDap`, `btcNetTotal`, `avgBtcEffective`, `usdtRemaining`, `btcPnlUsdt`) y garantiza que modificar `preexisting` NO altera ninguna métrica Barbell.
  - RF-4, RF-5, RF-6: Verifica totales de DAP 1–9, detección de DAP 5 y DAP 6 renovables pendientes y cambio de estado al marcar "Renovación desactivada" o "Rescatado".
  - RF-7, RF-8: Verifica alta, edición y eliminación de compras P2P, recálculo de flujo Itaú y caja USDT, y rechazo de montos <= 0.
  - RF-9, RF-10, RF-11: Verifica registro de compra DCA (descuenta Earn) vs. compra de Reserva de Caída (descuenta Spot bloqueado y marca reserva como Ejecutada), eliminación con reversión exacta y cálculo de los 5 hitos Take-Profit.
  - RF-19: Verifica generación de CSV escapando correctamente comas, comillas e inyección de fórmulas (`=`, `+`, `-`, `@`).
- **`tests/security.test.js`:**
  - RF-15: Verifica `sanitizeText` contra payloads `<script>`, atributos `onerror` y exceso de longitud.
  - RF-16: Verifica `validateStateSchema` aceptando estado válido y rechazando JSON corrupto, montos `NaN`/negativos, tamaño > 1 MB y objetos con `__proto__`/`constructor`/`prototype`.
  - RF-18: Verifica ciclo completo `encryptVaultPayload` → `decryptVaultPayload` con Web Crypto real en Node 22, fallo controlado con contraseña incorrecta, fallo ante ciphertext alterado (integridad AEAD), validación de longitud mínima de PIN (>= 6) y tolerancia de `safeStorageGet/Set` cuando `localStorage` lanza excepciones.
- **Validación visual e interactiva (Fase 6):** Inspección en navegador real (escritorio y móvil `390×844px`), tema Claro/Oscuro, Modo Privacidad, Bóveda, modales `<dialog>`, sin errores en consola ni violaciones CSP.
