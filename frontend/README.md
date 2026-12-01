# Coffee Zone — Frontend

Frontend de React + Vite para el MVP, con registro, Login y sesión JWT conectados a la API. Las publicaciones, comentarios y edición de perfil conservan sus servicios locales en memoria y su diseño existente.

**Los cambios de contenido se conservan al navegar y se reinician al recargar o cerrar sesión.** El tema y tamaño de texto persisten en localStorage; el JWT de sesión se guarda en sessionStorage. No hay publicación remota ni subida de archivos a un servidor.

## Tecnologías y requisitos

- Node.js **24.x** y npm.
- React y React DOM 19, JavaScript/JSX y módulos ES.
- Vite 8 con su plugin de React.
- React Router DOM 7 en modo declarativo.
- ESLint 10 con reglas de JavaScript, React Hooks y React Refresh.
- CSS propio y React Icons, sin librerías adicionales de UI, estado o cliente HTTP.

package.json declara las dependencias y package-lock.json fija las versiones resueltas.

## Instalación y ejecución

Esta integración se prepara en **frontend-auth-session**, creada desde `origin/develop` (`e7536ba`). Desde la raíz del repositorio:

~~~sh
cd frontend
npm install
npm run dev
~~~

Para instalaciones reproducibles con el lockfile, usar npm ci. Abrir la URL que indique Vite. No hace falta iniciar Express ni MongoDB.

~~~sh
npm run lint
npm run build
npm run preview
~~~

lint revisa JS/JSX sin permitir advertencias. build genera dist/; preview sirve esa compilación para revisión local. node_modules/ y dist/ están ignorados.

Al publicar esta SPA, el hosting deberá devolver index.html para las rutas del frontend, permitiendo abrirlas directamente o recargarlas con BrowserRouter.

## Variables de entorno

La configuración pública de la API está disponible en .env.example:

~~~dotenv
VITE_API_URL=http://localhost:3000/api
~~~

Para un entorno nuevo, copiar .env.example a .env (PowerShell: Copy-Item .env.example .env); conservar el archivo local si ya existe. `src/services/apiConfig.js` lee `import.meta.env.VITE_API_URL`, valida una URL absoluta HTTP/HTTPS sin credenciales, query ni fragmento, y normaliza sus barras. Si la variable no está definida, utiliza `http://localhost:3000/api`; un valor explícito vacío o inválido genera `INVALID_API_URL`. Configurar la URL del backend correspondiente antes de compilar para otro entorno. Reiniciar Vite al cambiar .env. `src/services/api.js` conserva el export `apiBaseUrl` por compatibilidad.

Las variables VITE_* son públicas: no incluir secretos, tokens privados ni credenciales de MongoDB. .env y sus variantes están ignorados; .env.example sí se versiona.

## Cliente HTTP y servicios de API

Registro, Login y sesión utilizan esta infraestructura HTTP. Los servicios de contenido local no la invocan todavía. No se necesita Axios: se utilizan `fetch`, `Headers`, `URL`, `AbortController` y `AbortSignal.any` nativos.

| Archivo en `src/services/` | Responsabilidad |
| --- | --- |
| `apiConfig.js` | URL base desde Vite, normalización y construcción de URLs/query. |
| `apiClient.js` | Singleton `api` exportado por defecto y fábrica `createApiClient`; métodos GET, POST, PUT, PATCH y DELETE; JSON, JWT, cancelación y errores centralizados. |
| `ApiError.js` | Error común con `status`, `code`, `message`, `details` opcionales y `retryAfter`. |
| `authApi.js` | `register(data, options)` y `login(data, options)`, públicos, mediante POST. |
| `usersApi.js` | `getMe(options)`, `updateMe(data, options)` y `changePassword(data, options)` privados; `getPublicProfile(username, options)` público. |
| `api.js` | Exports compatibles de configuración y acceso a `api`, `createApiClient` y `ApiError`. |
| `localData.js` | Servicios locales actuales, sin cambios ni conexión HTTP. |

### Solicitudes y respuestas

