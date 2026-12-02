# Coffee Zone — Frontend

Frontend de React + Vite para el MVP, con registro, Login, sesión JWT, perfil, edición de perfil y cambio de contraseña conectados a la API. Feed, publicaciones de usuario, creación/borrado de posts, likes y comentarios también consumen la API real y conservan el diseño existente.

**El contenido se guarda en el backend.** Al recargar se consulta la API. Logout descarta el caché personalizado; las publicaciones públicas siguen siendo legibles como invitado. Tema y tamaño de texto persisten en localStorage y el JWT en sessionStorage. No hay subida de archivos.

## Tecnologías y requisitos

- Node.js **24.x** y npm.
- React y React DOM 19, JavaScript/JSX y módulos ES.
- Vite 8 con su plugin de React.
- React Router DOM 7 en modo declarativo.
- ESLint 10 con reglas de JavaScript, React Hooks y React Refresh.
- CSS propio y React Icons, sin librerías adicionales de UI, estado o cliente HTTP.

package.json declara las dependencias y package-lock.json fija las versiones resueltas.

## Instalación y ejecución

El trabajo continúa en **develop**, preservando los cambios de integración pendientes. Usar Node 24.x. Desde la raíz del repositorio, en dos terminales:

Backend:

~~~sh
cd backend
npm ci
npm run dev
~~~

Conservar backend/.env privado y la URI legacy. La aplicación selecciona coffeezone y requiere MongoDB con transacciones; no usar la base test para fixtures. Backend escucha en PORT, por defecto 3000. GET /api/health debe responder 200 con data.status=ok. Las pruebas de esta entrega usan bases locales temporales únicas, nunca la base de aplicación.

Frontend:

~~~sh
cd frontend
npm ci
npm run dev
~~~

Abrir http://localhost:5173 o http://127.0.0.1:5173. Los flujos reales necesitan Express y MongoDB disponibles; no existe fallback a mocks cuando falla la API. Vite y preview utilizan 5173 con strictPort: si está ocupado, fallan en vez de saltar a un origen no autorizado por CORS. Detener el servidor dev antes de ejecutar preview.

~~~sh
npm run lint
npm run build
npm run preview
~~~

Pruebas desde frontend:

~~~sh
npm test
npm run test:integration
~~~

El primer comando ejecuta unidad/DOM con fetch simulado. La integración opcional requiere npm ci en ambos módulos y permiso para iniciar procesos locales; levanta Vite, Express y un replica set de un nodo con dos cuentas desechables, sin cargar .env ni usar Atlas. Descarga el binario oficial de MongoDB solo si no está en caché. Se cierra todo y se elimina el MongoDB temporal al finalizar. No es una prueba de navegador.

lint revisa JS/JSX sin permitir advertencias. build genera dist/; preview sirve esa compilación para revisión local. node_modules/ y dist/ están ignorados.

Al publicar esta SPA, el hosting deberá devolver index.html para las rutas del frontend, permitiendo abrirlas directamente o recargarlas con BrowserRouter.

## Variables de entorno

La configuración pública de la API está disponible en .env.example:

~~~dotenv
VITE_API_URL=http://localhost:3000/api
~~~

Para un entorno nuevo, copiar .env.example a .env (PowerShell: Copy-Item .env.example .env); conservar el archivo local si ya existe. `src/services/apiConfig.js` lee `import.meta.env.VITE_API_URL`, valida una URL absoluta HTTP/HTTPS sin credenciales, query ni fragmento, y normaliza sus barras. Si la variable no está definida, utiliza `http://localhost:3000/api`; un valor explícito vacío o inválido genera `INVALID_API_URL`. Configurar la URL del backend correspondiente antes de compilar para otro entorno. Reiniciar Vite al cambiar .env. `src/services/api.js` conserva el export `apiBaseUrl` por compatibilidad.

Las variables VITE_* son públicas: no incluir secretos, tokens privados ni credenciales de MongoDB. .env y sus variantes están ignorados; .env.example sí se versiona.

