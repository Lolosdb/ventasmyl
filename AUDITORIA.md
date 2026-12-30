# Auditoría Técnica Integral — App Ventas (Android · Orientación Vertical)

**Fecha de auditoría:** 28/12/2026  
**Modo de ejecución:** Solo lectura (sin modificación de código ni ejecución sobre datos vivos del usuario)  
**Plataforma objetivo:** Smartphone Android en orientación vertical (PWA Offline-First + IndexedDB + Google Apps Script / Google Drive)

---

## 1. Resumen Ejecutivo y Estado de Compilación / Pruebas

### 1.1 Compilación y ejecución de pruebas existentes
- **Sistema de compilación / empaquetado:** La aplicación es una PWA **Vanilla JavaScript (ES2020+) + HTML5 + CSS3** sin paso de compilación, transpilación ni empaquetador (`package.json`, `tsconfig.json`, Vite, Rollup o Webpack no existen en el proyecto). Los activos se sirven directamente desde `index.html` y se cachean mediante `sw.js`.
- **Validación estática ejecutada en auditoría:**
  - `manifest.json`: JSON válido (nombre, iconos `192x192` y `512x512` verificados a nivel binario PNG, 4 `shortcuts`).
  - `historico_appsheet/historico_pedidos_2022_2025.json`: JSON válido (3.883 registros históricos con esquema íntegro).
  - Revisión estática completa de los **16 archivos JavaScript** (`src/js/db.js`, `src/js/data-manager.js`, `src/js/main.js`, `sw.js`, `google-apps-script.js` y los 11 módulos de `src/js/render/`), `index.html` y las **16 hojas CSS** (`src/css/*.css`).
  - Verificación binaria de codificación UTF-8 e integridad de cabeceras de imágenes PNG.
- **Pruebas automatizadas existentes:** **0 tests** (cobertura automatizada actual: **0 %**). No existe suite de pruebas unitarias, de integración ni extremo a extremo (E2E).

### 1.2 Mapa de hallazgos por severidad

| Severidad | Fallos Confirmados | Sospechas / Riesgos Potenciales | Total |
| :--- | :---: | :---: | :---: |
| **Crítica** | 3 | 0 | **3** |
| **Alta** | 9 | 2 | **11** |
| **Media** | 11 | 2 | **13** |
| **Baja** | 6 | 1 | **7** |
| **Total** | **29** | **5** | **34** |

