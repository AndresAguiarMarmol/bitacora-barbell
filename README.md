# Bitácora Estrategia Barbell — Itaú & Binance

Aplicación web **local-first** (sin compilación ni backend) para gestionar, auditar y proyectar una **Estrategia Barbell** combinando cobertura conservadora (Escalera DAP 1 al 9) y exposición asimétrica en Bitcoin Spot (70% DCA 15 días + 30% reserva oportunista en caídas), manteniendo un aislamiento estricto respecto de la Cartera Preexistente.

> **Arquitectura Zero-PII (Privacidad Total):** Este repositorio público solo incluye una **Plantilla Demo**. Tus datos financieros reales jamás salen de tu dispositivo ni se suben a GitHub: se cargan mediante **Importar JSON** en tu navegador y se cifran localmente con **Bóveda AES-GCM-256**.

---

## Cómo migrar tus datos reales a Firebase (Zero-Knowledge E2EE)

1. Abre la aplicación publicada por HTTPS en **GitHub Pages**: https://andresaguiarmarmol.github.io/bitacora-barbell/
2. En Firebase Console (`Authentication > Settings > Authorized domains` del proyecto `bitacora-barbell-app`), verifica que figure el dominio `andresaguiarmarmol.github.io` para habilitar Google Sign-In.
3. En la barra superior pulsa **Nube** e inicia sesión con **Google** o **Correo/Contraseña**.
4. Dentro del modal **Cuenta**, pulsa **Migrar archivo JSON local directamente a Firebase** y selecciona tu respaldo local (`*.backup.json`, excluido de Git en `.gitignore`).
5. Configura tu clave maestra de **Bóveda** (mín. 6 caracteres). Tus datos se cifran localmente con **AES-GCM-256 + PBKDF2-SHA256** antes de subirse a `users/{uid}/barbell/state` en Cloud Firestore (`firestore.rules` rechaza cualquier dato sin cifrar).
6. En cualquier otro dispositivo (celular o PC), inicia sesión con tu misma cuenta y desbloquea la bóveda con tu clave maestra para sincronizar en tiempo real.

---

## Funcionalidades principales

- **Resumen y KPIs en tiempo real:** Saldo bancario Post-DAP y Pre-DAP, BTC Spot Barbell neto con precio promedio efectivo, Caja USDT Barbell (Spot bloqueado + Earn flexible), PnL flotante y 3 gráficos interactivos (Chart.js).
- **Escalera DAP (1 al 9):** Seguimiento de capital, ganancia, monto final, excedente por cuota y gestión activa de alertas para depósitos renovables (**DAP 5** y **DAP 6**).
- **Fondeo P2P & Flujo CLP:** Registro, edición y eliminación de compras P2P con recálculo automático del saldo disponible, tramos pendientes y tipo de cambio promedio real.
- **Compras DCA & Reservas en Caídas (-5% / -10% / -15%):** Diferenciación estricta entre compras **DCA** (descuentan USDT Earn) y **Reservas en Caída** (descuentan USDT Spot bloqueado y actualizan la orden límite), con registro de comisiones BTC e historial completo.
- **Cartera Preexistente (EXCLUIDA):** Visualización referencial de activos preexistentes sin contaminar el precio promedio, PnL ni las metas Take-Profit de la Estrategia Barbell.
- **Escalera Take-Profit:** 5 hitos (+20%, +40%, +60%, +80%, +100% × 20% c/u) recalculados dinámicamente.
- **Precio BTC flexible:** Edición manual instantánea + botón **Live** opcional que consulta `GET https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT` con timeout y fallback seguro.
- **Tema Claro / Oscuro, Exportación y PDF:** Persistencia de tema, exportación JSON (plano o cifrado), exportación CSV (protegida contra inyección de fórmulas) y hoja de impresión limpia (`@media print`).

---

## Seguridad y Privacidad

1. **Zero-PII en código fuente:** Cero cuentas bancarias, montos personales u órdenes reales en el repositorio; validado automáticamente por `tests/integrity.test.js`.
2. **Anti-XSS por construcción:** Cero asignaciones a `innerHTML`/`outerHTML`/`eval`; toda la interfaz se construye mediante nodos DOM (`document.createElement` + `textContent`).
3. **Content Security Policy (CSP) + SRI:** Política CSP sin scripts inline (`tailwind-config.js` externo), `referrer=no-referrer`, `connect-src` restringido exclusivamente a `'self'` y `https://api.binance.com`, y hashes SRI `SHA-384` en Chart.js y Lucide.
4. **Validación estricta de respaldos JSON:** Límite de 1 MB, bloqueo contra *Prototype Pollution* (`__proto__`, `constructor`, `prototype`) y validación completa de tipos y rangos numéricos antes de importar.
5. **Modo Privacidad + Bóveda Cifrada (Web Crypto API):** Difuminado de montos en pantalla y cifrado autenticado `AES-GCM-256` con `PBKDF2-SHA256` (210.000 iteraciones) y auto-bloqueo por inactividad.

---

## Pruebas automatizadas (Node.js 22+)

```powershell
node --test tests/*.test.js
```

---

**Análisis/Diseño de Andrés Aguiar | Santiago de Chile**