CORS de desarrollo del backend permite exactamente http://localhost:5173 y http://127.0.0.1:5173 por defecto; permite GET/POST/PUT/PATCH/DELETE/OPTIONS, Authorization y Content-Type, y expone RateLimit, RateLimit-Policy y Retry-After. No habilita cookies ni comodines. Cambiar hostname, esquema o puerto cambia el Origin; no ampliar permisos de producción para probar el frontend. VITE_API_URL indica el destino de la API y CORS autoriza el origen del frontend: son configuraciones distintas. Los fallos CORS pueden aparecer como NETWORK_ERROR en el navegador.

## Cliente HTTP y servicios de API

Registro, Login, sesión, perfiles y cambio de contraseña utilizan esta infraestructura HTTP. Publicaciones, likes y comentarios también usan ese cliente. No se necesita Axios: se utilizan `fetch`, `Headers`, `URL`, `AbortController` y `AbortSignal.any` nativos.

| Archivo en `src/services/` | Responsabilidad |
| --- | --- |
| `apiConfig.js` | URL base desde Vite, normalización y construcción de URLs/query. |
| `apiClient.js` | Singleton `api` exportado por defecto y fábrica `createApiClient`; métodos GET, POST, PUT, PATCH y DELETE; JSON, JWT, cancelación y errores centralizados. |
| `ApiError.js` | Error común con `status`, `code`, `message`, `details` opcionales y `retryAfter`. |
| `authApi.js` | `register(data, options)` y `login(data, options)`, públicos, mediante POST. |
| `usersApi.js` | `getMe(options)`, `updateMe(data, options)` y `changePassword(data, options)` privados; `getPublicProfile(username, options)` público. |
| `api.js` | Exports compatibles de configuración y acceso a `api`, `createApiClient` y `ApiError`. |
| `postsApi.js` / `commentsApi.js` | Wrappers de los diez endpoints de publicaciones e interacciones, con query, JWT y signal. |
| `publicationMapping.js` | Adapta las respuestas reales al contrato visual y valida envelopes. |
| `publicationsStore.js` | Entidades normalizadas, listas paginadas y sincronización de mutaciones. |
| `localData.js` / `previewPosts.js` | Implementación anterior preservada, sin uso en los flujos activos. |

### Solicitudes y respuestas

```js
import api from './services/apiClient.js'; // Ajustar la ruta relativa al módulo consumidor.

const health = await api.get('/health');
const login = await api.post('/auth/login', { email, password });
// Se conserva el JSON completo: login.data.token y login.data.user.
```

Todos los métodos devuelven **el contenido JSON completo**, sin extraer automáticamente `data` ni eliminar propiedades adicionales. Las respuestas vacías (incluidos 204 y 205) devuelven `null`. GET y DELETE reciben `(path, options)` y no llevan body; POST, PUT y PATCH reciben `(path, data, options)`. `data` se serializa como JSON y añade `Content-Type: application/json`; si se omite, no envía ese header. `Accept` siempre es `application/json`. `FormData` conserva el body y deja que fetch establezca su Content-Type con el boundary; no se implementa un endpoint de subida.

Los paths son relativos a la base: usar `/users/me`, no `/api/users/me` ni una URL absoluta. Los prefijos repetidos, URLs externas y segmentos `..` se rechazan con `INVALID_REQUEST`. Para parámetros de ruta variables usar `encodeURIComponent`; `usersApi.getPublicProfile` ya lo hace. Las opciones admitidas son `{ query, headers, auth, signal }`. Query acepta un objeto de valores string/número/booleano, arrays como claves repetidas o `URLSearchParams`; omite null/undefined y conserva false/0. Se añaden headers propios sin modificar los originales. No escribir query o fragmentos dentro del path: usar `query`.

Las opciones de headers deben respetar CORS. El backend actual permite GET/POST/PUT/PATCH/DELETE/OPTIONS y los headers Authorization/Content-Type; no agregar X-Request-ID sin configurar CORS explícitamente. Las pantallas de posts, likes y comentarios ya consumen los endpoints reales. Contratos actuales: [guía del backend](../backend/docs/frontend-integration.md).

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

Login utiliza `authApi.login`, toma `result.data.token` y carga la cuenta mediante `usersApi.getMe` antes de autenticar y navegar a Home. Sign Up conserva `authApi.register`, validaciones, duplicados y la navegación a Login: el registro no emite token. Perfil y contraseña consumen el [contrato real de usuarios](../backend/docs/users-api.md).

### Autenticación y sesión

