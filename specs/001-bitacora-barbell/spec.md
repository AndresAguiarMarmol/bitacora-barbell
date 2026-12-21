# Spec 001 — Bitácora Estrategia Barbell (Itaú & Binance)

Estado: implementada

## 1. Contexto y Objetivo
Gestionar, auditar y proyectar con precisión la **Estrategia Barbell** financiada mediante crédito bancario y ejecutada en dos pilares: cobertura conservadora mediante escalera de Depósitos a Plazo (DAP 1 al 9) y exposición asimétrica en Bitcoin Spot en Binance (70% DCA en 15 días + 30% reserva oportunista en caídas), manteniendo un aislamiento contable absoluto respecto de la Cartera Preexistente del inversionista y protegiendo la integridad y confidencialidad de los datos financieros.

## 2. Usuarios y Roles
- **Inversionista Propietario (Andrés Aguiar)**: Registra operaciones P2P y compras de BTC, consulta KPIs, actualiza el precio de BTC, gestiona vencimientos/renovaciones de DAP, protege el acceso a sus datos y genera respaldos o reportes impresos.

## 3. Historias de Usuario
- **HU-1**: Como inversionista, quiero ver un resumen consolidado con mis KPIs, gráficos y posición activa Barbell aislada de mi cartera preexistente para tomar decisiones sin distorsionar mi precio promedio ni mi PnL.
- **HU-2**: Como inversionista, quiero monitorear mi escalera DAP (1 al 9) con alertas claras para los depósitos renovables (DAP 5 y DAP 6) y poder marcar su estado de gestión para no omitir ningún vencimiento de cuota.
- **HU-3**: Como inversionista, quiero registrar, editar y eliminar fondeos P2P y compras BTC (distinguiendo compras DCA de órdenes límite en caídas y registrando comisiones) para mantener mi bitácora conciliada en todo momento.
- **HU-4**: Como inversionista, quiero actualizar el precio de BTC manualmente o con un clic desde el mercado para recalcular en tiempo real mi PnL flotante y la escalera Take-Profit.
- **HU-5**: Como inversionista, quiero proteger mis cifras con un modo privacidad de un clic, una bóveda cifrada opcional con PIN/contraseña, validación estricta al importar respaldos y exportación segura en JSON/CSV/PDF.

## 4. Definiciones y Glosario
- **Estrategia Barbell**: Capital derivado exclusivamente del crédito bancario asignado, dividido en Escalera DAP y capital crypto Barbell (BTC Spot + caja USDT Spot/Earn).
- **Cartera Preexistente**: Activos que ya existían en Binance antes del inicio de la estrategia (BTC en Earn Flexible, SOL y XRP). Se exhibe solo como referencia visual y queda excluida de todos los cálculos Barbell.
- **Precio Promedio Efectivo Neto**: Cociente entre el total de USDT invertidos en compras BTC Barbell y la suma del BTC neto recibido (descontadas comisiones).
- **Bóveda Cifrada**: Mecanismo opcional que cifra los datos guardados en el dispositivo y los archivos de respaldo mediante una clave definida por el usuario, bloqueando la visualización mientras permanezca cerrada.
- **Modo Privacidad**: Estado visual que oculta o difumina montos monetarios y cantidades de activos en pantalla sin alterar los datos subyacentes.

## 5. Requisitos Funcionales (EARS)

### Panel Resumen y Métricas Financieras
- **RF-1**: EL SISTEMA calcula y presenta los KPIs de la Estrategia Barbell (Saldo Itaú Post-DAP y referencia Pre-DAP, BTC Spot neto Barbell con costo promedio efectivo neto, Caja USDT Barbell con tipo de cambio promedio CLP/USDT real, y PnL flotante Barbell en USDT y CLP equivalente) excluyendo estrictamente la Cartera Preexistente.
- **RF-2**: EL SISTEMA muestra tres gráficos actualizados dinámicamente según el estado vigente: Asignación del Crédito Itaú, Separación Barbell vs. Cartera Preexistente, y Progreso de Fondeo P2P.
- **RF-3**: EL SISTEMA muestra en la tabla de Posición Activa Barbell el desglose de BTC Spot (indicando dinámicamente cuántas compras han sido ejecutadas), USDT bloqueado en órdenes límite de caída y USDT disponible en Earn Flexible.