```js
import api from './services/apiClient.js'; // Ajustar la ruta relativa al módulo consumidor.

const health = await api.get('/health');
const login = await api.post('/auth/login', { email, password });
// Se conserva el JSON completo: login.data.token y login.data.user.
```

Todos los métodos devuelven **el contenido JSON completo**, sin extraer automáticamente `data` ni eliminar propiedades adicionales. Las respuestas vacías (incluidos 204 y 205) devuelven `null`. GET y DELETE reciben `(path, options)` y no llevan body; POST, PUT y PATCH reciben `(path, data, options)`. `data` se serializa como JSON y añade `Content-Type: application/json`; si se omite, no envía ese header. `Accept` siempre es `application/json`. `FormData` conserva el body y deja que fetch establezca su Content-Type con el boundary; no se implementa un endpoint de subida.

Los paths son relativos a la base: usar `/users/me`, no `/api/users/me` ni una URL absoluta. Los prefijos repetidos, URLs externas y segmentos `..` se rechazan con `INVALID_REQUEST`. Para parámetros de ruta variables usar `encodeURIComponent`; `usersApi.getPublicProfile` ya lo hace. Las opciones admitidas son `{ query, headers, auth, signal }`. Query acepta un objeto de valores string/número/booleano, arrays como claves repetidas o `URLSearchParams`; omite null/undefined y conserva false/0. Se añaden headers propios sin modificar los originales. No escribir query o fragmentos dentro del path: usar `query`.

Las opciones de headers deben respetar CORS. El backend actual permite GET/POST/PUT/PATCH/DELETE/OPTIONS y los headers Authorization/Content-Type; no agregar X-Request-ID sin configurar CORS explícitamente. La API completa incluye posts, likes y comentarios, pero sus pantallas siguen usando datos locales y no se integran en esta tarea. Contratos actuales: [guía del backend](../backend/docs/frontend-integration.md).

### JWT y servicios específicos

```js
import api from './services/apiClient.js';
import authApi from './services/authApi.js';
import usersApi from './services/usersApi.js';

// Esta conexión ya la administra AuthProvider mediante sessionStore.
// readCurrentToken debe devolver el token actual o null; puede ser asíncrona.
api.setTokenProvider(readCurrentToken);

const result = await authApi.login({ email, password });
// Ejemplo del contrato; los formularios llaman useAuth().login, no duplican esta lógica.
const profile = await usersApi.getMe();
const updated = await usersApi.updateMe({ bio: 'Software developer' });
```

Antes de `getMe`, sessionStore hace que el proveedor devuelva el token obtenido. El cliente consulta al proveedor en cada solicitud con `auth: true` y construye `Authorization: Bearer <token>`. También se puede usar `api.get('/users/me', { auth: true })`. Los métodos privados de `usersApi` fuerzan esa opción; registro, login y consulta pública fuerzan `auth: false`, aunque el consumidor indique otra cosa. No pasar Authorization manualmente en `headers`.

Una solicitud privada sin token falla localmente con `AUTH_TOKEN_MISSING`, `status: null` y sin llamar al servidor. Si el proveedor falla o devuelve un token con espacios internos, se usa `AUTH_TOKEN_UNAVAILABLE`. `api.setTokenProvider(() => null)` desconecta el proveedor. Para una instancia independiente, `createApiClient({ baseUrl, getToken })`; las fábricas `createAuthApi(client)` y `createUsersApi(client)` permiten asociarle servicios.

El transporte no guarda tokens ni accede al almacenamiento. AuthProvider configura `setTokenProvider`, `setAuthSignalProvider` y `setAuthFailureHandler`. Una instancia sin estos últimos hooks conserva el comportamiento anterior. El handler invalida únicamente un 401 `UNAUTHORIZED` de una solicitud autenticada de la sesión vigente; login público e `INVALID_CURRENT_PASSWORD` no cierran sesión. Logout aborta las solicitudes privadas, incluso si tienen un signal propio, y se ignoran respuestas tardías. El cliente no genera ni renueva JWT, no envía cookies y rechaza redirects HTTP. No imprime headers, tokens, cuerpos ni errores de transporte.