`AuthProvider` monta un único `sessionStore` y expone `useAuth()` con `user`, `status`, `isAuthenticated`, `isInitializing`, `login(credentials, { signal })`, `logout()`, `refreshUser({ signal })`, `updateUser(changes, { signal })`, `getCurrentUser()` y `retrySession()`. AuthContext es la fuente única del usuario. Sidebar, Profile y los avatares de composición leen esa identidad. El adaptador local traduce `avatar` a `avatarUrl`, sin mantener otro perfil editable.

Estados: `initializing`, `anonymous`, `authenticating`, `authenticated` y `unavailable`. Durante inicialización no se muestran vistas privadas ni se redirige anticipadamente. El store comparte la promesa inicial, incluido el ciclo de montaje de React StrictMode, para no duplicar `/users/me`.

El JWT se guarda bajo `coffee-zone-session-token` en **sessionStorage**, después de comprobar `/users/me`. Una recarga restaura ese token y vuelve a validarlo en el servidor; nunca se considera autenticado al usuario por encontrar un string guardado. Solo se conserva el token: no contraseñas, borradores ni una copia persistida del perfil. Si el navegador bloquea almacenamiento, Login funciona en memoria durante la visita, sin restauración después de recargar.

**Límite de seguridad:** sessionStorage es accesible a JavaScript del mismo origen y un XSS podría robar el JWT. La duración sigue `exp` del servidor y se cierra la sesión local al vencer. No es una cookie HttpOnly, no hay refresh tokens ni revocación remota. Logout borra el token local, pero una copia robada podría seguir vigente hasta expirar. Las pestañas usan almacenamiento separado; la duplicación/restauración de pestañas depende del navegador.

Un 401 `UNAUTHORIZED` al restaurar elimina la sesión. Un fallo temporal de red, 5xx o respuesta inesperada conserva el token y pasa a `unavailable`: se ofrece **Try again** o **Clear session**, sin afirmar que las credenciales hayan vencido. El reintento es explícito, no un bucle automático. Los errores de Login muestran validaciones, credenciales inválidas, 429 con Retry-After o fallo de conexión mediante ApiError; no se navega antes de completar `/me`.

Logout cancela Login/restauración/refresco y solicitudes privadas, borra usuario y token, y aumenta `sessionRevision`. Esa revisión remonta DataProvider y sus pantallas: se descartan borradores y el caché personalizado de publicaciones. El contenido público puede volver a leerse de la API sin JWT. Un resultado de la sesión anterior no puede restaurar la cuenta, actualizar el UI ni cerrar una sesión posterior. La apariencia se conserva. El cleanup final del proveedor cancela sus tareas; el probe de StrictMode no dispara otra inicialización.

Sign Up conserva diseño, loading, bloqueo de doble envío y redirección a Login sin autenticar. Solo se corrigieron errores concretos: éxitos con envelope inválido no se consideran registros confirmados; cancelaciones y excepciones inesperadas no muestran errores técnicos. Las reglas siguen el backend: nombre 2–80, username 3–30 ASCII/`_`, email hasta 254, contraseña de al menos 8 puntos de código Unicode y máximo 72 bytes UTF-8. Login permite claves antiguas cortas y conserva sus espacios, rechazando vacíos y más de 72 bytes.

Home, hilos y `/profile/:username` permanecen públicos. `/profile` y Settings requieren sesión; Login y Sign Up redirigen a Home cuando ya existe una sesión validada. Las comprobaciones de rutas del frontend complementan la autorización del backend.

### Perfil y edición conectados

`/profile` usa la cuenta ya validada con GET `/users/me`, sin repetir la consulta. `/profile/:username` usa `usersApi.getPublicProfile(username)` sin JWT. Si el username coincide con el usuario autenticado, se reutiliza su estado privado. Se espera la inicialización de sesión para evitar consultar el mismo perfil por ambas rutas. Solo se muestra Edit Profile si el ID del perfil coincide con el usuario autenticado.

Se presentan name, username, bio y avatar reales; email no se muestra en perfiles públicos. Campos opcionales vacíos se omiten o usan iniciales, y un avatar que no carga también muestra iniciales. Joined utiliza createdAt cuando existe y es una fecha válida; documentos antiguos sin fecha no generan una fecha ficticia. Se distinguen carga, 404 y fallo de red; el reintento es explícito. Navegar a otro username aborta/ignora la respuesta anterior.

