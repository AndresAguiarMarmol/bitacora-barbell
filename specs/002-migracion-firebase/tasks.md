# Tareas — Spec 002 (Migración a Firebase + E2EE)

- [x] **T1. Aprovisionar proyecto Firebase (`bitacora-barbell-app`), App Web, Auth (Google + Email/Password) y Cloud Firestore.** RF-22, RF-30
  - Hecho cuando: El proyecto Firebase exista, `assets/js/firebase-config.js` contenga la configuración real del Web App, Firestore esté provisionado y Auth (Google + Email/Password) esté configurado.

- [x] **T2. Diseñar `firestore.rules` vía subagente `firestore-rules-author` y desplegar reglas.** RF-24, RF-30
  - Hecho cuando: `firestore.rules` haya sido redactada por `firestore-rules-author` exigiendo autenticación, propiedad `uid` y sobre E2EE válido, y desplegada con éxito en Firebase.

- [x] **T3. Implementar lógica de sincronización y adaptador Firebase (`assets/js/cloud-sync.js`) con TDD.** RF-22..RF-31
  - Hecho cuando: `node --test tests/cloud-sync.test.js` pase al 100% verificando construcción/validación de sobres E2EE, resolución de conflictos, mapeo de errores Auth y ciclo cifrado/descifrado real.

- [x] **T4. Integrar UI de cuenta, migración E2EE, resolución de conflictos y CSP en `index.html`, `assets/css/custom.css` y `assets/js/main.js`.** RF-22..RF-31, RNF-7, RNF-8
  - Hecho cuando: Los modales `<dialog>` de autenticación y conflictos, el indicador de estado de nube, la migración en 1 clic desde JSON local y el cierre de sesión limpio funcionen sin sinks XSS ni scripts inline.

- [x] **T5. Validar suite completa (`node --test tests/*.test.js`), actualizar `AGENTS.md`, `README.md` y `memory.md`, y publicar en GitHub Pages.** RF-22..RF-31, RNF-6
  - Hecho cuando: Toda la suite pase al 100% (incluyendo Zero-PII y CSP), `memory.md` esté actualizado y los cambios estén desplegados en `origin/main` (`https://andresaguiarmarmol.github.io/bitacora-barbell/`).
