# AGENTS.md — Bitácora Estrategia Barbell (Itaú & Binance)

Guía para agentes de IA que trabajen en este proyecto.

## Memoria del proyecto (`memory.md`) — OBLIGATORIO
`memory.md` guarda todo lo que debe preservarse entre sesiones: el esquema de datos (`BARBELL_BASE_STATE`), claves de `localStorage`, decisiones de seguridad/arquitectura vigentes y el historial de cambios.

1. **Al empezar cualquier tarea:** leer `memory.md` y `docs/constitution.md` completos antes de tocar código.
2. **Durante la tarea:** respetar la separación estricta entre Estrategia Barbell y Cartera Preexistente, y mantener la integridad del esquema de estado en `assets/js/data.js` y su validador en `assets/js/security.js`.
3. **Al terminar cualquier tarea que cambie algo:** actualizar `memory.md`:
   - Sección 1 si cambia el esquema de datos o las claves de `localStorage`.
   - Sección 2 si se toma, cambia o elimina una decisión arquitectónica, visual o de seguridad.
   - Sección 3: añadir arriba una entrada con la fecha y un resumen breve del cambio.
4. Si `memory.md` y el código no coinciden, avisar al usuario antes de seguir.

---

## Descripción del proyecto
Aplicación web local-first para gestionar, auditar y dar seguimiento a la **Estrategia Barbell (Itaú & Binance)** de Andrés Aguiar:
- Escalera de Depósitos a Plazo (DAP 1 al 9) con alertas de renovación (DAP 5 y DAP 6).
- Flujo de cuenta corriente Itaú y fondeo P2P (CLP → USDT).
- Compras escalonadas de BTC Spot (70% DCA 15 días + 30% Reserva en caídas -5%/-10%/-15%).
- Escalera Take-Profit (5 hitos × 20% sobre precio promedio efectivo neto).
- Aislamiento estricto de la Cartera Preexistente (BTC Earn, SOL, XRP).
- Seguridad cliente: anti-XSS, CSP, validación de esquema JSON, Modo Privacidad y Bóveda cifrada opcional (AES-GCM + PBKDF2).

---

## Stack y restricciones técnicas
- **HTML5 semántico:** `index.html` con política CSP, metadatos `<meta name="color-scheme">` y `<footer>` obligatorio (`Análisis/Diseño de Andrés Aguiar | Santiago de Chile`).
- **Tailwind CSS vía CDN:** Configurado en archivo externo `assets/js/tailwind-config.js` (sin scripts inline) con `darkMode: 'class'`.
- **CSS personalizado:** `assets/css/custom.css` con variables `:root` (claro/oscuro), numerales tabulares, modo privacidad, `<dialog>` nativo, tablas responsivas y `@media print`.
- **JavaScript Vanilla modular (sin compilación ni bundlers):**
  - `assets/js/data.js`: Fuente única de la verdad (`BARBELL_BASE_STATE` demo Zero-PII y constantes de esquema).
  - `assets/js/barbell.js`: Lógica financiera pura, cálculos de métricas, mutaciones inmutables y exportación CSV (exportación dual navegador + Node para `node --test`).
  - `assets/js/security.js`: Sanitización, validación estricta de esquema JSON, protección contra Prototype Pollution, y cifrado/descifrado Web Crypto (`AES-GCM` + `PBKDF2`).
  - `assets/js/firebase-config.js`: Configuración pública del Web App Firebase (`bitacora-barbell-app`).
  - `assets/js/cloud-sync.js`: Sobres Zero-Knowledge E2EE para Firestore, resolución de conflictos y adaptador dinámico ESM sobre Firebase Web SDK v11.
  - `assets/js/main.js`: Hidratación segura del DOM (sin `innerHTML` inseguro), gráficos Chart.js, modales `<dialog>`, tema, privacidad, bóveda, sincronización Firebase E2EE y consulta opcional de precio BTC desde Binance.
- **Firebase (`firebase.json`, `.firebaserc`, `firestore.rules`, `firestore.indexes.json`):** Proyecto `bitacora-barbell-app`, Auth (Google + Email/Password) y Firestore Standard `(default)` con reglas E2EE estrictas por `uid`.
- **Librerías CDN con SRI (versiones pineadas):** Chart.js y Lucide Icons.
- **Pruebas nativas:** `node --test tests/*.test.js` (Node.js 22+).

---

## Seguridad y Privacidad — Reglas Inviolables
- **Prohibido `innerHTML` con datos de usuario o JSON importado:** Construir el DOM con `document.createElement` y `textContent`.
- **Validar toda importación JSON:** Pasar por `validateStateSchema` y rechazar claves peligrosas (`__proto__`, `constructor`, `prototype`) y archivos > 1 MB.
- **Privacidad Zero-PII en repositorio público (GitHub Pages):** El repositorio público `bitacora-barbell` jamás debe contener cuentas bancarias, IDs de órdenes, documentos DAP ni saldos personales reales. Los datos reales se gestionan exclusivamente en archivos locales excluidos en `.gitignore` (`*.backup.json`) e importados a la Bóveda cifrada AES-GCM del navegador.
- **Red externa controlada y E2EE en la nube:** Únicas conexiones permitidas en CSP: lectura opcional de `GET https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT` y servicios oficiales de Firebase (`Auth` + `Cloud Firestore`). Todo dato financiero enviado a Firestore DEBE viajar cifrado con `AES-GCM-256` (`barbell-vault-v1`), exigido también por `firestore.rules`.

---

## Cómo probar
1. **Pruebas unitarias:** Ejecutar `node --test tests/*.test.js` y confirmar 100% en verde.
2. **Navegación y cálculos:** Abrir `index.html` (servidor local o `file://`), recorrer las 6 pestañas y comprobar cero errores en consola y cero violaciones CSP.
3. **CRUD y recálculos:** Agregar/editar/eliminar un fondeo P2P y una compra BTC (DCA y Reserva de Caída), verificar recálculo de KPIs, gráficos y escalera Take-Profit.
4. **Seguridad y privacidad:** Probar Modo Privacidad (blur), activar/bloquear/desbloquear Bóveda con PIN, importar un JSON malformado o con payload `<script>` y verificar rechazo/neutralización segura.
5. **Tema e Impresión:** Probar alternancia Claro/Oscuro (persistente en `localStorage`), exportación JSON/CSV y previsualización `Ctrl + P`.
6. **Vista móvil:** Verificar en emulación `390×844px` que no exista desbordamiento horizontal y las pestañas y tablas sean operables.

---

## Formato de respuesta al terminar una tarea
- Resumen de 3-4 líneas de lo creado o cambiado.
- Pasos para probarlo.
- Decisiones tomadas por cuenta propia que el usuario deba revisar.
- Confirmar que `memory.md` se ha actualizado.