El modal conserva el diálogo nativo y los estilos. Edita únicamente name (2–80 unidades UTF-16), username (3–30 ASCII alfanuméricos/`_`), bio (hasta 500) y avatar (URL HTTP/HTTPS hasta 2048, sin credenciales ni espacios, o vacío). Location y banner no son campos soportados. Los controles de subida de foto/banner quedan deshabilitados y explican la limitación; no hay inputs de archivos ni FormData. El campo Avatar URL permite cambiar o borrar el avatar.

Guardar envía solo los campos modificados y recortados con `usersApi.updateMe`, dentro de `sessionStore.updateUser`. Un formulario sin cambios no envía PATCH vacío. Se bloquea doble envío y los errores de username duplicado, validación, red o servidor mantienen el modal y el borrador. La respuesta `result.data.user` actualiza AuthContext directamente, sin GET adicional. Un refresh anterior no puede sobrescribir una actualización confirmada. Cancelar, navegar o cerrar sesión aborta/ignora resultados tardíos.

Si se edita el perfil propio desde su URL pública y cambia username, se reemplaza la URL por `/profile/<username nuevo>`, sin consultar el username obsoleto. Los datos actualizados se reflejan en Sidebar, Profile, compositores y autores propios de las publicaciones normalizadas, sin otra copia editable del perfil.

Posts consume GET `/users/:username/posts` con el mismo mapeo y paginación del feed. Replies queda deshabilitada porque no existe un endpoint de respuestas por usuario. No se muestran mocks ni estadísticas inventadas.

### Cambio de contraseña conectado

Settings → Password usa `usersApi.changePassword` y envía exactamente `{ currentPassword, newPassword }`. La confirmación es local. Se conservan espacios/case de ambas claves; la actual admite claves antiguas cortas y máximo 72 bytes UTF-8. La nueva exige al menos 8 puntos de código Unicode, máximo 72 bytes UTF-8, no estar en blanco y ser distinta de la actual. No se inventa una exigencia de dígitos.

El formulario bloquea doble envío, muestra validaciones y asocia `INVALID_CURRENT_PASSWORD` al campo actual. El 401 de ese código no cierra sesión; un 401 `UNAUTHORIZED` sí sigue el manejo central de sesión. Tras éxito se limpian los tres campos y se informa que la sesión permanece activa. Cancelar, salir de Password o Logout descarta el borrador y cancela/ignora respuestas pendientes. No se registran ni almacenan contraseñas. Los JWT anteriores no se revocan: siguen vigentes hasta expirar, según el backend.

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

Se utiliza `node:test` de Node 24. `test/apiClient.test.js` cubre transporte, errores y AbortSignal; `test/apiConfig.test.js`, configuración de Vite sin leer `.env`; `test/apiServices.test.js`, contratos de cuentas. `test/sessionStore.test.js` cubre sesión/perfil y `test/authUi.test.js` monta los componentes reales mediante Vite y jsdom. `test/publicationsApi.test.js` verifica wrappers, mapeos y validaciones; `test/publicationsStore.test.js`, paginación, mutaciones y carreras. Se reutilizan las dependencias existentes. Estas suites usan fetch simulado, no crean usuarios ni usan MongoDB/red. La comprobación HTTP aislada adicional se documenta al final. Pueden requerir permiso para iniciar Vite; no sustituyen CORS en navegador real.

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
├── services/            # HTTP, sesión, publicaciones normalizadas y wrappers de API
├── utils/               # previewPosts.js y authValidation.js
├── styles/              # variables.css, global.css y layout.css
├── App.jsx
└── main.jsx
~~~

App.jsx monta AuthProvider y BrowserRouter; DataProvider conserva el caché normalizado de publicaciones al navegar y se remonta cuando cambia sessionRevision. AuthGuard administra acceso privado y acceso de invitados. Los layouts usan Outlet y no contienen solicitudes HTTP.

| Ruta | Página | Acceso |
| --- | --- | --- |
| / | HomePage | Público, AppLayout |
| /profile | ProfilePage | Privado, AppLayout |
| /profile/:username | ProfilePage | Público, AppLayout |
| /settings | SettingsPage | Privado, AppLayout |
| /posts/:postId | ThreadPage | Público, AppLayout |
| /posts/:postId/comments/:commentId | ThreadPage | Público, AppLayout |
| /login | LoginPage | Invitados, AuthLayout |
| /register | RegisterPage | Invitados, AuthLayout |
| Otras | NotFoundPage | Público, AppLayout |

