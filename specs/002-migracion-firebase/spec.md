# Spec 002 — Migración a Firebase con Autenticación y Cifrado E2EE en la Nube

Estado: implementada

## 1. Contexto y Objetivo
Migrar la persistencia de la **Bitácora Estrategia Barbell** hacia la nube mediante **Firebase Authentication** y **Cloud Firestore** para permitir acceso seguro multi-dispositivo (escritorio y móvil) desde GitHub Pages HTTPS, garantizando aislamiento estricto por usuario autenticado y **cifrado de extremo a extremo (E2EE)** con la clave maestra de la Bóveda antes de enviar cualquier dato financiero a la nube.

## 2. Usuarios y Roles
- **Inversionista Autenticado (cada usuario con su propio identificador único):** Inicia sesión con Google o Correo/Contraseña, migra o importa su bitácora, la cifra con su clave maestra local (E2EE) y sincroniza sus cambios en tiempo real entre dispositivos.
- **Visitante sin Sesión:** Visualiza exclusivamente la Plantilla Demo local sin acceso a ningún dato en la nube.

## 3. Historias de Usuario
- **HU-1**: Como inversionista, quiero iniciar sesión con mi cuenta de Google o Correo/Contraseña para acceder a mi bitácora desde cualquier navegador sin depender únicamente del almacenamiento de un solo equipo.
- **HU-2**: Como inversionista, quiero que mis datos financieros se cifren localmente (E2EE) antes de guardarse en la nube para que ningún tercero —ni siquiera con acceso a la base de datos— pueda leer mis cuentas, montos o saldos sin mi clave maestra.
- **HU-3**: Como inversionista, quiero migrar en un clic mi respaldo local verificado (o archivo JSON) hacia mi cuenta en la nube, resolviendo de forma explícita cualquier conflicto si ya existen datos guardados en la nube.
- **HU-4**: Como inversionista, quiero que al cerrar sesión se limpien los datos privados del navegador actual y se muestre la Plantilla Demo para proteger mi privacidad en equipos compartidos.

## 4. Definiciones y Glosario
- **Sobre E2EE en la Nube**: Estructura cifrada (`barbell-vault-v1`: `salt`, `iv`, `ciphertext`, `iterations`, `kdf`) acompañada solo de metadatos técnicos no sensibles (`schemaVersion`, `updatedAt`, `encrypted: true`).
- **Aislamiento por Propietario**: Regla de acceso del servidor donde cada usuario autenticado solo puede leer, crear, actualizar o eliminar su propio documento privado (`users/{uid}/barbell/state`).

## 5. Requisitos Funcionales (EARS)

### Autenticación Multi-Usuario
- **RF-22**: EL SISTEMA ofrece inicio de sesión y registro mediante Google Sign-In y Correo/Contraseña desde un diálogo modal accesible, mostrando el estado de sesión en la barra superior.
- **RF-23**: CUANDO un usuario cierra sesión, EL SISTEMA detiene la suscripción en tiempo real, borra de memoria y del almacenamiento local los datos financieros privados y restablece la vista a la Plantilla Demo.

### Cifrado E2EE Obligatorio en Nube y Sincronización
- **RF-24**: EL SISTEMA cifra todo estado financiero localmente mediante AES-GCM-256 + PBKDF2-SHA256 antes de escribirlo en la nube; SI el usuario autenticado aún no ha configurado una clave maestra E2EE, ENTONCES EL SISTEMA le solicita definirla antes de activar la sincronización en la nube y jamás sube montos financieros en texto plano.
- **RF-25**: CUANDO el usuario autenticado guarda un cambio (P2P, BTC, DAP, precio BTC o importación JSON) con la bóveda E2EE desbloqueada, EL SISTEMA cifra el estado, lo persiste en su documento privado en la nube y actualiza el indicador visual de sincronización (`Sincronizando` → `Sincronizado`).
- **RF-26**: MIENTRAS el usuario mantiene sesión iniciada y bóveda desbloqueada, EL SISTEMA escucha actualizaciones remotas en tiempo real, descifra y valida el sobre recibido y actualiza la interfaz sin perder la integridad del esquema.
- **RF-27**: SI existe un sobre cifrado en la nube al iniciar sesión en un dispositivo nuevo (o con la bóveda bloqueada), ENTONCES EL SISTEMA muestra la pantalla de desbloqueo de bóveda para descifrar los datos remotos con la clave maestra del usuario.