Login utiliza `authApi.login`, toma `result.data.token` y carga la cuenta mediante `usersApi.getMe` antes de autenticar y navegar a Home. Sign Up conserva `authApi.register`, validaciones, duplicados y la navegación a Login: el registro no emite token. El perfil y el cambio de contraseña de Settings siguen siendo locales/pendientes de integración; su contrato remoto está en [users-api](../backend/docs/users-api.md).

### Autenticación y sesión

`AuthProvider` monta un único `sessionStore` y expone `useAuth()` con `user`, `status`, `isAuthenticated`, `isInitializing`, `login(credentials, { signal })`, `logout()`, `refreshUser({ signal })` y `retrySession()`. Los componentes no mantienen una segunda copia del token o del usuario autenticado. Sidebar muestra la cuenta real; el perfil de demostración de las pantallas locales sigue separado.

Estados: `initializing`, `anonymous`, `authenticating`, `authenticated` y `unavailable`. Durante inicialización no se muestran vistas privadas ni se redirige anticipadamente. El store comparte la promesa inicial, incluido el ciclo de montaje de React StrictMode, para no duplicar `/users/me`.

El JWT se guarda bajo `coffee-zone-session-token` en **sessionStorage**, después de comprobar `/users/me`. Una recarga restaura ese token y vuelve a validarlo en el servidor; nunca se considera autenticado al usuario por encontrar un string guardado. Solo se conserva el token: no contraseñas, borradores ni una copia persistida del perfil. Si el navegador bloquea almacenamiento, Login funciona en memoria durante la visita, sin restauración después de recargar.

**Límite de seguridad:** sessionStorage es accesible a JavaScript del mismo origen y un XSS podría robar el JWT. La duración sigue `exp` del servidor y se cierra la sesión local al vencer. No es una cookie HttpOnly, no hay refresh tokens ni revocación remota. Logout borra el token local, pero una copia robada podría seguir vigente hasta expirar. Las pestañas usan almacenamiento separado; la duplicación/restauración de pestañas depende del navegador.

Un 401 `UNAUTHORIZED` al restaurar elimina la sesión. Un fallo temporal de red, 5xx o respuesta inesperada conserva el token y pasa a `unavailable`: se ofrece **Try again** o **Clear session**, sin afirmar que las credenciales hayan vencido. El reintento es explícito, no un bucle automático. Los errores de Login muestran validaciones, credenciales inválidas, 429 con Retry-After o fallo de conexión mediante ApiError; no se navega antes de completar `/me`.

Logout cancela Login/restauración/refresco y solicitudes privadas, borra usuario y token, y aumenta `sessionRevision`. Esa revisión remonta DataProvider y sus pantallas: se descartan contenido, borradores y cachés locales; `dispose` libera URLs de archivos. Un resultado de la sesión anterior no puede restaurar la cuenta, actualizar el UI ni cerrar una sesión posterior. La apariencia se conserva. El cleanup final del proveedor cancela sus tareas; el probe de StrictMode no dispara otra inicialización.

Sign Up conserva diseño, loading, bloqueo de doble envío y redirección a Login sin autenticar. Solo se corrigieron errores concretos: éxitos con envelope inválido no se consideran registros confirmados; cancelaciones y excepciones inesperadas no muestran errores técnicos. Las reglas siguen el backend: nombre 2–80, username 3–30 ASCII/`_`, email hasta 254, contraseña de al menos 8 puntos de código Unicode y máximo 72 bytes UTF-8. Login permite claves antiguas cortas y conserva sus espacios, rechazando vacíos y más de 72 bytes.

Home e hilos permanecen públicos por decisión del equipo. Profile y Settings requieren sesión; Login y Sign Up redirigen a Home cuando ya existe una sesión validada. Las comprobaciones de rutas del frontend complementan la autorización del backend.

### Errores, reintentos y cancelación