## Publicaciones e interacciones

### Servicios y mapeo

postsApi y commentsApi usan apiClient y sus ApiError, proveedor JWT y AbortSignal. Los writes fuerzan auth=true; las lecturas públicas usan JWT cuando AuthContext tiene un usuario validado. Se espera la inicialización de sesión antes de leer listas. No hay un segundo cliente, fetch en componentes ni dependencias nuevas.

| Backend | Contrato visual |
| --- | --- |
| id y postId | IDs reales, sin fixtures. |
| author público | id, name, username, bio y avatarUrl; no se copian email ni campos privados. |
| author=null | Deleted user, iniciales de fallback y ninguna acción de propiedad. |
| author.avatar | author.avatarUrl, con fallback si la imagen falla. |
| codeSnippet string + language | codeSnippet: { code, language } al recibir. Al enviar se vuelve al contrato plano. |
| likedByMe | isLiked, junto a likesCount, siempre confirmado por servidor. |
| commentsCount | Número real; no se fabrican arrays de comentarios. |
| createdAt/updatedAt | Se conservan las fechas; updatedAt no implica edición del post. |
| comment | Plano, con postId, autor, content y fechas; sin likes ni replies. |

El mapper valida tipos y envelopes. Una respuesta inesperada es un error recuperable, no una lista vacía. HTML/código se muestran como texto de React: no se utiliza dangerouslySetInnerHTML ni se ejecutan snippets. Se conservan espacios, tabs, indentación y saltos de línea.

### Feed, perfil y caché compartido

DataProvider crea publicationsStore, observado con useSyncExternalStore. Hay una entidad por post/comentario y listas separadas de IDs: feed, user:<username> y comments:<postId>. Home, Profile y Thread leen las mismas entidades; likes, borrados y contadores se sincronizan sin copias independientes. useData superpone los campos públicos actuales del autor propio desde AuthContext.

usePublicationList y PublicationList comparten carga, vacío, errores y Load More. Se envían page/limit (20 por página) y se respeta hasMore, sin inventar total/totalPages. Se conserva el orden del backend y se deduplican IDs entre páginas. Los comentarios conservan orden cronológico ascendente, incluyendo nuevas respuestas confirmadas. No hay infinite scroll ni consultas de comentarios por cada tarjeta del feed.

Las solicitudes de página en curso se comparten, incluido StrictMode. Al salir de una lista/detalle se cancela su lectura si no tiene consumidores. Logout/cambio de cuenta descarta el store anterior y sus operaciones. Las respuestas tardías no resucitan posts borrados ni pisan likes/contadores confirmados. Se utilizan versiones independientes para likes y commentsCount.

La paginación también limita el cliente al offset máximo 100000 y limit 1–50; no envía páginas fuera del contrato y muestra cuándo se alcanza el límite de la vista. Un 404 POST_NOT_FOUND confirmado al leer detalle o comentarios retira la entidad y sus referencias del caché para no dejar tarjetas obsoletas.

El caché se conserva durante la navegación y las mutaciones propias lo sincronizan. No hay polling ni actualización en tiempo real de cambios ajenos; una recarga vuelve a consultar. Las páginas por offset pueden desplazarse por writes concurrentes: se deduplica y, tras un borrado, se invalida/refresca la primera página visible afectada. No se promete una instantánea estable entre páginas.

### Crear y borrar posts

CreatePost admite texto, código solo o ambos. Valida content hasta 1000 unidades UTF-16, codeSnippet hasta 5000 y language hasta 50. Exige contenido significativo y lenguaje cuando hay código. Sin código envía language vacío; un snippet de espacios se rechaza. El body incluye exclusivamente content, codeSnippet string y language, sin author, IDs, contadores, timestamps ni attachments.

El límite JSON de 16 KiB del backend sigue vigente; un 413 conserva el borrador aunque los límites de caracteres sean válidos. Un ref y el store bloquean dobles envíos. Solo una respuesta confirmada limpia el formulario e inserta el post retornado una vez en feed y listas propias ya cargadas. Los errores de código abren su editor para poder corregirlos.