### Gestión de Escalera DAP (1 al 9)
- **RF-4**: EL SISTEMA despliega los 9 Depósitos a Plazo con fecha de inicio, vencimiento, capital, ganancia, monto final, excedente respecto de la cuota mensual configurada, tasa mensual, código de documento cuando exista y tipo (Fijo o Renovable), junto con los 4 KPIs agregados de la escalera.
- **RF-5**: MIENTRAS existan depósitos marcados como Renovables cuya desactivación de renovación o rescate aún no haya sido confirmada (DAP 5 y DAP 6), EL SISTEMA mantiene visible una alerta destacada en la parte superior indicando los depósitos pendientes.
- **RF-6**: CUANDO el usuario marca un depósito renovable como "Renovación desactivada" o cualquier depósito como "Rescatado", EL SISTEMA persiste el nuevo estado y actualiza el indicador visual y la alerta superior.

### Fondeo P2P y Flujo CLP Itaú
- **RF-7**: CUANDO el usuario registra una compra P2P válida (etiqueta, monto CLP > 0, USDT > 0), EL SISTEMA la añade al historial con la fecha actual, suma los USDT a la caja disponible, descuenta el CLP del saldo pendiente planificado y recalcula el flujo Itaú y tipo de cambio promedio.
- **RF-8**: CUANDO el usuario edita o elimina un registro P2P existente (previa confirmación en diálogo modal para eliminación), EL SISTEMA recalcula consistentemente los saldos Itaú, el total P2P y la caja USDT.

### Compras DCA, Reservas en Caídas y Take-Profit
- **RF-9**: CUANDO el usuario registra una compra de BTC Spot eligiendo el tipo de operación ("DCA" o "Reserva en Caída") con USDT invertidos > 0, precio > 0, BTC bruto o neto > 0 y comisión opcional (>= 0), EL SISTEMA descuenta los USDT del fondo correspondiente (Earn disponible para DCA; Spot bloqueado para Reserva en Caída), vincula la operación sin desincronizar el calendario DCA y recalcula el precio promedio efectivo neto y la escalera Take-Profit.
- **RF-10**: CUANDO el usuario marca una orden límite de Reserva en Caída (-5%, -10% o -15%) como ejecutada o elimina una compra BTC existente (previa confirmación modal), EL SISTEMA actualiza el estado de la reserva, los saldos USDT/BTC y los cálculos derivados.
- **RF-11**: EL SISTEMA calcula dinámicamente la Escalera Take-Profit en 5 hitos (+20%, +40%, +60%, +80%, +100% sobre el precio promedio efectivo neto Barbell), vendiendo 20% de la posición BTC actual en cada hito e informando precio objetivo, BTC a vender e ingreso estimado en USDT.

### Cartera Preexistente y Precio BTC
- **RF-12**: EL SISTEMA presenta la pestaña Cartera Preexistente con etiqueta explícita "EXCLUIDA" y actualiza la valoración referencial del BTC preexistente cuando cambia el precio actual de BTC, sin alterar ninguna métrica de la Estrategia Barbell.
- **RF-13**: CUANDO el usuario modifica manualmente el precio actual de BTC (> 0), EL SISTEMA guarda el valor y recalcula KPIs, tablas, gráficos y Cartera Preexistente de inmediato.
- **RF-14**: CUANDO el usuario pulsa "Actualizar BTC", EL SISTEMA consulta el precio vigente de BTC/USDT desde el mercado público, actualiza el precio actual y notifica el resultado; SI la consulta falla o excede el tiempo límite, ENTONCES EL SISTEMA informa el fallo de forma clara y conserva intacto el último precio válido.