```js
import { ApiError } from './services/ApiError.js';

const controller = new AbortController();
try {
  const health = await api.get('/health', { signal: controller.signal });
  // Usar health.data.status.
} catch (error) {
  if (error.name !== 'AbortError' && error instanceof ApiError) {
    // Mostrar error.message; asociar error.details a los campos cuando existan.
    // Para 429, error.retryAfter indica los segundos antes de volver a intentar.
  }
}
// Llamar controller.abort() al cancelar o desmontar el consumidor.
```

| Situación | Resultado |
| --- | --- |
| HTTP 4xx | `ApiError` conserva status y código del backend, y su mensaje cuando es seguro. `details` conserva únicamente field/message válidos. Incluye 400, 401, 403, 404, 409, 413, 415, 429 y otros estados. |
| HTTP 5xx | Conserva status/código seguro; utiliza mensaje genérico y omite detalles técnicos. |
| HTTP sin envelope de error o HTML de proxy | Conserva el estado observado, con `HTTP_ERROR` y mensaje seguro; no expone contenido crudo. |
| 429 / Retry-After | `retryAfter` expresa segundos, admite número o fecha HTTP y vale `null` si falta o es inválido. El backend expone este header mediante CORS. |
| Fetch rechaza sin respuesta | `NETWORK_ERROR`, `status: null`; no se inventa HTTP 500. El navegador no permite distinguir de manera fiable backend caído, red y bloqueo CORS: comprobar Network/CORS y disponibilidad del servidor. |
| Respuesta exitosa no JSON | `INVALID_RESPONSE` con el status observado. |
| JSON malformado | `INVALID_JSON_RESPONSE` con el status observado. |
| Fallo al leer el body | `RESPONSE_READ_ERROR` con el status observado. |
| Cancelación | `DOMException` con `name: 'AbortError'`, sin exponer el motivo original; manejarla sin mostrar un error al usuario. |

No se adjuntan causas, requests, responses, URLs o cuerpos crudos a `ApiError`. Se filtran valores de token/contraseñas enviados y patrones técnicos sensibles de mensajes y detalles. Los errores de configuración/entrada también usan `ApiError` con status null. El consumidor debe mirar `code` además de status: un 401 de login (`INVALID_CREDENTIALS`) o de contraseña actual (`INVALID_CURRENT_PASSWORD`) no equivale necesariamente a una sesión vencida.

El transporte no reintenta ni deduplica solicitudes: cada llamada explícita produce como máximo un intento de fetch. El store comparte las solicitudes de inicialización/Login en curso y los formularios bloquean doble envío; las URLs, headers y tratamiento HTTP no se duplican en componentes.

### Pruebas del transporte

Desde `frontend/`:

```sh
npm test
npm run lint
npm run build
```

Se utiliza `node:test` de Node 24. `test/apiClient.test.js` usa fetch simulado y respuestas nativas para métodos/JSON/FormData, autenticación, errores, Retry-After y AbortSignal. `test/apiConfig.test.js` comprueba normalización, query y paths; también utiliza Vite para verificar realmente `import.meta.env.VITE_API_URL`, deshabilitando la lectura de `.env`. `test/apiServices.test.js` verifica los seis contratos mediante fetch simulado. `test/sessionStore.test.js` cubre sesión, expiración, carreras y decisiones de rutas; `test/authUi.test.js` monta componentes reales mediante Vite y jsdom, única dependencia nueva y solo de desarrollo. Las pruebas no crean usuarios, no usan MongoDB ni realizan solicitudes de red. Pueden requerir permiso para iniciar el subproceso local de Vite; no prueban CORS en un navegador real.

## Organización

~~~text
src/
├── assets/images/       # Logos originales
├── components/
│   ├── common/          # Avatar, BrandLogo, Icon y PagePlaceholder
│   ├── layout/          # PageHeader, Sidebar y RightSidebar
│   ├── auth/            # AuthField, LoginForm y RegisterForm
│   ├── posts/           # CreatePost, PostCard, EditPostModal,
│   │                    # AttachmentPicker y PostAttachments
│   ├── profile/         # ProfileHeader y EditProfileModal
│   └── comments/        # CommentForm
├── context/             # AuthContext/AuthProvider y DataContext/DataProvider
├── hooks/               # useAuth, useData y useAttachments
├── layouts/             # AppLayout y AuthLayout
├── pages/               # Home, Profile, Settings, Thread, Login,
│                        # Register y NotFound
├── routes/AppRouter.jsx
├── services/            # Cliente HTTP, sessionStore, authApi/usersApi y localData.js
├── utils/               # previewPosts.js y authValidation.js
├── styles/              # variables.css, global.css y layout.css
├── App.jsx
└── main.jsx
~~~