Solo el autor ve Delete post. Se pide confirmación y, tras 204 sin body, se eliminan post, comentarios y referencias del caché. Se presentan errores de autorización, inexistencia, red y servidor. La autorización y limpieza transaccional son responsabilidad del backend.

### Likes

Desde isLiked se elige PUT /posts/:id/like o DELETE de la misma ruta. No hay endpoint toggle, body ni identificador de usuario enviado. Ambos devuelven 200 con estado. Se esperan likedByMe y likesCount y se actualizan juntos, sin sumar/restar a ciegas ni optimismo.

El bloqueo compartido por post impide solicitudes solapadas desde distintas tarjetas/clicks. Los fallos conservan ambos valores. Las lecturas autenticadas recuperan likedByMe; invitados pueden leer, pero deben iniciar sesión para interactuar.

Likes y borrados anuncian su progreso mediante role=status y aria-busy sin reemplazar la página. Borrar un post bloquea likes y cambios de comentarios; el borrado espera a las mutaciones existentes. Solo la fila del comentario que se está borrando muestra Deleting; el formulario no se etiqueta Publishing durante otra operación.

### Comentarios y contadores

Thread carga GET /posts/:id y GET /posts/:id/comments al abrirse. Crear envía solo { content }, recortado, significativo y hasta 500 unidades UTF-16. Se conserva el borrador ante fallos, se limpia tras éxito y se muestra el comentario del servidor. No se implementan respuestas anidadas, likes/edición de comentarios ni adjuntos.

Solo el autor del comentario ve Delete comment; ser dueño del post no concede ese permiso. Se pide confirmación y se elimina tras 204. Una exclusión por post evita solapar altas/bajas de comentarios. Tras una baja se refresca la página afectada para compensar cambios de offsets.

Después de crear/borrar se consulta el detalle para obtener commentsCount real y sincronizar todas las vistas. Si la mutación fue confirmada pero esa lectura falla, el resultado se conserva como éxito; se informa el problema y se ofrece Refresh count. Ese botón solo hace GET: no repite POST ni inventa un contador. No hay reintentos automáticos de mutaciones; si se pierde una respuesta, volver a consultar antes de reenviar para evitar duplicados.

### Funciones anteriores y límites de API

Los botones de adjuntos conservan iconos/estilos, pero están deshabilitados y explican que no hay soporte. No hay inputs de archivos ni edición de posts/comentarios activa. Replies en Profile queda deshabilitada. La URL histórica /posts/:postId/comments/:commentId redirige al post y a su conversación plana.

localData.js, previewPosts.js, EditPostModal y los componentes anteriores de adjuntos se conservan como código histórico, sin imports en los flujos activos de Home, Profile, Thread y formularios de publicación. No hay mocks activos, fallback falso cuando falla el backend ni persistencia paralela del contenido en localStorage.

### Perfil

ProfilePage y EditProfileModal consumen la cuenta real como se documenta en Perfil y edición conectados. Sidebar y los componentes que muestran al usuario actual se sincronizan mediante AuthContext. Posts es remoto y paginado; Replies está deshabilitada.

El diálogo nativo conserva foco, bloqueo de scroll y distribución. El avatar se superpone a la decoración del banner. Los controles de subida se muestran deshabilitados; Avatar URL permite cambiar o limpiar el avatar. No hay edición de Location ni banner porque el backend no los admite.

No se suben imágenes binarias en este flujo. Los controles de adjuntos de posts/comentarios también están deshabilitados. No hay campos de contraseña en el modal de perfil; se editan únicamente en Settings.

### Apariencia y autenticación

Settings contiene las pestañas Appearance y Password, con relaciones accesibles y navegación de pestañas mediante flechas, Home y End.

Elegir Light/Dark o Small/Medium/Large aplica y guarda la preferencia inmediatamente. Se usan data-theme y data-font-size, y las claves coffee-zone-theme y coffee-zone-font-size. index.html las restaura antes de React y CSS; valores inválidos o almacenamiento inaccesible mantienen Dark y Medium. Los fallos de cada preferencia son independientes y no impiden aplicar el cambio durante la visita.

