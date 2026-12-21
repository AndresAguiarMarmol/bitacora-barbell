# Tareas — Spec 001 (Bitácora Estrategia Barbell)

- [x] **T1. Limpiar restos de plantilla `cv-web` y crear fuente de datos base (`assets/js/data.js`).** RF-1, RF-4, RF-12, RF-20
  - Hecho cuando: Los archivos residuales (`i18n.js`, `search.js`, `tests/i18n.test.js`, `tests/search.test.js`) hayan sido eliminados y `assets/js/data.js` exporte `BARBELL_BASE_STATE` utilizable en navegador y Node.

- [x] **T2. Implementar módulo de seguridad y bóveda cifrada (`assets/js/security.js`) con TDD.** RF-15, RF-16, RF-18, RNF-3
  - Hecho cuando: `node --test tests/security.test.js` pase al 100% verificando sanitización anti-XSS, validación estricta de esquema JSON (anti-Prototype Pollution y límite 1 MB), cifrado/descifrado `AES-GCM` + `PBKDF2`, rechazo de clave incorrecta y almacenamiento resiliente.

- [x] **T3. Implementar lógica financiera pura (`assets/js/barbell.js`) con TDD.** RF-1, RF-3, RF-4, RF-5, RF-6, RF-7, RF-8, RF-9, RF-10, RF-11, RF-12, RF-19
  - Hecho cuando: `node --test tests/barbell.test.js` pase al 100% cubriendo KPIs Barbell, aislamiento estricto de Cartera Preexistente, alertas y estados DAP, CRUD P2P, compras BTC (DCA vs. Reserva en Caídas), reversión al eliminar, escalera Take-Profit y exportación CSV anti-formula-injection.

- [x] **T4. Construir estructura semántica segura (`index.html`), config externa (`assets/js/tailwind-config.js`) y estilos (`assets/css/custom.css`).** RF-17, RF-19, RF-20, RF-21, RNF-1, RNF-2, RNF-5
  - Hecho cuando: `index.html` incluya CSP sin scripts inline, SRI en librerías CDN, `<meta name="color-scheme">`, 6 pestañas ARIA, tablas con región accesible, 4 modales `<dialog>` nativos, estilos Claro/Oscuro, Modo Privacidad, `@media print` y footer oficial `Análisis/Diseño de Andrés Aguiar | Santiago de Chile`.

- [x] **T5. Implementar controlador DOM seguro, tablas y gráficos Chart.js (`assets/js/main.js` — núcleo visual y CRUD).** RF-1..RF-13, RF-15, RF-20
  - Hecho cuando: Todas las vistas (Resumen, DAP, P2P, DCA/Reservas, Cartera Preexistente, Take-Profit) y los 3 gráficos se rendericen sin `innerHTML` inseguro, y funcionen las altas, ediciones, eliminaciones, gestión DAP 5/6 y restauración base con confirmación modal.

- [x] **T6. Integrar seguridad interactiva, privacidad, precio BTC en vivo, tema y exportación (`assets/js/main.js` — utilidades).** RF-14, RF-16, RF-17, RF-18, RF-19, RF-21
  - Hecho cuando: Funcionen el Modo Privacidad persistente, la Bóveda cifrada (activar/bloquear/desbloquear/cambiar clave/auto-bloqueo/respaldo cifrado), la importación validada JSON, la exportación JSON/CSV, la consulta manual a Binance API con fallback y el cambio de tema Claro/Oscuro sincronizado con los gráficos.

- [x] **T7. Validación integral RF por RF (tests, navegador escritorio/móvil, seguridad e impresión).** RF-1..RF-21, RNF-1..RNF-5
  - Hecho cuando: `node --test tests/*.test.js` pase al 100%, la inspección en navegador (`1280×800` y `390×844`) confirme cero errores de consola/CSP, todos los RFs verificados y `spec.md` actualizado a `implementada`.

- [x] **T8. Documentar (`README.md`, `.gitignore`, `memory.md`) y publicar con arquitectura Zero-PII en GitHub Pages.**
  - Hecho cuando: El repositorio público limpio `AndresAguiarMarmol/bitacora-barbell` (sin PII) esté publicado en GitHub Pages HTTPS, los datos reales queden protegidos en `*.backup.json` fuera de Git y `memory.md` refleje la versión final.