### Seguridad, Privacidad, Respaldos y Experiencia de Usuario
- **RF-15**: EL SISTEMA neutraliza toda entrada de texto del usuario y todo archivo importado impidiendo la ejecución de código embebido o inyección de etiquetas en la interfaz.
- **RF-16**: CUANDO el usuario importa un archivo de respaldo, EL SISTEMA valida su tamaño máximo (1 MB), formato, estructura completa, tipos numéricos y ausencia de claves maliciosas antes de aplicarlo; SI el archivo es inválido, ENTONCES EL SISTEMA rechaza la importación con un mensaje explicativo y preserva los datos actuales sin cambios.
- **RF-17**: CUANDO el usuario activa el Modo Privacidad, EL SISTEMA oculta visualmente todos los montos monetarios y cantidades de activos en pantalla y recuerda dicha preferencia entre sesiones hasta que el usuario la desactive.
- **RF-18**: DONDE el usuario habilite la Bóveda Cifrada configurando un PIN o contraseña (mínimo 6 caracteres), EL SISTEMA cifra los datos almacenados localmente y solicita desbloqueo al abrir la aplicación o tras exceder el tiempo de inactividad configurado; además permite bloquear manualmente, cambiar la clave, desactivar la bóveda y exportar respaldos en formato cifrado o plano.
- **RF-19**: CUANDO el usuario selecciona exportar datos, EL SISTEMA permite descargar respaldo completo en formato estructurado (plano o cifrado) y hoja tabular de operaciones (CSV), así como imprimir un reporte legible adaptado a papel.
- **RF-20**: CUANDO el usuario solicita "Restaurar Base", EL SISTEMA exige confirmación explícita en un diálogo modal con foco inicial en la acción segura ("Cancelar") antes de restablecer la plantilla base.
- **RF-21**: EL SISTEMA permite alternar entre tema Claro y Oscuro persistiendo la preferencia del usuario y manteniendo contraste legible en tablas, formularios y gráficos.

## 6. Requisitos No Funcionales
- **RNF-1 (Accesibilidad)**: Contraste mínimo 4.5:1 (WCAG AA) en tema Claro y Oscuro, navegación completa por teclado (incluidas pestañas y modales), sin depender únicamente del color para indicar estados activos.
- **RNF-2 (Responsividad)**: Adaptación fluida desde 360px (móvil) hasta pantallas de escritorio, sin desbordamiento horizontal de página.
- **RNF-3 (Persistencia resiliente)**: Operación garantizada incluso si el almacenamiento local del navegador está restringido o lleno, informando al usuario sin detener la aplicación.
- **RNF-4 (Privacidad de red)**: Cero envío de datos financieros o telemetría a servicios externos; la única comunicación de red opcional es la lectura manual del precio público de BTC/USDT.
- **RNF-5 (Autoría visual)**: Pie de página institucional presente y visible con la firma oficial `Análisis/Diseño de Andrés Aguiar | Santiago de Chile`.

## 7. Casos Límite y Manejo de Errores
- Archivo importado corrupto, no JSON, mayor a 1 MB, con campos faltantes, números negativos/`NaN`/`Infinity`, o claves reservadas (`__proto__`, `constructor`, `prototype`).
- Texto ingresado en etiquetas con etiquetas HTML o scripts (`<img src=x onerror=alert(1)>`).
- Precio de BTC ingresado como `0`, negativo o vacío.
- Registro de compra P2P o BTC cuyo monto supera el saldo disponible (advertencia explícita sin generar saldos negativos incoherentes).
- Entorno de ejecución sin soporte criptográfico del navegador al intentar activar la Bóveda: informar claramente cómo abrir en contexto seguro sin bloquear el uso normal de la app.
- Ingreso de PIN/contraseña incorrecto al desbloquear bóveda o importar respaldo cifrado: mensaje claro y sin corromper los datos cifrados.
- Almacenamiento local bloqueado o cuota excedida (`QuotaExceededError`): mantener operación en memoria con aviso visible.
- Impresión con Modo Privacidad activo o tema oscuro activo: forzar fondos claros en papel y advertir si los montos están ocultos.

## 8. Fuera de Alcance
- Conexión con APIs privadas autenticadas de Binance o Itaú (lectura automática de cuentas o ejecución real de órdenes).
- Base de datos remota, cuentas multiusuario o sincronización en la nube.
- Gestión fiscal/tributaria (declaración SII) o conversión automática multi-divisa distinta a CLP/USDT/USD.

## 9. Criterios de Finalización (DoD)
- [x] Todos los Requisitos Funcionales (RF-1 a RF-21) verificados mediante pruebas automatizadas y auditoría estructural.
- [x] Suite de pruebas unitarias pasando al 100% en verde (`16/16` en `node --test tests/*.test.js`).
- [x] Cero sinks DOM peligrosos, cero scripts inline, CSP/SRI verificados y diseño responsivo Claro/Oscuro e impresión implementados.
- [x] Documentación y memoria del proyecto actualizadas y repositorio privado creado y publicado en GitHub.

## 10. Dudas Abiertas
Ninguna. Todas las decisiones de alcance, privacidad, bóveda cifrada y precio BTC fueron confirmadas por el usuario el 20/12/2026.