Login, registro y Password están conectados a la API. Remember me y Forgot password? siguen deshabilitados. Los datos sensibles del borrador de Password se descartan al salir de su pestaña o cerrar sesión. Logout está disponible en Sidebar tanto en escritorio como en navegación compacta/móvil. Las preferencias de apariencia son independientes del perfil y de la sesión.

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

## Funciones pendientes

No se implementan edición de posts/comentarios, replies anidadas, likes de comentarios, archivos/GIFs, listas de replies por usuario, banner/location, seguimiento ni estadísticas sociales. Requieren endpoints nuevos; no se simula persistencia ni se modifica el backend en esta entrega.

## Validación y limitaciones

- Suite actual de unidad/DOM: **244 pruebas aprobadas**, frente a 232 al iniciar la auditoría (12 nuevas). Se reutilizan node:test, Vite y jsdom, sin nuevas dependencias. Cubren contratos, mapeos, paginación acotada/deduplicada, formularios, propiedad, confirmaciones, 204, likes, comentarios, contadores, errores, StrictMode, cancelaciones, respuestas tardías y accesibilidad de estados/teclado.
- Las pruebas de unidad/DOM usan fetch simulado, sin red ni secretos. El fixture separa tráfico de publicaciones del tráfico de cuenta para conservar las aserciones de sesión/perfil. dialog.showModal/close se simulan solo en jsdom y no verifican apariencia, top layer ni foco atrapado.
- Verificación HTTP adicional con los servicios reales de frontend, sessionStore/publicationsStore y el backend existente contra MongoMemoryReplSet local **de un nodo**, base única cz_frontend_publications_<uuid>. Se ignoraron .env y las URI de aplicación/testing; no se usaron Atlas, coffeezone ni test. Pasaron registro/Login de dos cuentas desechables, feed/perfil paginados, texto/código con indentación intacta, likes y JWT opcional, comentarios, propiedad, contadores, 204 y limpieza transaccional al borrar un post. OPTIONS permitió PUT/DELETE. HTTP, Mongoose y MongoDB temporal se cerraron en finally. No es una prueba de failover multinodo.
- Se conservan las verificaciones previas de perfil/contraseña: persistencia, cambio de username, duplicados, contraseña anterior rechazada, nueva aceptada y JWT previo vigente. No se modificaron credenciales reales.
- No se completó un recorrido visual: la herramienta informó The browser access host is unavailable. Quedan pendientes revisión nativa de foco/confirmaciones, responsive y CORS desde navegador real; DOM/HTTP no sustituyen esa revisión.
- Auditoría final reproducible: npm run test:integration aprobó **12 pruebas HTTP separadas** (11 etapas y su contenedor), con Vite y API health en 200, dos usuarios, restauración de sesión, perfil/contraseña, publicaciones, interacciones, propiedad, cascada y CORS. Las suites de backend, sin modificar sus archivos, conservaron **636 + 8 pruebas aprobadas**. La revisión de archivos de texto versionados/pendientes no detectó valores de las credenciales locales, claves privadas, .env ni artefactos generados; el lockfile de dependencias no cambió.
- Estado de entrega: funcionalidad MVP implementada y verificada mediante pruebas automatizadas/HTTP real aislado. La aceptación visual y la verificación end-to-end en navegador real siguen pendientes. Matriz completa: [auditoría final](docs/mvp-audit.md).
- Cambios externos aparecen al volver a consultar/recargar, y la paginación por offset puede desplazarse. No hay websocket, polling ni reintento automático de writes.
- Se implementaron las cuatro tareas: feed, CreatePost, likes y comentarios, además de publicaciones por usuario y borrado. Se preservaron autenticación, perfil, contraseña y apariencia. No se modificó backend ni se hizo stage, commit, push o merge.

### Archivos de esta integración

Nuevos: services/postsApi.js, commentsApi.js, publicationMapping.js y publicationsStore.js; hooks/usePublicationList.js; components/posts/PublicationList.jsx y UnsupportedAttachments.jsx; utils/publicationValidation.js; test/publicationsApi.test.js y publicationsStore.test.js; test-support/publicationFixtures.js.

Modificados: DataProvider, useData, HomePage, ProfilePage, ThreadPage, CreatePost, PostCard, CommentForm, AppRouter, layout.css, eslint.config.js, README y authUi.test.js. Los cambios pendientes anteriores de perfil y contraseña permanecen junto a esta integración.