### Migración de Datos Locales / Respaldo Real y Manejo de Conflictos
- **RF-28**: CUANDO un usuario inicia sesión y su espacio en la nube está vacío, EL SISTEMA permite migrar a la nube en un clic los datos actualmente cargados en el navegador o importar directamente un archivo JSON de respaldo local (como el respaldo real del 20/12/2026) cifrándolo antes de subirlo.
- **RF-29**: SI al iniciar sesión coexisten datos cifrados en la nube y cambios locales previos en el dispositivo, ENTONCES EL SISTEMA solicita confirmación explícita al usuario para elegir entre usar los datos de la nube o sobrescribir la nube con los datos locales.

### Seguridad de Servidor y Resiliencia Offline
- **RF-30**: EL SISTEMA aplica reglas de seguridad en el servidor que rechazan todo acceso anónimo, restringen lectura y escritura estrictamente al propietario (`uid`), validan la estructura y tipos del sobre cifrado y limitan el tamaño de los campos.
- **RF-31**: SI la conexión a internet falla o el servicio de nube no responde temporalmente, ENTONCES EL SISTEMA conserva el sobre cifrado en el almacenamiento local, indica estado `Sin conexión (guardado local)` y resincroniza al restablecerse la conectividad.

## 6. Requisitos No Funcionales
- **RNF-6 (Zero-PII en código fuente):** Ningún dato financiero personal ni secreto de servidor se incluye en el repositorio; la configuración pública de cliente Firebase es segura y protegida por reglas de servidor.
- **RNF-7 (Compatibilidad GitHub Pages y Cero Compilación):** Carga de SDK Firebase mediante módulos ES oficiales sin bundlers, respetando política CSP endurecida.
- **RNF-8 (Accesibilidad y estética consistente):** Todos los diálogos de autenticación y migración usan `<dialog>` nativo con contraste WCAG AA en tema Claro y Oscuro.

## 7. Casos Límite y Manejo de Errores
- Error `auth/unauthorized-domain` si el dominio no está autorizado: mensaje claro orientando al administrador.
- Error `auth/popup-closed-by-user`, `auth/wrong-password`, `auth/invalid-credential`, `auth/email-already-in-use`, `auth/weak-password`: mensajes accionables en español sin exponer trazas técnicas.
- Contraseña maestra E2EE incorrecta al descifrar el sobre remoto: bloquear acceso a los datos con aviso claro sin sobrescribir la nube.
- Sobre remoto corrupto o manipulado: rechazar descifrado y ofrecer restaurar desde respaldo JSON local.
- Usuario sin conexión al iniciar sesión o al editar: degradación limpia a operación local cifrada.

## 8. Fuera de Alcance
- Recuperación de clave maestra E2EE olvidada desde el servidor (por diseño Zero-Knowledge, la clave nunca abandona el navegador).
- Roles administrativos multi-usuario o compartición de carteras entre cuentas distintas.
- Cloud Functions o backends Node.js adicionales.

## 9. Criterios de Finalización (DoD)
- [x] Proyecto Firebase aprovisionado (`bitacora-barbell-app`) con Auth (Google + Email/Password) y Cloud Firestore operativo.
- [x] Reglas `firestore.rules` creadas por el especialista `firestore-rules-author` y desplegadas.
- [x] Todos los RF-22 a RF-31 cubiertos y verificados mediante pruebas unitarias `node --test` (100% en verde) y auditoría de seguridad Zero-PII/CSP.
- [x] Documentación, `memory.md` y GitHub Pages (`bitacora-barbell`) actualizados.