### 1.3 Fortalezas destacables de la base actual
- Uso acertado de transacciones multi-store atómicas en `LocalDB.replaceStoresAtomic` ([src/js/db.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/db.js#L219-L246)) y solicitud de almacenamiento persistente `navigator.storage.persist()` en Android ([src/js/main.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/main.js#L354-L358)).
- Uso puntual y responsable del GPS (`getCurrentPosition` con fallback de alta a baja precisión, sin `watchPosition` permanente en segundo plano) y detención automática del micrófono (`stopVoiceDictationIfActive`) al cambiar de vista ([src/js/main.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/main.js#L46-L48)).
- Paginación inicial de 60 elementos en listados largos de Pedidos y Clientes, y ajuste de teclado virtual (`visualViewport`) para mantener visibles los buscadores en Android ([src/js/main.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/main.js#L480-L617)).

---

## 2. Fallos Confirmados (Priorizados por Gravedad)

---

### SEVERIDAD CRÍTICA

#### [C-01] Endpoint real de Google Apps Script hardcodeado sin autenticación por defecto (Acceso total a Google Drive)
- **Categoría:** Seguridad y privacidad / Pérdida de datos
- **Archivo y línea:** [src/js/render/common.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/common.js#L6-L11) y [google-apps-script.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/google-apps-script.js#L11-L20)
- **Cómo reproducirlo:**
  1. Inspeccionar `DEFAULT_SCRIPT_URL` en `src/js/render/common.js:6`.
  2. Realizar desde cualquier navegador o `curl` en modo incógnito (sin sesión de Google) una petición `GET` a `<DEFAULT_SCRIPT_URL>?action=list` o `<DEFAULT_SCRIPT_URL>?action=get&filename=Clientes_CON_COORDENADAS.xlsx`.
  3. Dado que Apps Script está desplegado para `"Cualquier persona" (Anyone)` y `API_SECRET = ''` en `google-apps-script.js:11`, el servidor responde con todos los archivos y datos en Base64, y acepta también `?action=delete&id=...` y `POST ?action=save`.
- **Impacto:** Exposición pública total de datos personales y comerciales sensibles (NIF, teléfonos, correos, direcciones, coordenadas GPS, facturación real, comisiones y copias completas), además de permitir que un tercero borre copias de seguridad o sobrescriba el Excel maestro de clientes en Google Drive.
- **Corrección recomendada:**
  1. Eliminar `DEFAULT_SCRIPT_URL` del código fuente (`const DEFAULT_SCRIPT_URL = '';`) para que la URL se configure una sola vez en el dispositivo y se guarde únicamente en `localStorage` / `IndexedDB` (`comm_prefs` o clave local excluida de exportaciones compartidas).
  2. Hacer obligatorio `API_SECRET` en `google-apps-script.js` (rechazar toda petición si `API_SECRET` está vacío o no coincide, usando comparación en tiempo constante) y rotar inmediatamente la URL de implementación (`/exec`) actual en Google Apps Script.
- **Prueba necesaria para verificarla:**
  - Test de integración contra el Web App rotado verificando que peticiones `GET ?action=list` y `POST ?action=save` sin token válido devuelven error de autorización y no exponen ni alteran archivos, y test estático en CI que falle si aparecen URLs `script.google.com/macros/s/` en el repositorio.

---

#### [C-02] Datos reales de clientes y facturación histórica (`historico_appsheet/`) dentro del árbol público de la PWA
- **Categoría:** Seguridad y privacidad (RGPD / Fuga de PII)
- **Archivo y línea:** Directorio raíz `historico_appsheet/` (`Clientes_CON_COORDENADAS (2).xlsx`, `historico_pedidos_2022_2025.json`, `Pedidos2022.xlsx`–`Pedidos2025.xlsx`), además de [google-apps-script.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/google-apps-script.js#L1) y [GEMINI.md](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/GEMINI.md#L1) en la misma raíz que [index.html](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/index.html#L1).
- **Cómo reproducirlo:**
  1. Servir o desplegar la carpeta raíz del proyecto en cualquier hosting estático (GitHub Pages, Netlify, Vercel, Firebase Hosting o servidor HTTP local).
  2. Navegar a `/historico_appsheet/historico_pedidos_2022_2025.json` o `/historico_appsheet/Clientes_CON_COORDENADAS%20(2).xlsx`.
- **Impacto:** Descarga directa sin autenticación de ~2,5 MB con 3.883 pedidos reales (2022–2025) y el listado completo de clientes con datos personales/fiscales y coordenadas GPS. Asimismo, `/google-apps-script.js` revela la estructura exacta del conector de Drive.
- **Corrección recomendada:**
  1. Separar el directorio público distribuible (ej. carpeta `public/` o `dist/` que contenga únicamente `index.html`, `manifest.json`, `sw.js` y `src/`) o sacar `historico_appsheet/` y `google-apps-script.js` fuera de la raíz servida por el hosting web.
  2. Añadir un archivo `.gitignore` que excluya `*.xlsx`, `historico_appsheet/` y cualquier archivo de respaldo o credenciales.
- **Prueba necesaria para verificarla:**
  - Script de verificación pre-despliegue que compruebe que el artefacto publicable solo contiene activos de interfaz permitidos y ningún `.xlsx`, `.xls` ni JSON de datos de negocio.

---

#### [C-03] Condición de carrera en Google Apps Script (`doPost` sin `LockService`) duplica `Clientes_CON_COORDENADAS.xlsx` y `Posibles_Clientes.json` causando divergencia y pérdida de datos
- **Categoría:** Pérdida o corrupción de datos / Concurrencia
- **Archivo y línea:** [google-apps-script.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/google-apps-script.js#L254-L286), disparado concurrentemente desde [src/js/main.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/main.js#L244-L256)
- **Cómo reproducirlo:**
  1. Realizar cambios en clientes o posibles clientes sin cobertura.
  2. Desbloquear el móvil en una zona donde recupera red al volver a primer plano (se disparan casi a la vez `visibilitychange` en `main.js:244` y `online` en `main.js:253`, o bien una subida desde otro navegador/pestaña).
  3. En `google-apps-script.js:273-274`, dos ejecuciones paralelas de `doPost` (`action=save`) llaman a `findFileInTargetFolder(folder, filename)` (obteniendo el mismo `existingFile`), ambas ejecutan `folder.createFile(blob)` creando **dos archivos distintos con el mismo nombre** en Google Drive, y ambas envían a la papelera únicamente el `existingFile` original.
  4. En lecturas posteriores (`findFileInTargetFolder` en `google-apps-script.js:58-60`), `folder.getFilesByName(filename).next()` devuelve solo uno de los dos duplicados de forma no determinista.
- **Impacto:** Corrupción silenciosa del maestro de clientes o posibles clientes en Google Drive: ediciones posteriores pueden leerse del archivo antiguo duplicado y sobrescribir cambios ya guardados.
- **Corrección recomendada:**
  1. Envolver `doPost` (y `action=delete` en `google-apps-script.js`) con `const lock = LockService.getScriptLock(); lock.waitLock(25000); try { ... } finally { lock.releaseLock(); }`.
  2. Tras crear `newFile` (o mejor aún, actualizando el contenido del archivo existente in-place con Drive API v3 o iterando **todos** los archivos con `folder.getFilesByName(filename)`), mover a la papelera **todos** los archivos previos con ese nombre cuyo `getId() !== newFile.getId()`.
- **Prueba necesaria para verificarla:**
  - Prueba de concurrencia lanzando 3 peticiones `POST ?action=save&filename=Posibles_Clientes.json` en paralelo (`Promise.all`) y comprobando después con `folder.getFilesByName` que existe exactamente **1** archivo activo en la carpeta de Drive con el contenido de la última escritura.

---

### SEVERIDAD ALTA

#### [A-01] `importBackupFromExcel` borra la cola de cambios pendientes de clientes aunque el Excel importado no contenga hoja `Clientes`
- **Categoría:** Pérdida o corrupción de datos
- **Archivo y línea:** [src/js/data-manager.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/data-manager.js#L3237-L3243)
- **Cómo reproducirlo:**
  1. Editar o crear un cliente sin conexión a Internet (queda registrado en `pending_client_ops`).
  2. Importar un archivo Excel de respaldo que contenga únicamente la hoja `Pedidos` (sin hoja `Clientes`).
  3. En `data-manager.js:3237`, la condición `if ((parsedClients && parsedClients.length > 0) || (parsedOrders && parsedOrders.length > 0))` evalúa `true` y ejecuta `await this.clearPendingClientOps()`.
- **Impacto:** Los cambios locales de clientes nunca llegan a subirse a Google Drive y su estado pendiente desaparece silenciosamente sin que el usuario haya restaurado clientes.
- **Corrección recomendada:**
  - Limpiar `pending_client_ops` **únicamente** cuando `parsedClients && parsedClients.length > 0` (y advertir antes en el `confirm` si `pendingOps.length > 0` para que el usuario sepa que hay cambios locales sin subir a Drive). Lo mismo debe advertirse en `restoreFullBackup` (`data-manager.js:2762`).
- **Prueba necesaria para verificarla:**
  - Test unitario: encolar 1 operación en `pending_client_ops`, importar un workbook con solo la hoja `Pedidos`, y verificar que `getPendingClientOps()` sigue devolviendo la operación intacta.

---

#### [A-02] Restauración de copias (JSON y Excel) no limpia tablas vacías, mezclando datos nuevos con copias antiguas ("datos fantasma")
- **Categoría:** Pérdida o corrupción de datos / Integridad en restauración
- **Archivo y línea:** [src/js/data-manager.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/data-manager.js#L2732-L2735), [src/js/data-manager.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/data-manager.js#L2860-L2915) y [src/js/data-manager.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/data-manager.js#L2981-L3120)
- **Cómo reproducirlo:**
  1. Crear una copia de seguridad en la nube (JSON) o en Excel cuando `orders` o `visit_notes` está vacía (`length === 0`).
  2. Registrar varios pedidos o notas de visita erróneos más tarde.
  3. Restaurar la copia anterior para volver al estado limpio:
     - En JSON (`restoreFullBackup` L2733): `ordersToRestore` exige `data.orders.length > 0`, por lo que al ser `[]` pasa `null` y **no limpia `orders`**, conservando todos los pedidos erróneos creados después del backup.
     - En Excel (`_buildExcelBackupWorkbook` L2880, L2894, L2901): si una colección está vacía ni siquiera crea la hoja (`Pedidos`, `NotasVisita`, `PosiblesClientes`), por lo que al importar ese Excel tampoco se vacían esas tablas.
- **Impacto:** Una restauración completa deja la base de datos en un estado híbrido inconsistente entre el backup restaurado y los registros posteriores que debían revertirse.
- **Corrección recomendada:**
  - En `restoreFullBackup`: si `Array.isArray(data.orders)` está presente en un backup moderno (`appVersion >= '1.1'`), reemplazar la store incluso cuando `data.orders.length === 0` (igual que ya se hace con `prospects` en L2735), manteniendo solo la protección de copia totalmente vacía (`0 clientes y 0 pedidos`).
  - En `_buildExcelBackupWorkbook`: incluir siempre las hojas `Clientes`, `Pedidos`, `Departamentos`, `NotasVisita` y `PosiblesClientes` (con cabeceras aunque tengan 0 filas) y en `importBackupFromExcel` vaciar la store correspondiente si la hoja existe en el libro con 0 filas.
- **Prueba necesaria para verificarla:**
  - Test unitario de ciclo `exportFullBackup` (con `orders: []`, `clients: [1 cliente]`) → insertar 3 pedidos → `restoreFullBackup` → comprobar que `getOrders()` devuelve `[]`. Repetir el mismo test con `_buildExcelBackupWorkbook` + `importBackupFromExcel`.

---

#### [A-03] Imposibilidad de eliminar clientes o borrar notas desde el Excel maestro de Google Drive ("clientes zombi") y pérdida de `visitHistory` al sincronizar clientes
- **Categoría:** Pérdida o corrupción de datos / Sincronización bidireccional
- **Archivo y línea:** [src/js/data-manager.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/data-manager.js#L937-L965) y [src/js/data-manager.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/data-manager.js#L1179-L1215)
- **Cómo reproducirlo:**
  - **Caso 1 (Clientes zombi / notas imborrables):** Borrar un cliente obsoleto o vaciar la celda `NOTAS` de un cliente en `Clientes_CON_COORDENADAS.xlsx` desde Google Drive en el PC → pulsar `Bajar Drive` en el móvil (`importFromDrive` → `importClientsFromExcel`). En L939, `mergedMap` se inicializa con **todos** los `existingClients` locales (incluso sin `pendingSync`) y en L950 hace `notes: incoming.notes || prev.notes || ''`. El cliente borrado y la nota borrada permanecen en el móvil, y en la siguiente edición en el móvil `syncAllClientsToDriveExcel` vuelve a subirlos a Drive.
  - **Caso 2 (Pérdida de `visitHistory`):** Registrar 5 visitas a un cliente (`recordClientVisit` guarda `client.visitHistory` en L2075) → subir clientes a Drive (`syncAllClientsToDriveExcel` L1179-1215 no exporta `visitHistory`) → reinstalar la app o cambiar de móvil y pulsar `Bajar Drive`: se pierde todo el `visitHistory` de todos los clientes salvo la última fecha/nota.
- **Impacto:** Divergencia permanente al editar el Excel de clientes en ordenador y pérdida del historial longitudinal de visitas al cambiar de teléfono si solo se sincroniza la hoja de clientes.
- **Corrección recomendada:**
  1. Al bajar de Drive (`importFromDrive`), conservar únicamente aquellos clientes locales ausentes del Excel que tengan una operación `upsert` pendiente en `pending_client_ops` (o preguntar al usuario si desea conservar los `N` clientes que solo existen en local o eliminarlos para reflejar Drive). Si el campo `NOTAS` existe como columna en el Excel entrante y viene vacío (sin `pendingSync` local), respetar el vaciado.
  2. Persistir `visitHistory` serializado en una de las columnas reservadas o al final del Excel maestro (o en un JSON auxiliar sincronizado automáticamente como `Posibles_Clientes.json`) para no perder visitas entre dispositivos.
- **Prueba necesaria para verificarla:**
  - Test de sincronización: tener clientes `[A, B]` sincronizados (`pendingSync` falso), importar desde Drive un Excel con solo `[A]` y `NOTAS = ""`, y verificar que `B` se elimina (salvo que esté en `pending_client_ops`) y `A.notes === ""`, preservando `A.visitHistory`.

---

#### [A-04] Exfiltración potencial de `apps_script_token` por falta de validación de dominio/HTTPS en `system.js` y envío por URL query string
- **Categoría:** Seguridad y privacidad
- **Archivo y línea:** [src/js/render/system.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/system.js#L76-L88) y [src/js/render/system.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/system.js#L1166-L1171)
- **Cómo reproducirlo:**
  1. Configurar un `apps_script_token` en `Backups → Servidor Google Drive`.
  2. Pegar por error o ingeniería social cualquier URL externa (incluso `http://...` no cifrada o un dominio ajeno a Google) en `URL del Servidor` (`#scriptUrlInput`).
  3. `updateScriptUrl` guarda la URL sin validar origen ni HTTPS y ejecuta inmediatamente `checkConnectionStatus(true)` → `_buildAppsScriptUrl`, enviando `?action=ping&token=<CLAVE_SECRETA>` al servidor arbitrario (a diferencia de `data-manager.js:1114-1127`, que sí comprueba `script.google.com`).
- **Impacto:** Robo directo de la clave secreta `API_SECRET` de acceso a Google Drive y exposición del token en claro en URLs/logs.
- **Corrección recomendada:**
  1. Unificar la construcción de URLs con `_appendAuthToken` validando estrictamente `parsed.protocol === 'https:'` y `host === 'script.google.com' || host.endsWith('.googleusercontent.com')` antes de guardar en `updateScriptUrl` y antes de adjuntar el token.
  2. En todas las peticiones `POST` (`action=save` y `fullBackup`), enviar el token en el cuerpo JSON en vez de en la query string de la URL.
- **Prueba necesaria para verificarla:**
  - Test unitario verificando que `_buildAppsScriptUrl('https://evil.example/exec', { action: 'ping' })` rechaza la URL con excepción y nunca anexa `token`.

---

#### [A-05] XSS DOM almacenado mediante código de cliente en manejador inline `onclick` de `diagnostico.js`
- **Categoría:** Seguridad y privacidad (XSS)
- **Archivo y línea:** [src/js/render/diagnostico.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/diagnostico.js#L779)
- **Cómo reproducirlo:**
  1. Importar un archivo Excel de clientes o backup donde un cliente tenga como `CODIGO` el valor `1');alert(document.domain);//` y tenga un pedido del año anterior o actual.
  2. Abrir `Totales → Cómo voy` y desplazarse a la tarjeta `Clientes clave`.
  3. `_buildDiagClientsListHtml` genera `onclick="openDiagClientByCode('1&#39;);alert(document.domain);//')"`. Al pulsar la fila, el navegador decodifica primero las entidades HTML del atributo `onclick` convirtiendo `&#39;` en `'` antes de evaluar el JavaScript, ejecutando código arbitrario.
- **Impacto:** Ejecución de JavaScript arbitrario en el origen de la PWA (lectura y exfiltración de toda la base de datos IndexedDB, `localStorage` y `apps_script_token`).
- **Corrección recomendada:**
  - Pasar el código mediante `data-client-code="${_diagEsc(c.code)}"` y usar `onclick="openDiagClientByCode(this.dataset.clientCode)"` (patrón seguro ya empleado en `clientes.js:285`). Revisar y eliminar interpolaciones directas entre comillas simples dentro de `onclick` en toda la base de código.
- **Prueba necesaria para verificarla:**
  - Test con cliente cuyo `code` sea `1');window.__xss=true;//`: renderizar `Cómo voy`, simular `click()` en `.diag-client-row` y verificar que `window.__xss` es `undefined` y `openDiagClientByCode` recibe literalmente el string del código.

---

#### [A-06] Acción destructiva de borrado de copias en Google Drive mediante petición HTTP `GET`
- **Categoría:** Seguridad y privacidad (CSRF / Idempotencia HTTP)
- **Archivo y línea:** [google-apps-script.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/google-apps-script.js#L208-L221), invocada desde [src/js/render/system.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/system.js#L816) y [src/js/render/system.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/system.js#L1580)
- **Cómo reproducirlo:**
  1. Realizar una simple navegación o carga de imagen `<img src="<SCRIPT_URL>?action=delete&id=<FILE_ID>">` desde cualquier página web externa.
  2. `doGet` procesa `action === 'delete'` y mueve la copia de seguridad a la papelera de Google Drive.
- **Impacto:** Borrado no autorizado de copias de seguridad mediante enlaces externos, pre-carga de URLs del navegador o CSRF.
- **Corrección recomendada:**
  - Mover la acción `delete` exclusivamente a `doPost(e)` exigiendo cuerpo JSON `{ action: 'delete', id: fileId, token }` y eliminar la rama `action === 'delete'` de `doGet(e)`.
- **Prueba necesaria para verificarla:**
  - Verificar que `GET ?action=delete&id=...` devuelve `Acción GET no reconocida` sin alterar el archivo, y que `POST` con payload JSON válido sí lo envía a la papelera.

---

#### [A-07] Bloqueo `403 Forbidden` de teselas del mapa OpenStreetMap por conflicto con `<meta name="referrer" content="no-referrer">`
- **Categoría:** Compatibilidad con Android / Funcionalidad de Mapa
- **Archivo y línea:** [index.html](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/index.html#L16) y [src/js/render/mapa.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/mapa.js#L210-L213) (afecta también a Nominatim en [src/js/render/mapa.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/mapa.js#L839-L842))
- **Cómo reproducirlo:**
  1. Abrir la vista `Mapa` en Chrome para Android sobre HTTPS.
  2. Debido a `<meta name="referrer" content="no-referrer">` en `index.html:16`, el navegador omite por completo la cabecera HTTP `Referer` al solicitar `https://tile.openstreetmap.org/{z}/{x}/{y}.png` y `https://nominatim.openstreetmap.org/search`.
  3. Los servidores oficiales de OpenStreetMap Foundation exigen en su *Tile Usage Policy* y *Nominatim Usage Policy* un `Referer` HTTP válido para aplicaciones web, respondiendo con `403 Forbidden` ("Access blocked") cuando se envía sin `Referer`.
- **Impacto:** El mapa puede quedarse completamente gris ("Sin conexión: algunos mapas pueden no cargarse") aunque el teléfono tenga cobertura 5G/Wi-Fi perfecta, y el buscador online de localidades falla con error HTTP 403.
- **Corrección recomendada:**
  - Cambiar la política global en `index.html:16` a `<meta name="referrer" content="strict-origin-when-cross-origin">` (que envía únicamente el origen `https://tu-dominio` sin rutas ni parámetros sensibles, cumpliendo la política de OSM/Nominatim sin filtrar query strings).
  - Alinear además `sw.js:158-159` con el proveedor de teselas realmente utilizado.
- **Prueba necesaria para verificarla:**
  - Inspeccionar en DevTools Network las peticiones a `tile.openstreetmap.org` comprobando que incluyen la cabecera `Referer: https://<origen>/` y reciben `200 OK`.

---

#### [A-08] Pérdida de todos los iconos (`Material Icons Round`) y fuente `Inter` en modo Offline tras usar el Mapa
- **Categoría:** PWA Offline / Experiencia de uso en ruta
- **Archivo y línea:** [sw.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/sw.js#L9-L10), [sw.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/sw.js#L54-L88) y [sw.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/sw.js#L165-L185)
- **Cómo reproducirlo:**
  1. Instalar/abrir la app con conexión.
  2. Entrar en `Mapa` y desplazarse o hacer zoom por 3–4 zonas de Asturias/Galicia (se cargan >180 teselas `.png`, que entran en `RUNTIME_CACHE`).
  3. `trimRuntimeCache` (`sw.js:72-88`) recorta `RUNTIME_CACHE` a `MAX_RUNTIME_ENTRIES = 180`, protegiendo únicamente las URLs exactas de `EXTERNAL_CDN_SET`.
  4. `EXTERNAL_CDN_SET` contiene el CSS `https://fonts.googleapis.com/icon?family=Material+Icons+Round`, **pero NO los archivos binarios `.woff2` alojados en `https://fonts.gstatic.com/...`**, por lo que `trimRuntimeCache` **borra los `.woff2` de Material Icons e Inter**.
  5. Cerrar la app, activar Modo Avión (zona sin cobertura en ruta) y volver a abrir la PWA.
- **Impacto:** Todos los iconos de la interfaz desaparecen y se renderizan como palabras crudas en inglés (`grid_view`, `shopping_bag`, `arrow_back`, `close`, `mic`), desbordando botones y haciendo la interfaz casi inutilizable en móvil vertical justo cuando el comercial está sin cobertura.
- **Corrección recomendada:**
  1. Alojar localmente en `src/assets/fonts/` los archivos `.woff2` de `Material Icons Round` e `Inter` e incluirlos en `CORE_ASSETS` (`CACHE_NAME`), eliminando la dependencia de `fonts.googleapis.com` / `fonts.gstatic.com`.
  2. Separar las teselas del mapa en su propia caché dedicada (`MAP_TILES_CACHE = 'app-ventas-tiles-v1'`) para que `trimRuntimeCache` jamás compita con librerías CDN ni tipografías.
- **Prueba necesaria para verificarla:**
  - Cargar >250 teselas en el Mapa, pasar el dispositivo a `Offline`, recargar la página completa (`location.reload()`) y verificar que `document.fonts.check('24px "Material Icons Round"')` devuelve `true` y ningún `.material-icons-round` desborda su ancho.

---

#### [A-09] Navegación rota con el gesto/botón físico "Atrás" de Android en modales apilados, fichas y panel del Mapa
- **Categoría:** Compatibilidad con Android / Errores funcionales de navegación
- **Archivo y línea:** [src/js/main.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/main.js#L88-L140), [src/js/main.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/main.js#L211-L237), [src/js/render/prospects.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/prospects.js#L690), [src/js/render/departamentos.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/departamentos.js#L333), [src/js/render/mapa.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/mapa.js#L698) y [src/js/render/clientes.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/clientes.js#L972-L983)
- **Cómo reproducirlo:**
  1. **Posibles Clientes:** Abrir ficha (`#prospectDetailModal`) → pulsar `Editar` (abre `#newProspectModal` encima con `z-index: 2500`) → hacer gesto `Atrás` en Android. `main.js:103` busca `'prospectModal'` (ID inexistente), no lo encuentra, pasa a `'prospectDetailModal'` y **cierra la ficha que estaba debajo dejando el formulario de edición abierto**.
  2. **Mapa:** Tocar un cluster con varias tiendas (abre `#mapClusterSheet` mediante `sheet.style.display = 'flex'` en `mapa.js:698` sin añadir clase `.open`) → hacer gesto `Atrás` en Android. `main.js:108` comprueba `el.classList.contains('open')` (`false`) y **destruye el mapa entero regresando al Dashboard**.
  3. **Modales apilados omitidos de `modalOrder`:** Abrir ficha de cliente → pulsar WhatsApp en modo "Preguntar siempre" (`#commSelectorModal`, `z-index: 2900`), o abrir `Informe Completo` (`#reportModal`) → `Previsualizar` (`#previewModal`), o `Exportar Pedidos` (`#exportPedidosModal`) → `Previsualizar` (`#previewPedidosModal`), y pulsar `Atrás` en Android: `_tryCloseTopModalForBack()` cierra primero el modal inferior que sí figura en `modalOrder`, dejando la ventana superior flotando.
  4. **Desglose de Totales:** En `Totales`, pulsar una provincia (`totales_detail`, `analytics.js:583`) y hacer gesto `Atrás` en Android: `main.js:224` solo contempla `currentView === 'diagnostico'`, por lo que envía al usuario a `Dash` en lugar de volver a `Totales`.
  5. **Listener duplicado:** `clientes.js:974` registra un segundo `window.addEventListener('popstate', ...)` global que fuerza el cierre de `#newClientModal` en cualquier `popstate`, aunque hubiera otro modal encima.
- **Impacto:** Frustración constante en uso diario a una mano en Android, pérdida de contexto de navegación (mapa/filtros) y bloqueo visual de capas modales.
- **Corrección recomendada:**
  1. Corregir los IDs en `modalOrder` (`['newProspectModal', 'closeNewProspectModal']`, `['newDeptModal', 'closeDeptModal']`) e incluir en orden descendente real de `z-index` los modales faltantes: `commSelectorModal`, `commPrefsModal`, `ideasQuickVisitModal`, `previewModal`, `previewPedidosModal`, `exportPedidosModal`, `rankingModal`.
  2. En `mapa.js:698` / `703`, añadir y quitar la clase `'open'` en `#mapClusterSheet`.
  3. En `main.js:224`, añadir `if (window.currentView === 'totales_detail') { renderTotales(true); return; }` y eliminar el listener `popstate` duplicado de `clientes.js:972-983`.
- **Prueba necesaria para verificarla:**
  - Prueba automatizada de navegación `popstate` verificando cada uno de los 5 flujos anteriores y comprobando que cada evento `popstate` cierra únicamente la capa superior visible y restaura `syncModalBodyScroll()`.

---

#### [A-10] Timeout de 15 segundos en subida y restauración de Backups completos en la nube falla en redes móviles 3G/4G con histórico cargado
- **Categoría:** Pérdida o corrupción de datos / Rendimiento en red móvil
- **Archivo y línea:** [src/js/render/system.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/system.js#L609-L614) y [src/js/render/system.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/system.js#L874-L876)
- **Cómo reproducirlo:**
  1. Con el histórico 2022–2025 importado (~3.883 pedidos + ~500 clientes + notas), el JSON de `fullBackup` supera 1,8–2,5 MB (~2,5–3,4 MB codificado en Base64 al restaurar).
  2. En conexión móvil 3G/4G en ruta + arranque en frío (*cold start*) de Google Apps Script (3–6 s) + escritura/lectura en Google Drive (4–8 s), tanto `performDriveBackup` como `handleRemoteRestore` usan `_fetchWithTimeout(..., 15000)` (15 s, frente a los 40 s que sí usa `data-manager.js:1136`).
  3. A los 15 s el móvil aborta la petición (`AbortError`): en restauración es imposible recuperar la copia; en subida, Apps Script termina creando igualmente el archivo en Drive pero el móvil muestra error, no registra `_markAutoBackupDoneForDate` y genera copias duplicadas en reintentos.
- **Impacto:** Bloqueo de restauración de copias completas en movilidad y duplicación de backups automáticos/manuales en Drive.
- **Corrección recomendada:**
  - Elevar el timeout de `performDriveBackup` y `handleRemoteRestore` a **60.000 ms (60 s)**, mostrando indicador de progreso claro al usuario.
- **Prueba necesaria para verificarla:**
  - Simular latencia de red *Fast 3G / Slow 4G* con un payload de backup de 2,5 MB y verificar que subida y restauración completan sin `AbortError`.

---

#### [A-11] `fileToBase64` en Google Apps Script no verifica el código HTTP al exportar Google Sheets, pudiendo devolver HTML corrupto como éxito
- **Categoría:** Pérdida o corrupción de datos
- **Archivo y línea:** [google-apps-script.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/google-apps-script.js#L86-L103)
- **Cómo reproducirlo:**
  1. Abrir `Clientes_CON_COORDENADAS.xlsx` en Google Drive y guardarlo como Hoja de Cálculo de Google (`MimeType.GOOGLE_SHEETS`).
  2. Cuando `UrlFetchApp.fetch(url, { muteHttpExceptions: true })` recibe un error transitorio de Google (`429 Too Many Requests`, `403`, `500`), `muteHttpExceptions: true` evita la excepción y `response.getBlob()` contiene una página HTML de error.
  3. `fileToBase64` codifica ese HTML en Base64 y `doGet` responde `{ status: 'success', data: '<HTML en Base64>' }`.
- **Impacto:** Fallo críptico o lectura corrupta en SheetJS al bajar clientes desde Drive cuando el archivo en Drive fue abierto como Google Sheets.
- **Corrección recomendada:**
  - Comprobar `if (response.getResponseCode() !== 200) { throw new Error('Error exportando Google Sheet (HTTP ' + response.getResponseCode() + ')'); }` en `google-apps-script.js:95`.
- **Prueba necesaria para verificarla:**
  - Test simulando respuesta HTTP 429/500 en `UrlFetchApp` verificando que `doGet` devuelve `{ status: 'error', success: false }` en lugar de `status: 'success'`.

---

### SEVERIDAD MEDIA

#### [M-01] Al cambiar el año en la fecha de un Nuevo Pedido no se recalcula el Nº correlativo, proponiendo sobrescribir pedidos de otro año
- **Categoría:** Error funcional / Riesgo de sobrescritura de datos
- **Archivo y línea:** [src/js/render/pedidos.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/pedidos.js#L581), [src/js/render/pedidos.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/pedidos.js#L1006-L1008) y [src/js/render/pedidos.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/pedidos.js#L1189-L1197)
- **Cómo reproducirlo:**
  1. Abrir `+ Nuevo Pedido` el 2 de enero de 2027: `orderDate` toma `2027-01-02` y `autoIncrementOrderNumber()` asigna `Nº PEDIDO = 1` (primer pedido de 2027).
  2. Cambiar `FECHA` a `2026-12-30` para registrar un pedido atrasado de diciembre.
  3. `#orderDate` no tiene evento `onchange`, por lo que `Nº PEDIDO` sigue en `1`. Al pulsar `Guardar`, construye `compositeId = "2026-1"` y lanza confirmación para **sobrescribir el Pedido Nº 1 de enero de 2026**.
- **Impacto:** Riesgo alto de pisar el primer pedido del año anterior durante los primeros días de enero si el usuario acepta el diálogo rápidamente.
- **Corrección recomendada:**
  - Añadir `onchange="onOrderDateChange()"` en `#orderDate`: cuando se está creando un pedido nuevo (`!orderId.dataset.originalId`) y el año de `orderDate` cambia respecto al año para el que se autocalculó `orderId`, ejecutar automáticamente `autoIncrementOrderNumber({ focusClient: false })`.
- **Prueba necesaria para verificarla:**
  - Test funcional: abrir modal Nuevo Pedido en año `2027` (`orderId = 1`), cambiar `#orderDate` a `2026-12-30` (teniendo 450 pedidos en 2026) y verificar que `#orderId.value` pasa automáticamente a `451`.

---

#### [M-02] `dataManager.createOrder` sobrescribe `dateISO` con `YYYY-MM-DD` plano, provocando desfases UTC de 1 día en comparaciones `new Date(...)`
- **Categoría:** Error funcional / Casos límite de zona horaria
- **Archivo y línea:** [src/js/data-manager.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/data-manager.js#L2186-L2219) frente a [src/js/render/pedidos.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/pedidos.js#L1202-L1203), [src/js/render/dashboard.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/dashboard.js#L1451) y [src/js/data-manager.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/data-manager.js#L3439)
- **Cómo reproducirlo:**
  1. `saveNewOrder` (`pedidos.js:1203`) calcula `dateISO` a las `12:00:00` hora local para evitar desplazamientos de día por huso horario, pero llama a `dataManager.createOrder(orderData)`.
  2. `createOrder` (`data-manager.js:2186, 2216`) ignora `orderData.dateISO` y lo pisa con `dateISO = String(orderData.date).trim()` (`"2026-03-01"`).
  3. En `dashboard.js:1451` (`new Date(o.dateISO || o.date) < startD`), `"2026-03-01"` se interpreta en JS como **medianoche UTC**, mientras `startD` es **medianoche local**, generando diferencias de horas/día según huso horario o horario de verano (DST).
- **Impacto:** Cálculos de "Recién Adquiridos (1ª Compra)" en Informe Estratégico y antigüedad en `getVipClientsAtRisk` pueden desplazarse 1 día en bordes de fecha o cambios de huso horario.
- **Corrección recomendada:**
  - Respetar `orderData.dateISO` en `createOrder` si ya viene en formato ISO válido, y sustituir `new Date(o.dateISO || o.date)` en `dashboard.js:1451` y `data-manager.js:3439` por `_parseDashLocalDate(...)`.
- **Prueba necesaria para verificarla:**
  - Test unitario creando un pedido el día `2026-03-01` y generando el Informe Estratégico con `Desde = 2026-03-01`, comprobando que ese pedido no aparece en `shopsBeforeStart`.

---

#### [M-03] `getOrders()` rompe el ordenamiento si algún pedido carece de `dateISO`, y `_normalizeExcelDate` corrompe fechas con años de 2 dígitos (`DD/MM/YY`)
- **Categoría:** Casos límite / Corrupción de fechas en importación Excel
- **Archivo y línea:** [src/js/data-manager.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/data-manager.js#L88-L110), [src/js/data-manager.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/data-manager.js#L2172-L2176) y [src/js/data-manager.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/data-manager.js#L2843-L2850)
- **Cómo reproducirlo:**
  1. Importar un Excel donde una fecha venga como texto `"15/03/26"` (año de 2 dígitos): `_normalizeExcelDate` produce `"26-03-15"`.
  2. `getYearFromDate("26-03-15")` exige `parts[0].length === 4` o `parts[2].length === 4`; al fallar ambos hace `new Date("26-03-15")` → `Invalid Date` → devuelve `null`.
  3. Además, `getOrders()` (`data-manager.js:2175`) ordena con `new Date(b.dateISO) - new Date(a.dateISO)` sin fallback a `b.date` ni control de `NaN`.
- **Impacto:** Los pedidos importados con año de 2 dígitos quedan invisibles en Dashboard, Totales, Ranking y Resumen Anual; un `dateISO` vacío o inválido produce `NaN` en `.sort()` desordenando listados.
- **Corrección recomendada:**
  - En `_normalizeExcelDate`: si `year.length === 2`, expandir a `2000 + parseInt(year, 10)` y validar que `1 <= month <= 12` y `1 <= day <= 31`.
  - En `getOrders()`: usar timestamps seguros `(Date.parse(b.dateISO || b.date) || 0) - (Date.parse(a.dateISO || a.date) || 0)`.
- **Prueba necesaria para verificarla:**
  - Tests unitarios de `_normalizeExcelDate`, `getYearFromDate` y `getOrders()` con entradas `"15/03/26"`, `"2026-03-15"`, números serie Excel (`46096`), `dateISO: undefined` y fechas inválidas.

---

#### [M-04] Los accesos directos (`shortcuts`) del icono de Android definidos en `manifest.json` no funcionan
- **Categoría:** Compatibilidad con Android / PWA
- **Archivo y línea:** [manifest.json](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/manifest.json#L28-L60) y [src/js/main.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/main.js#L399-L403)
- **Cómo reproducirlo:**
  1. Instalar la PWA en Android, mantener pulsado el icono en la pantalla de inicio y tocar `Nuevo Pedido` (`./index.html#pedidos`), `Clientes` (`#clientes`) o `Mapa` (`#mapa`).
  2. En `main.js:401`, el arranque en `DOMContentLoaded` ignora `window.location.hash` y ejecuta siempre `await renderDash()`.
- **Impacto:** Los 3 accesos rápidos principales del launcher de Android incumplen su función y obligan al usuario a volver a navegar manualmente desde el Dashboard.
- **Corrección recomendada:**
  - Leer `window.location.hash.replace('#', '')` en `DOMContentLoaded` (`main.js:400`) y enrutar a `renderPedidos()`, `renderClientes()`, `renderMapa()`, `renderTotales()` o `renderAlertas()` si coincide, cayendo en `renderDash()` por defecto.
- **Prueba necesaria para verificarla:**
  - Abrir `./index.html#pedidos`, `./index.html#clientes` y `./index.html#mapa` verificando que `window.currentView` inicializa en la vista solicitada y el botón `Atrás` regresa después a `Dash`.

---

#### [M-05] `window.showToast` se invoca en 11 puntos de la aplicación pero no existe en ningún archivo
- **Categoría:** Errores funcionales / Experiencia de uso
- **Archivo y línea:** Invocado en [src/js/render/clientes.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/clientes.js#L472), [clientes.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/clientes.js#L1109), [clientes.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/clientes.js#L1520), [clientes.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/clientes.js#L1676), [clientes.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/clientes.js#L1809), [src/js/render/departamentos.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/departamentos.js#L147), [src/js/render/diagnostico.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/diagnostico.js#L748), [src/js/render/analytics.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/analytics.js#L75), [analytics.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/analytics.js#L2097) y [src/js/render/analytics-ideas.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/analytics-ideas.js#L1703) / [L1899](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/analytics-ideas.js#L1899) (mientras que `_showSysToast` en `system.js:27` es privada).
- **Cómo reproducirlo:**
  1. Capturar GPS al crear un cliente (`clientes.js:1520`), añadir una parada de reserva en Ideas (`analytics-ideas.js:1703`) o introducir un objetivo mensual desordenado donde `3% > 4%` (`analytics.js:2097`).
  2. Comprobar que `typeof window.showToast === 'function'` es `false`.
- **Impacto:** Varias acciones quedan completamente mudas sin confirmación visual para el usuario (incluso la alerta de incoherencia de objetivos `3% ≤ 4% ≤ 5%`), y otras caen en `alert()` nativos bloqueantes.
- **Corrección recomendada:**
  - Exponer un helper global unificado `window.showToast(message, tone = 'info', durationMs = 2800)` en `src/js/render/common.js` reutilizando el diseño accesible (`role="status" aria-live="polite"`) de `_showSysToast`.
- **Prueba necesaria para verificarla:**
  - Test comprobando que `typeof window.showToast === 'function'` al cargar `common.js` y que renderiza el elemento toast en el DOM.

---

#### [M-06] La cola offline de Posibles Clientes no se sincroniza al arrancar la app y el Auto-Backup de las 20:30 no se dispara al volver a primer plano
- **Categoría:** Sincronización y backups en Android
- **Archivo y línea:** [src/js/main.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/main.js#L244-L256), [src/js/main.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/main.js#L383-L398) y [src/js/render/system.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/system.js#L1230-L1318)
- **Cómo reproducirlo:**
  1. **Posibles Clientes:** Editar o crear un posible cliente sin cobertura, cerrar la app por completo y abrirla más tarde ya con cobertura: `DOMContentLoaded` (`main.js:383`) llama a `flushPendingClientSync()`, pero omite `flushPendingProspectSync()` (y el badge `#headerPendingSyncBadge` de `common.js:236` tampoco contabiliza cambios pendientes de posibles clientes).
  2. **Auto-Backup 20:30:** Dejar la PWA abierta en segundo plano a las 19:00 (Android congela el `setInterval` de 15 min de `system.js:1317`). Desbloquear el móvil y mirar la app a las 20:40 durante 1 minuto: `visibilitychange` (`main.js:244`) ejecuta `_runBackgroundSyncAndChecks`, pero **no** invoca la comprobación del programador de backup (`checkAndRun`).
- **Impacto:** Cambios en posibles clientes pueden quedar sin subir hasta que ocurra un cambio de red/foco, y el backup diario automático L–V 20:30 puede omitirse en sesiones cortas vespertinas en Android.
- **Corrección recomendada:**
  - Incluir `flushPendingProspectSync()` en `DOMContentLoaded`, reflejar `hasPendingProspectSync()` en `#headerPendingSyncBadge`, y exponer `window.triggerAutoBackupCheck()` desde `startBackupScheduler` para invocarlo también en `visibilitychange` y `online`.
- **Prueba necesaria para verificarla:**
  - Simular `DOMContentLoaded` con `prospects_sync_meta.pending = true` y verificar que se invoca `syncProspectsWithDrive`; simular `visibilitychange` a las 20:35 L–V sin backup del día y verificar que se dispara `performDriveBackup(true)`.

---

#### [M-07] Dependencias CDN externas sin Subresource Integrity (SRI), sin Content-Security-Policy (CSP) y uso de `xlsx-js-style@1.2.0` vulnerable
- **Categoría:** Seguridad / Dependencias
- **Archivo y línea:** [index.html](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/index.html#L198-L204) y [index.html](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/index.html#L228-L229)
- **Cómo reproducirlo:**
  1. Revisar `index.html`: `leaflet.markercluster@1.4.1` (`unpkg.com`), `chart.js@4.4.1` (`cdn.jsdelivr.net`) y `xlsx-js-style@1.2.0` (`cdn.jsdelivr.net`) carecen de atributo `integrity="sha384-..."` y `crossorigin="anonymous"`.
  2. `xlsx-js-style@1.2.0` (publicado hace años sin mantenimiento) empaqueta una versión antigua de SheetJS (`xlsx` ~0.18.x) afectada por vulnerabilidades conocidas de *Prototype Pollution* (`CVE-2023-30533`) y *ReDoS* (`CVE-2024-22363`) al procesar hojas `.xlsx` manipuladas.
- **Impacto:** Riesgo de cadena de suministro si un CDN sufre compromiso o manipulación en tránsito, y vulnerabilidad al importar archivos Excel externos no confiables.
- **Corrección recomendada:**
  1. Vendoring local de las librerías en `src/vendor/` (lo que además garantiza modo 100 % offline desde el primer instante sin depender de CDNs externos) o añadir hashes SRI `integrity` + `crossorigin="anonymous"` en todas las etiquetas `<script>` y `<link>`.
  2. Evaluar migración de `xlsx-js-style@1.2.0` a `exceljs` o SheetJS actualizado (`>= 0.20.2`), y añadir una metaetiqueta `Content-Security-Policy` adaptada.
- **Prueba necesaria para verificarla:**
  - Verificar en el arranque en frío sin Internet (o bloqueando `unpkg.com` y `cdn.jsdelivr.net`) que Mapa, Gráficas y Exportación Excel cargan sin errores, o comprobar que todos los scripts externos poseen hash SRI válido.

---

#### [M-08] 1,13 MB de imágenes huérfanas (incluidos JPEGs renombrados a `.png`) en la instalación atómica del Service Worker y colisión de versionado `?v=`
- **Categoría:** Rendimiento / Consumo de datos móviles / PWA
- **Archivo y línea:** [sw.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/sw.js#L16-L19), [sw.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/sw.js#L97), [sw.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/sw.js#L193-L210) e [index.html](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/index.html#L180-L244)
- **Cómo reproducirlo:**
  1. `CORE_ASSETS` en `sw.js:16-19` descarga obligatoriamente en `cache.addAll(CORE_ASSETS)` tres imágenes que **no se referencian en ningún archivo HTML, CSS, JS ni manifest**: `src/assets/logo.png` (281 KB, cabecera JPEG real), `src/assets/new_logo.png` (485 KB, cabecera JPEG real) y `src/assets/splash_logo.png` (368 KB). Además existe `Iconocanvas.png` (192 KB) duplicado en raíz.
  2. `CORE_ASSETS` cachea `./src/js/main.js` (sin query), mientras `index.html` pide `src/js/main.js?v=10.5`. En `sw.js:208`, `cache.put(request, ...)` almacena una segunda copia con `?v=10.5` en `CACHE_NAME`. Si en una actualización se incrementa `?v=10.6` en `index.html` pero se olvida subir `CACHE_NAME` en `sw.js`, en modo offline `caches.match(request, { ignoreSearch: true })` (`sw.js:195`) devuelve la primera entrada antigua almacenada en caché.
- **Impacto:** Descarga innecesaria de +1,13 MB en la instalación inicial del Service Worker (mayor probabilidad de fallo atómico en cobertura débil), duplicación de memoria en Cache Storage y riesgo de servir JS/CSS desparejados offline.
- **Corrección recomendada:**
  - Eliminar de `CORE_ASSETS` (y limpiar del proyecto si no se necesitan) `logo.png`, `new_logo.png`, `splash_logo.png` e `Iconocanvas.png`.
  - En `sw.js:208`, normalizar la clave de caché propia sin query string (o sincronizar mediante constante única de versión) para que nunca coexistan dos versiones del mismo archivo en `CACHE_NAME`.
- **Prueba necesaria para verificarla:**
  - Inspeccionar `caches.open(CACHE_NAME)` tras cargar la app online verificando que cada script/CSS tiene una única entrada en caché y que el peso total precacheado baja >1,1 MB.

---

#### [M-09] Lecturas y ordenamientos completos redundantes de IndexedDB en cada renderizado del Dashboard (3× `orders`, 2× `clients`)
- **Categoría:** Rendimiento / Consumo de CPU y batería en Android
- **Archivo y línea:** [src/js/render/dashboard.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/dashboard.js#L209), [dashboard.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/dashboard.js#L326), [dashboard.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/dashboard.js#L976) y [src/js/data-manager.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/data-manager.js#L2172-L2176) / [L2421-L2438](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/data-manager.js#L2421-L2438)
- **Cómo reproducirlo:**
  1. Importar los 3.883 pedidos históricos (`historico_2022_2025`) más los pedidos actuales y clientes.
  2. Abrir o volver a `Dash` (o cambiar de mes con `<` / `>`):
     - `getDashStats()` llama a `getOrders()` (deserializa ~4.000 objetos de IndexedDB y ejecuta `4.000 * log(4.000)` `new Date(...)` en `.sort()`) y luego recorre `orders` 12 veces seguidas en el bucle de `tendencia` (`12 × 4.000 = 48.000` iteraciones) + 1 filtrado `ordersLastYearMonth` (`data-manager.js:2239`) cuyo resultado ni siquiera se utiliza.
     - Acto seguido `renderDash()` vuelve a llamar a `dataManager.getOrders()` en `dashboard.js:326` (segundo `getAll` + `sort`).
     - Inmediatamente después `_renderDashWeeklyDueBanner()` vuelve a llamar a `dataManager.getOrders()` y `getClients()` en `dashboard.js:976` (tercer `getAll` + `sort` + cálculo completo del calendario de calor de toda la cartera).
- **Impacto:** Latencia perceptible (200–600 ms de bloqueo del hilo principal en gamas medias Android) y picos innecesarios de GC/batería cada vez que se pulsa `Dash` o se cambia de mes.
- **Corrección recomendada:**
  1. Mantener una caché en memoria en `DataManager` (`_ordersCache`, `_clientsCache`) invalidada únicamente en escrituras (`put`, `delete`, `bulkPut`, `replaceStore`, `replaceStoresAtomic`).
  2. Agrupar la tendencia de 12 meses en una sola pasada `O(N)`, eliminar `ordersLastYearMonth` muerto y reutilizar las colecciones ya leídas durante `renderDash()`.
- **Prueba necesaria para verificarla:**
  - Medir con `performance.now()` el tiempo de `renderDash()` con 4.500 pedidos y 600 clientes verificando que realiza 0 lecturas repetidas a IndexedDB tras la carga inicial y reduce el tiempo de render a <50 ms.

---

#### [M-10] Modo oscuro completo implementado en código pero inaccesible para el usuario y expuesto a inversión forzada del WebView de Android
- **Categoría:** Experiencia de uso / Compatibilidad con Android
- **Archivo y línea:** [src/css/theme.css](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/css/theme.css#L20-L33), [src/js/render/common.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/common.js#L163-L208) e [index.html](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/index.html#L4-L18)
- **Cómo reproducirlo:**
  1. Buscar en toda la interfaz (Menú `≡` o `Backups`) una opción para activar el Modo Oscuro o activar el tema oscuro del sistema en Android.
  2. Aunque existen más de 400 reglas `body.dark-mode` en CSS/JS y un `MutationObserver` en `common.js:196`, ninguna función añade jamás la clase `dark-mode` a `document.body`.
  3. Además, al no declarar `<meta name="color-scheme" content="light dark">` (o `light`), navegadores Android como Samsung Internet o Chrome con *Auto Dark Mode* pueden invertir colores de forma no controlada sobre fondos claros, especialmente en conducir de noche.
- **Impacto:** Funcionalidad ya construida desaprovechada (muy útil en coche/ruta con poca luz y para ahorro de batería en pantallas OLED de Android) e inconsistencias en selectores nativos `<input type="date">`.
- **Corrección recomendada:**
  - Añadir selector de apariencia (`Claro` / `Oscuro` / `Automático según el móvil`) en `Backups → Preferencias` (o interruptor rápido en el menú `≡`), persistido en `localStorage` + `comm_prefs` y sincronizado con `matchMedia('(prefers-color-scheme: dark)')` y `color-scheme` CSS.
- **Prueba necesaria para verificarla:**
  - Cambiar entre Claro, Oscuro y Automático comprobando que `document.body.classList.contains('dark-mode')`, `<meta name="theme-color">` y los controles `<input type="date">` se actualizan sin parpadeos.

---

#### [M-11] Carencias de accesibilidad en Android (TalkBack): 57 controles sin etiqueta asociada, tarjetas sin semántica de botón y modales sin `role="dialog"`
- **Categoría:** Accesibilidad (WCAG 2.1 AA / TalkBack Android)
- **Archivo y línea:**
  - Inputs sin `<label for>` ni `aria-label`: [src/js/render/clientes.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/clientes.js#L1365-L1470) (formulario completo Nuevo/Editar Cliente), [src/js/render/analytics.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/analytics.js#L2005-L2012) (36 inputs de Objetivos Mensuales), [src/js/render/common.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/common.js#L1881-L1906) y buscadores principales.
  - Tarjetas interactivas `<div onclick="...">` sin `role="button"` ni `tabindex="0"`: [src/js/render/pedidos.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/pedidos.js#L188), [src/js/render/clientes.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/clientes.js#L285), [src/js/render/analytics.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/analytics.js#L874) y [src/js/render/dashboard.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/dashboard.js#L1161).
  - Elementos con `role="button" tabindex="0"` pero sin `onkeydown` (Enter/Espacio): [src/js/render/dashboard.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/dashboard.js#L169) y [L394](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/dashboard.js#L394).
  - Modales sin `role="dialog" aria-modal="true"`: `#newOrderModal`, `#newClientModal`, `#clientDetailModal`, `#prospectDetailModal`, `#newProspectModal`, `#backupsModal`, `#nearbyRadarModal`, `#visitNotesModal`, `#reportModal`.
- **Cómo reproducirlo:**
  1. Activar TalkBack en Android o auditar el DOM con Lighthouse Accessibility.
  2. Navegar por el formulario de Nuevo Cliente o la tabla de Objetivos Mensuales: el lector anuncia "cuadro de edición" sin indicar qué campo o qué mes/porcentaje se está editando, y el foco trasciende por detrás de los modales abiertos (`inert` no aplicado a `#app`).
- **Impacto:** Barrera severa para tecnologías de asistencia, navegación por teclado externo/accesibilidad por interruptores y pérdida de contexto en formularios.
- **Corrección recomendada:**
  - Vincular cada `<label>` con `for="<id>"` (o `aria-label="Objetivo 3% Enero"` en tablas densas), añadir `role="dialog" aria-modal="true"` y `inert` sobre `#app` mientras haya un modal abierto, y usar `<button type="button">` o `role="button" tabindex="0"` con soporte de `Enter`/`Espacio` en filas clicables.
- **Prueba necesaria para verificarla:**
  - Auditoría automatizada con `axe-core` / Lighthouse verificando 0 errores de `label`, `aria-dialog-name` y `button-name`.

---

### SEVERIDAD BAJA

#### [B-01] Áreas táctiles inferiores a 44×44 px en celdas analíticas y píldoras de filtro en pantalla vertical
- **Categoría:** Experiencia de uso móvil (Ergonomía táctil vertical)
- **Archivo y línea:** [src/css/ventas.css](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/css/ventas.css#L178-L185) (`.ana-cell-btn` `min-height: 28px`), [src/css/alertas.css](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/css/alertas.css#L416) (`.alerts-zone-pill` `min-height: 34px`), [src/css/prospects.css](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/css/prospects.css#L383) (`.pros-pending-btn` `min-height: 32px`), [src/js/render/common.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/common.js#L278) (`#headerPendingSyncBadge` `28px`) y [common.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/common.js#L1759) (`30x30px`).
- **Cómo reproducirlo:**
  1. Abrir `Ventas Mensuales` o `Facturación Real` con una sola mano en un móvil vertical de 6,1" y pulsar con el pulgar para editar un mes concreto.
  2. Con `28px` de alto por fila y `1px` de separación, es frecuente pulsar el mes superior o inferior por error.
- **Impacto:** Pulsaciones erróneas frecuentes con el pulgar en movimiento.
- **Corrección recomendada:**
  - Permitir scroll vertical suave en `.ana-scroll` (`overflow-y: auto`) subiendo `.ana-cell-btn` a `min-height: 40–44px`, y elevar los botones de cierre/filtro secundarios a un área táctil efectiva de al menos `44×44 px` (directriz Android Material Design / WCAG 2.5.8).
- **Prueba necesaria para verificarla:**
  - Script de inspección DOM comprobando `getBoundingClientRect().height >= 40` en botones interactivos primarios y secundarios.

---

#### [B-02] Animaciones infinitas en el Mapa y temporizador en segundo plano sin respetar ahorro de batería / `prefers-reduced-motion`
- **Categoría:** Consumo de batería / Rendimiento GPU en Android
- **Archivo y línea:** [src/css/mapa.css](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/css/mapa.css#L281-L284), [src/js/render/mapa.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/mapa.js#L763), [src/css/medias.css](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/css/medias.css#L692) y [src/js/render/system.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/system.js#L1317)
- **Cómo reproducirlo:**
  1. Dejar abierta la pantalla `Mapa` en un soporte de coche con la ubicación del usuario visible.
  2. La animación `goldPulse 2s infinite ease-out` (definida en estilo inline `mapa.js:763`) repinta continuamente a 60/120 fps sobre un contenedor con capas `backdrop-filter: blur(...)`, incluso si el usuario tiene activado "Quitar animaciones / Ahorro de batería" en Android.
- **Impacto:** Drenaje adicional de batería y calentamiento del terminal cuando se lleva el Mapa abierto en ruta.
- **Corrección recomendada:**
  - Mover el estilo inline de `goldPulse` en `mapa.js:763` a una clase CSS en `mapa.css` desactivada bajo `@media (prefers-reduced-motion: reduce)`, y en `system.js:1234` abortar inmediatamente `checkAndRun` si `document.visibilityState === 'hidden'`.
- **Prueba necesaria para verificarla:**
  - Emular `prefers-reduced-motion: reduce` en DevTools Rendering y comprobar que `getComputedStyle` sobre el pulso GPS tiene `animation-name: none`.

---

#### [B-03] Icono `maskable` en `manifest.json` reutiliza `icon.png` completo sin margen de zona segura (recorte en iconos adaptativos Android)
- **Categoría:** Compatibilidad con Android / Diseño PWA
- **Archivo y línea:** [manifest.json](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/manifest.json#L21-L25)
- **Cómo reproducirlo:**
  1. Instalar la PWA en un launcher Android con máscara circular o *squircle* (Pixel Launcher, One UI de Samsung).
  2. Android recorta el 20 % exterior del icono declarado como `"purpose": "maskable"`. Al reutilizar el mismo `src/assets/icon.png` que se usa a sangre en cabeceras/splash, las esquinas o elementos cercanos al borde quedan cortados.
- **Impacto:** Acabado visual recortado del icono de la aplicación en el escritorio de Android.
- **Corrección recomendada:**
  - Generar un `src/assets/icon_maskable_512.png` específico con el logotipo centrado dentro del círculo seguro central (80 % / radio 40 %, `maskable.app`) y asignarlo exclusivamente a la entrada `"purpose": "maskable"`.
- **Prueba necesaria para verificarla:**
  - Validar `manifest.json` en Chrome DevTools → `Application → Manifest` comprobando la previsualización *Show only the minimum safe area for maskable icons*.

---

#### [B-04] Caracteres corruptos de codificación (`U+FFFD` ``) y reglas CSS duplicadas/sobrescritas con `!important` en `main.css`
- **Categoría:** Mantenibilidad / Calidad de código
- **Archivo y línea:** [src/css/main.css](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/css/main.css#L796), [L875](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/css/main.css#L875), [L932](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/css/main.css#L932), [L982](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/css/main.css#L982) y [L1029](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/css/main.css#L1029)
- **Cómo reproducirlo:**
  1. Abrir `src/css/main.css` en UTF-8: aparecen múltiples caracteres `` (`BOTN`, `RESTAURACIN`) y las clases `.header`, `.bottom-nav` y `.header-title` se redefinen hasta **4 veces consecutivas** con cascadas de `!important` contradictorias (ej. `.bottom-nav` blanca en L890 y luego azul en L953 y L984).
- **Impacto:** Dificulta el mantenimiento de estilos, engorda las hojas CSS y multiplica regresiones visuales al ajustar temas o márgenes móviles.
- **Corrección recomendada:**
  - Limpiar los caracteres `U+FFFD` guardando en UTF-8 limpio y consolidar las definiciones duplicadas de `.header`, `.header-title` y `.bottom-nav` en una sola regla canónica sin abuso de `!important`.
- **Prueba necesaria para verificarla:**
  - Script de validación UTF-8 en pre-commit/CI verificando 0 ocurrencias de `\uFFFD` en todo el repositorio.

---

#### [B-05] Código muerto e invocaciones a `window.activeCurrentNav` inexistente + alta duplicación de utilidades entre módulos
- **Categoría:** Arquitectura / Mantenibilidad
- **Archivo y línea:** Llamadas a `window.activeCurrentNav` en [dashboard.js:607](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/dashboard.js#L607), [pedidos.js:353](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/pedidos.js#L353), [clientes.js:185](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/clientes.js#L185), [prospects.js:572](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/prospects.js#L572), [mapa.js:200](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/mapa.js#L200) y [analytics.js:608](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/analytics.js#L608); reimplementaciones locales de `escapeHtml`, `parseLocalDate`, `extractPrimaryPhone` y `parseValidCoords` en 7 archivos distintos.
- **Cómo reproducirlo:**
  1. Comprobar `typeof window.activeCurrentNav` en consola (`"undefined"`).
  2. Comparar `_parseDashLocalDate`, `_parsePedidoLocalDate`, `_parseClientLocalDate`, `_parseProsLocalDate`, `_parseMapLocalDate`, `_parseAnalyticsLocalDate` y `parseIdeasDate` (con sutiles diferencias de validación entre ellas: por ejemplo `_parsePedidoLocalDate` valida fechas imposibles como `31/02/2026`, mientras las demás las desbordan silenciosamente al `03/03/2026`).
- **Impacto:** Inconsistencias sutiles en casos límite de fechas/teléfonos entre pantallas y sobrecarga de mantenimiento.
- **Corrección recomendada:**
  - Centralizar `parseLocalDateStrict` en `common.js` (con la validación estricta de `pedidos.js:66-85`) y reutilizarla desde todos los módulos, eliminando las llamadas huérfanas a `window.activeCurrentNav`.
- **Prueba necesaria para verificarla:**
  - Suite de tests unitarios sobre `window.parseLocalDate` comprobando formatos ISO, `DD/MM/YYYY`, bisiestos (`29/02/2024` válido vs `29/02/2026` rechazado).

---

#### [B-06] Bloqueo de `body` scroll inconsistente al abrir/cerrar varios modales secundarios
- **Categoría:** Experiencia de uso móvil
- **Archivo y línea:** [src/js/render/dashboard.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/dashboard.js#L951-L959), [dashboard.js:1098](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/dashboard.js#L1098), [dashboard.js:1875](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/dashboard.js#L1875), [src/js/render/common.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/common.js#L1777) y [src/js/render/analytics.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/analytics.js#L1785)
- **Cómo reproducirlo:**
  1. Abrir `visitNotesModal` (`document.body.classList.add('no-scroll')`) encima de otro modal o cerrarlo directamente (`document.body.classList.remove('no-scroll')` en `dashboard.js:1877` sin comprobar si queda otro modal abierto); o abrir `rankingModal`, `reportModal`, `calendarModal`, `commSelectorModal` o `ideasQuickVisitModal`, que no llaman a `syncModalBodyScroll()`.
- **Impacto:** Desplazamiento accidental del fondo detrás del modal o bloqueo residual de scroll tras cerrar modales encadenados.
- **Corrección recomendada:**
  - Sustituir todas las manipulaciones directas de `document.body.style.overflow` y `classList.add/remove('no-scroll')` por llamadas exclusivas a `window.syncModalBodyScroll()`.
- **Prueba necesaria para verificarla:**
  - Test abriendo dos modales superpuestos, cerrando el superior y comprobando que `document.body.classList.contains('no-scroll')` sigue siendo `true` hasta cerrar también el inferior.

---

## 3. Sospechas y Riesgos Potenciales (Requieren Confirmación en Entorno / Datos Reales)

#### [S-01] (Alta) Posible agotamiento de cuota o límite de tamaño de payload (50 MB / 6 min) en Google Apps Script conforme crezca el histórico de pedidos y visitas
- **Archivo y línea:** [google-apps-script.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/google-apps-script.js#L194-L202), [google-apps-script.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/google-apps-script.js#L298-L315) y [src/js/render/system.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/system.js#L583-L615)
- **Motivo de la sospecha:** Cada `Backup_App_YYYY-MM-DD_HH-MM.json` incluye **todos** los años históricos (`orders`, `clients`, `visitHistory` ilimitado por cliente, `visit_notes` ilimitado y `prospects`). Además, `startBackupScheduler` crea un archivo nuevo cada día laborable sin política de rotación/retención automática. Con miles de archivos en la carpeta `"Copias seguridad App Gestión"`, el bucle `while (filesIterator.hasNext())` de `?action=list` (`google-apps-script.js:145-163`) se irá degradando linealmente hasta superar el timeout de red de 15 s.
- **Cómo verificarlo:** Comprobar el número actual de archivos acumulados en la carpeta de Google Drive y medir el tiempo de respuesta de `?action=list` con >300 copias.
- **Mitigación recomendada:** Implementar retención automática en Apps Script (ej. conservar las últimas 30 copias diarias + 1 mensual histórica, moviendo las sobrantes a papelera) y limitar la respuesta de `list` a las `N` más recientes.

---

#### [S-02] (Alta) Conflicto "el último en escribir gana" (*Last-Write-Wins* de archivo completo) si se usa la app en dos dispositivos simultáneamente (p. ej. móvil + tablet/PC)
- **Archivo y línea:** [src/js/data-manager.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/data-manager.js#L1163-L1250) (`syncAllClientsToDriveExcel`)
- **Motivo de la sospecha:** A diferencia de `syncProspectsWithDrive` (`data-manager.js:1947`), que primero hace `pullProspectsFromDrive({ merge: true })` y luego `pushProspectsToDrive()`, la sincronización de clientes `flushPendingClientSync` → `syncAllClientsToDriveExcel` **sube directamente toda la tabla local de clientes sobrescribiendo `Clientes_CON_COORDENADAS.xlsx` sin descargar ni fusionar antes los cambios remotos**. Si la app solo la usa una única persona desde un único teléfono Android, el riesgo es bajo; pero si edita el Excel en el PC y luego el móvil sube un cambio pendiente sin haber pulsado antes `Bajar Drive`, el móvil sobrescribe los cambios hechos en el PC.
- **Cómo verificarlo:** Confirmar con el usuario si edita `Clientes_CON_COORDENADAS.xlsx` desde ordenador u otro dispositivo en paralelo al uso del teléfono.
- **Mitigación recomendada:** Antes de subir en `flushPendingClientSync`, descargar o verificar `lastUpdated` / `ETag` del archivo en Drive y ejecutar la fusión inteligente (`merge`) si la versión remota es más reciente que la última sincronización conocida.

---

#### [S-03] (Media) Posible pérdida silenciosa de estados de facturación (`noTampo` / `facturadoTodo`) si se restaura un Excel generado por versiones antiguas o editado con cabeceras en español
- **Archivo y línea:** [src/js/data-manager.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/data-manager.js#L3079-L3083) frente a [src/js/data-manager.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/data-manager.js#L3280-L3292)
- **Motivo de la sospecha:** `importBackupFromExcel` acepta cabeceras en español para `"Nº Pedido"`, `"Fecha"`, `"Cliente"`, `"Importe"`, `"Nuevo Cliente?"` y `"Comentarios"` (como las de `Resumen_AÑO.xlsx`), pero para el estado de facturación solo lee `o.noTampo` y `o.facturadoTodo`. Si el usuario importa por equivocación un archivo `Resumen_AÑO.xlsx` o un listado exportado de Pedidos pensando que es un Backup Excel, **todos los pedidos del año importado perderán `facturadoTodo` y pasarán masivamente a estado `"En Almacén"`**.
- **Cómo verificarlo:** Probar en entorno aislado la importación de un `Resumen_2025.xlsx` en `Copia en Excel → Importar`.
- **Mitigación recomendada:** Rechazar en `importBackupFromExcel` libros que no sean copias completas (por ejemplo verificando una marca `_backupType: 'full'` en `Config` o avisando explícitamente si la hoja `Pedidos` no contiene la columna `facturadoTodo`).

---

#### [S-04] (Media) Falso cierre del teclado o salto de scroll en teléfonos Android con teclados flotantes / pantalla dividida
- **Archivo y línea:** [src/js/main.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/main.js#L492-L495) y [src/js/main.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/main.js#L600-L616)
- **Motivo de la sospecha:** `initGlobalMobileKeyboardFix` fija `baselineHeight` al cargar y solo lo actualiza hacia arriba (`if (vvH > baselineHeight)`). Si la app arranca con barras del navegador visibles o cambia la altura útil (rotación accidental en navegador no instalado, barra de llamada entrante en Android o Gboard en modo flotante donde `vvH` no baja más de `90px`), `kbLikelyOpen` puede desincronizarse ocultando o mostrando `.bottom-nav` a destiempo.
- **Cómo verificarlo:** Probar con Gboard normal y flotante y durante una llamada activa en Android.
- **Mitigación recomendada:** Combinar `navigator.virtualKeyboard` (disponible en Chromium Android) o recalibrar `baselineHeight` en `orientationchange` y cuando ningún campo editable tenga el foco (`!isEditableTextField(document.activeElement)`).

---

#### [S-05] (Baja) Límite de longitud de URL en `openIdeasDayGoogleMaps` y `openAppWhatsApp` con rutas largas (>8 paradas)
- **Archivo y línea:** [src/js/render/analytics-ideas.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/analytics-ideas.js#L1707-L1736) y [src/js/render/common.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/common.js#L1688-L1691)
- **Motivo de la sospecha:** Si el comercial añade varias paradas de reserva a un día (`addReserveStopToIdeasDay`) superando **10 puntos GPS** (origen + 9 paradas), la app oficial de Google Maps en Android ignora o trunca los waypoints a partir del décimo punto en URLs `/maps/dir/p1/p2/...`.
- **Cómo verificarlo:** Añadir 4 paradas extra a un día de 8 paradas en `Ideas de Visita` y pulsar `Ruta Maps` en Android.
- **Mitigación recomendada:** Limitar a 10 puntos por tramo de Google Maps (o dividir en "Tramo Mañana" y "Tramo Tarde" si hay >9 paradas con GPS).

---

## 4. Estrategia y Cobertura de Pruebas Recomendada

Para pasar del **0 % actual** a una red de seguridad sólida sin tocar datos reales del usuario, se recomienda introducir una suite ligera con **Vitest + `fake-indexeddb` + JSDOM** (ejecutable offline en <3 segundos):

1. **Tests unitarios críticos de persistencia y fusión (`LocalDB` + `DataManager`):**
   - `restoreFullBackup` e `importBackupFromExcel` con tablas vacías (`[]`), datos corruptos y cola `pending_client_ops` activa.
   - `importClientsFromExcel` y `syncProspectsWithDrive` (resolución de conflictos por `updatedAt`, tombstones `deletedIds`, preservación de `visitHistory` y `_extraCols`).
   - `parseIntegerEuro`, `parseLocaleNumber`, `_normalizeExcelDate`, `getYearFromDate` y `getMonthFromDate` con separadores españoles (`1.234 €`, `1.234,50`), anglosajones, años de 2 dígitos y fechas inválidas.
   - Transición automática de cambio de año (`_ensureGoalsForCurrentYear`, `checkAndAutoFillSales` el 23 de diciembre y en enero, reinicio de numeración `AÑO-1`).
2. **Tests de seguridad y sanitización DOM:**
   - Inyección de payloads XSS (`'"><img src=x onerror=...>`, `1');alert(1);//`) en todos los campos de cliente, pedido, departamento y posible cliente, renderizando cada vista en JSDOM y verificando que ningún atributo `on*` ni nodo ejecutable se inyecta sin escapar.
   - Validación de URLs y dominios permitidos en `_appendAuthToken` y `_buildAppsScriptUrl`.
3. **Tests de navegación Android (`popstate`) y Service Worker:**
   - Matriz completa de apertura de modales simples y apilados simulando el evento `popstate` (botón Atrás de Android).
   - Test de `trimRuntimeCache` en `sw.js` simulando >250 teselas para garantizar que las fuentes e iconos offline nunca son expulsados.

---

## 5. Plan de Correcciones por Fases

> **Nota:** De acuerdo con las reglas del proyecto, cualquier cambio funcional que se aplique en estas fases deberá actualizar simultáneamente `MANUAL_SECTIONS` en [src/js/render/common.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/src/js/render/common.js#L517) y las versiones de caché en [index.html](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/index.html#L180) y [sw.js](file:///c:/Users/Usuario/Desktop/Mis%20Herramientas/App%20Ventas%20con%20src/sw.js#L9).

### Fase 1 — Urgente: Prevención de pérdida de datos, bloqueos en ruta y brechas críticas de seguridad
1. **Blindar Google Apps Script y credenciales ([C-01], [C-03], [A-04], [A-06], [A-11]):**
   - Añadir `LockService.getScriptLock()` y limpieza de duplicados en `google-apps-script.js`.
   - Mover `action=delete` de `doGet` a `doPost`, exigir `API_SECRET` obligatorio, validar HTTP 200 en `fileToBase64`, quitar `DEFAULT_SCRIPT_URL` hardcodeada de `common.js`, validar dominio `https://script.google.com` en `system.js` y rotar la URL de despliegue.
2. **Aislar datos reales del árbol público ([C-02]) y corregir XSS ([A-05]):**
   - Sacar `historico_appsheet/` y `google-apps-script.js` de la carpeta pública desplegable (más `.gitignore`) y corregir el `onclick` vulnerable de `diagnostico.js:779`.
3. **Corregir pérdidas de datos en Backups y Sincronización ([A-01], [A-02], [A-03], [A-10]):**
   - No borrar `pending_client_ops` si el Excel no restaura `Clientes`; restaurar correctamente colecciones vacías `[]`; preservar `visitHistory` en la sincronización de Drive; permitir bajas limpias desde Drive y subir el timeout de backup/restauración en `system.js` de 15 s a 60 s.
4. **Garantizar Mapa y UI 100 % operativos en Android online y offline ([A-07], [A-08]):**
   - Cambiar `<meta name="referrer">` a `strict-origin-when-cross-origin` para evitar bloqueos HTTP 403 de OpenStreetMap/Nominatim.
   - Auto-alojar `Material Icons Round` e `Inter` localmente en `CORE_ASSETS` y aislar la caché de teselas del mapa para que jamás expulse iconos ni librerías en modo sin cobertura.

### Fase 2 — Estabilidad funcional y experiencia nativa Android
1. **Reparar el botón/gesto físico "Atrás" de Android en toda la app ([A-09], [B-06]):**
   - Corregir `newProspectModal`, `newDeptModal` y `.open` en `mapClusterSheet`; registrar todos los modales apilados (`commSelectorModal`, `commPrefsModal`, `previewModal`, `previewPedidosModal`, `exportPedidosModal`, `ideasQuickVisitModal`, `rankingModal`); soportar `totales_detail` en `popstate`; eliminar el listener `popstate` duplicado de `clientes.js` y unificar `syncModalBodyScroll()`.
2. **Corregir lógica de fechas, correlativos de pedido y automatismos ([M-01], [M-02], [M-03], [M-05], [M-06]):**
   - Recalcular `orderId` al cambiar el año de `#orderDate` en pedidos nuevos; preservar `dateISO` local; endurecer `_normalizeExcelDate` y `getOrders()`; implementar `window.showToast`; sincronizar `flushPendingProspectSync` en arranque y disparar verificación de Auto-Backup 20:30 en `visibilitychange`.
3. **Integración PWA en Android ([M-04], [M-10], [B-03]):**
   - Enrutar `location.hash` al iniciar para activar los `shortcuts` del icono de Android, exponer el selector de Modo Oscuro (`Claro / Oscuro / Automático`) y crear un icono `maskable` con margen seguro del 80 %.

### Fase 3 — Rendimiento, dependencias, accesibilidad y suite de pruebas
1. **Optimización de rendimiento, batería y caché ([M-07], [M-08], [M-09], [B-02]):**
   - Vendoring local (o SRI + CSP) de librerías externas y actualización/sustitución de `xlsx-js-style`; eliminación de los 1,13 MB de imágenes huérfanas en `sw.js`; caché en memoria en `DataManager` para eliminar la triple lectura de IndexedDB en `Dash`; respeto de `prefers-reduced-motion` en `goldPulse` y pausa de timers en segundo plano.
2. **Accesibilidad móvil, ergonomía táctil y limpieza CSS ([M-11], [B-01], [B-04], [B-05]):**
   - Etiquetado accesible (`for` / `aria-label`) de los 57 controles pendientes, `role="dialog" aria-modal="true"` en modales, aumento de áreas táctiles `< 44px`, limpieza de codificación UTF-8 en `main.css` y centralización de helpers duplicados.
3. **Implantación de suite de pruebas automatizadas (Sección 4):**
   - Configurar tests unitarios y de regresión en memoria (`Vitest` + `fake-indexeddb`) cubriendo backups, colas offline, parseo numérico/fechas, sanitización XSS y navegación `popstate`.