App.jsx monta AuthProvider y BrowserRouter; DataProvider conserva los datos locales al navegar y se remonta cuando cambia sessionRevision. AuthGuard administra acceso privado y acceso de invitados. Los layouts usan Outlet y no contienen solicitudes HTTP.

| Ruta | Página | Acceso |
| --- | --- | --- |
| / | HomePage | Público, AppLayout |
| /profile | ProfilePage | Privado, AppLayout |
| /settings | SettingsPage | Privado, AppLayout |
| /posts/:postId | ThreadPage | Público, AppLayout |
| /posts/:postId/comments/:commentId | ThreadPage | Público, AppLayout |
| /login | LoginPage | Invitados, AuthLayout |
| /register | RegisterPage | Invitados, AuthLayout |
| Otras | NotFoundPage | Público, AppLayout |

## Datos y servicios locales

utils/previewPosts.js contiene el perfil inicial de Alex Morgan y cinco publicaciones con comentarios anidados. Home usa el listado unificado; Profile comienza con las tres publicaciones propias presentes en ese listado. Estos ejemplos no son un contrato de API ni representan una sesión autenticada.

services/localData.js crea una instancia independiente con una copia de los datos iniciales y expone:

- getSnapshot y subscribe para leer y observar el estado compartido.
- createPost y updatePost para publicar y editar contenido propio.
- addComment para responder un post o comentario.
- toggleLike para alternar el like y su contador.
- updateProfile para guardar campos e imágenes del perfil.
- dispose para liberar las URLs de archivos que pertenecen al servicio.

Las mutaciones son métodos asíncronos que notifican a los componentes mediante useData y useSyncExternalStore. No escriben en localStorage, sessionStorage ni en los archivos JavaScript. Una recarga crea una instancia nueva y descarta publicaciones, comentarios, likes, perfil e imágenes modificados. Un enlace a una publicación creada localmente deja de existir tras recargar.

### Publicaciones y adjuntos

CreatePost acepta texto, código o adjuntos: cualquiera de los tres permite publicar sin exigir los otros. Los espacios solos no son contenido válido. El editor opcional conserva código y lenguaje al ocultarlo; el código y el HTML se muestran como texto, nunca se ejecutan.

Al publicar se agrega la tarjeta al feed y se limpia el borrador. En el menú de las tarjetas propias se puede abrir EditPostModal; también se pueden editar los comentarios propios. Guardar mantiene el ID, fecha de creación, likes y respuestas, y muestra la marca Edited. Cancelar descarta los cambios del borrador. El servicio comprueba la propiedad antes de editar. No hay eliminación de publicaciones.

AttachmentPicker permite seleccionar varios archivos y useAttachments administra validación, previews y limpieza:

- Imágenes PNG, JPG, WebP o GIF, hasta **10 MB por imagen**, comprobando que se puedan decodificar.
- Archivos generales de hasta **25 MB por archivo**.
- Los archivos generales se ofrecen como descargas con su nombre original y tipo application/octet-stream, sin previsualizar HTML u otros documentos ejecutables.
- Los recursos guardados tienen URLs independientes de las del borrador. Cancelar una edición no elimina los adjuntos publicados; reemplazarlos o quitarlos al guardar libera los recursos que dejan de usarse.

No se impone un límite de caracteres ni de cantidad de adjuntos sin acordarlo con backend. Los archivos permanecen únicamente en memoria durante esta visita; no se suben a ningún servidor.

### Comentarios y likes

ThreadPage mantiene las sidebars, muestra el elemento seleccionado y sus respuestas directas, y permite abrir hilos anidados. Incluye enlaces al post original y al comentario padre. El botón superior vuelve al origen por historial; en una entrada directa vuelve al padre, Home o Profile según corresponda. IDs inexistentes o comentarios de otro post muestran NotFound. Reply enfoca el formulario sin agregar una entrada al historial.

CommentForm publica texto o adjuntos en el estado compartido, actualiza el contador y limpia el borrador. Los likes de posts y comentarios funcionan localmente. La búsqueda de GIFs mediante GIPHY sigue deshabilitada; se puede adjuntar un GIF propio desde el selector de imágenes.

### Perfil

ProfilePage obtiene el perfil local compartido y permite alternar Posts y Replies. Sidebar muestra el usuario autenticado real. EditProfileModal conserva su comportamiento local y todavía no modifica la cuenta de la API: guarda nombre, username sin @, bio, ubicación, banner y foto durante la visita; los cambios de autor se reflejan también en las publicaciones y respuestas locales propias.

El diálogo nativo mantiene el foco dentro y bloquea el scroll del fondo. Location aparece debajo de Bio. El avatar se superpone al banner; hover o foco oscurecen las imágenes y muestran sus controles. En dispositivos sin hover, los iconos permanecen visibles. También se pueden quitar las imágenes.

Banner y foto aceptan PNG, JPG o WebP de hasta **10 MB**, comprobando que se puedan abrir. Una selección inválida mantiene la anterior y muestra un error asociado. Guardar espera las comprobaciones pendientes; cancelar descarta el borrador sin modificar el perfil. Al reabrir se muestran los datos guardados durante la visita. No hay campos de contraseña en este modal.

### Apariencia y autenticación

Settings contiene las pestañas Appearance y Password, con relaciones accesibles y navegación de pestañas mediante flechas, Home y End.

Elegir Light/Dark o Small/Medium/Large aplica y guarda la preferencia inmediatamente. Se usan data-theme y data-font-size, y las claves coffee-zone-theme y coffee-zone-font-size. index.html las restaura antes de React y CSS; valores inválidos o almacenamiento inaccesible mantienen Dark y Medium. Los fallos de cada preferencia son independientes y no impiden aplicar el cambio durante la visita.

Login y registro están conectados a la API como se documenta arriba. Password conserva la validación local e informa que el cambio remoto está pendiente. Remember me y Forgot password? siguen deshabilitados. Los datos sensibles del borrador de Password se descartan al salir de su pestaña o cerrar sesión. Logout está disponible en Sidebar tanto en escritorio como en navegación compacta/móvil.

RightSidebar mantiene la búsqueda y Follow deshabilitados, con tendencias estáticas. No se simulan esas acciones.

## Diseño y responsive

Se conserva la referencia de Figma, los bordes sutiles y la paleta violeta:

- #2C0A4A: Dark Purple.
- #531887: Primary Purple.
- #8D34DB: Accent Purple.
- #CDB4E2: Light Purple.

variables.css centraliza colores, tipografía, espacios y dimensiones. Small usa escala 0.875, Medium 1 y Large 1.125. Solo cambia el texto; el tamaño raíz de 16 px, espacios, columnas, iconos e imágenes se mantienen. El código conserva scroll horizontal interno y los modales tienen scroll interno en pantallas bajas.

- Desde 1200 px: tres columnas, ancho máximo de 1440 px.
- De 1024 a 1199 px: tres columnas con espacios reducidos.
- De 768 a 1023 px: sidebar y contenido, sin columna derecha.
- De 600 a 767 px: navegación lateral compacta.
- Hasta 599 px: contenido central, logo superior y navegación inferior fija.

BrandLogo alterna las versiones claras/oscuras y usa el símbolo en espacios compactos. Se mantienen nombres accesibles, encabezados jerárquicos, foco visible y enlace para saltar al contenido.

## Convenciones

- Nombres técnicos y textos de interfaz en inglés; documentación en español.
- Componentes PascalCase y páginas con sufijo Page; funciones camelCase y hooks con prefijo use.
- .jsx para componentes y .js para módulos sin JSX.
- Imports relativos con extensión; dos espacios, comillas simples en JS y dobles en JSX, punto y coma.
- Reutilizar componentes y variables CSS; no agregar lógica HTTP a los layouts.
- Estado de borradores en cada formulario; datos publicados en el proveedor compartido.

Para agregar una página, crear su componente en pages/, importarlo en AppRouter.jsx y agregar una Route dentro del layout correspondiente. Si debe aparecer en la navegación principal, actualizar navigationItems en Sidebar.jsx. Revisar entrada directa, navegación y responsive.

## Integrar la API en el futuro

La capa local separa las operaciones de datos de los formularios. Al conectar backend, habrá que reemplazar su implementación por servicios HTTP y adaptar carga, errores y actualización del estado compartido, manteniendo los componentes cuando los contratos lo permitan.

Antes de hacerlo, acordar endpoints, campos, IDs, paginación, autenticación, permisos, formatos de error y transporte de archivos con backend. Los blobs locales deberán reemplazarse por archivos enviados y URLs proporcionadas por el servidor. Las comprobaciones del cliente no sustituyen validación ni autorización del servidor. No se asume que conectar la API sea un reemplazo automático sin esos acuerdos.

## Validación y pendientes

- Vite, lint y build verificados sin backend y sin nuevas dependencias.
- 32 comprobaciones de servicios locales: datos iniciales e independientes, creación/edición, propiedad, respuestas anidadas, likes, perfil compartido, archivos descargables, limpieza de recursos y reinicio.
- 65 comprobaciones DOM de los flujos locales: publicaciones, snippets, edición y cancelación, adjuntos, límites e imágenes inválidas, respuestas anidadas, doble envío, perfil y propagación del autor, cancelación y eliminación de imágenes, recursos temporales y ausencia de persistencia del contenido.
- 144 casos responsive mediante iframes: editor con adjuntos, tarjetas publicadas, modal de edición y controles de imágenes del perfil, en ambos temas, los tres tamaños y 1440, 1024, 768, 600, 390 y 320 px, sin overflow horizontal de página. Otros 24 casos en pantallas de 390/320 × 430 px comprobaron las acciones de ambos modales mediante scroll interno.
- Recarga real comprobada: el hilo de una publicación nueva deja de existir, Home y Profile vuelven a sus fixtures, campos e imágenes del perfil se reinician y solo la apariencia sigue almacenada.
- Tras corregir claves repetidas entre la tarjeta seleccionada y el formulario del hilo, pasaron 30 comprobaciones adicionales de creación, edición, likes, respuestas, perfil, navegación por todos los hilos iniciales y limpieza de las preferencias usadas en las pruebas, sin tarjetas residuales ni errores React. Lint y build volvieron a pasar; no hubo solicitudes de API.
- Las pruebas anteriores de apariencia y validación de autenticación siguen siendo referencias de esas áreas; los antiguos avisos de formularios sin publicación fueron reemplazados por la funcionalidad local.
- Queda pendiente la revisión visual y con teclado/puntero nativos: el navegador integrado está oculto y no permite capturas ni interacción nativa fiable. Las pruebas DOM, eventos sintéticos e iframes no sustituyen esa revisión, incluido el selector nativo y los gestos táctiles.
- Autenticación/sesión: 145 pruebas automatizadas pasan, incluidas las 91 del cliente HTTP existentes, 34 del store/rutas y 20 DOM de los componentes reales mediante Vite + jsdom (dependencia solo de desarrollo). Usan fetch simulado; no cargan secretos ni crean usuarios o bases de datos. Incluyen Login, Sign Up, validaciones, duplicados, rate limiting, red, restauración, StrictMode, expiración, Logout, cancelación, cachés y respuestas tardías.
- El control de navegador integrado y la alternativa nativa no pudieron conectarse al pipe de Computer Use (`os error 2`). No se realizó verificación de navegador real ni se crearon cuentas en Atlas. Las pruebas DOM no sustituyen la revisión visual, CORS ni el recorrido real contra una API aislada.
- La publicación remota, edición remota de perfil/contraseña, almacenamiento de archivos y GIPHY siguen pendientes. Esta tarea no implementa perfiles, posts o comentarios remotos.
