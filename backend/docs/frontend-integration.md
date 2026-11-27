# Integración del frontend con la API real

Guía para Juliana. Describe el backend implementado; **no conecta ni modifica el frontend**. Se revisaron los servicios y README versionados en develop, commit `a8a35d3`, mediante lectura de Git: la rama backend no contiene esas fuentes rastreadas y el directorio frontend local sin seguimiento se preservó íntegro.

Exports existentes comprobados: default `api` y named `createApiClient` en apiClient.js; named ApiError en ApiError.js; default authApi y usersApi, con fábricas createAuthApi/createUsersApi. `api.js` reúne named api, createApiClient, apiBaseUrl y ApiError. Los ejemplos siguientes conservan esos nombres.

El README frontend conserva referencias de su etapa anterior a que posts/likes/comentarios o PUT/DELETE no estaban disponibles. Para integrar el backend actual usar esta guía y los contratos enlazados, sin asumir que esas notas históricas describen la API presente.

## Entorno local y CORS

Node.js 24.x. En dos terminales independientes desde la raíz:

Los comandos de frontend requieren su checkout con fuentes y package.json, o un checkout integrado con ambos módulos actualizados. En esta rama backend el frontend local solo contiene archivos sin seguimiento: no moverlos ni cambiar de rama para seguir el ejemplo. También pueden ejecutarse ambos servidores desde checkouts separados. La incorporación Git de la entrega queda para revisión del equipo; no se realizó automáticamente.

```sh
cd backend
npm ci
npm run dev
```

```sh
cd frontend
npm ci
npm run dev -- --port 5173 --strictPort
```

Backend: `.env` privado existente con MONGODB_URI/JWT_SECRET y las opciones documentadas en README. Conservarlo; no copiar secretos al frontend. La aplicación fija coffeezone sin cambiar la URI legacy y requiere MongoDB con transacciones. Frontend, únicamente configuración pública:

```dotenv
VITE_API_URL=http://localhost:3000/api
```

Crear un `.env` desde su ejemplo solo si no existe; reiniciar Vite tras modificarlo. La URL debe ser absoluta HTTP/HTTPS, sin credenciales, query ni fragmento. El cliente normaliza barras y rechaza paths externos o con el prefijo /api repetido. **Usar `/posts`, no `/api/posts`**, porque la base ya contiene /api.

La configuración local verificada permite exactamente `http://localhost:5173` y `http://127.0.0.1:5173`. Vite en 5174, un hostname LAN u otro esquema es otro Origin: configurar CORS_ORIGINS explícitamente en backend y reiniciar si se decide cambiarlo. No usar wildcard ni cambiar Origin manualmente desde componentes.

Preflight OPTIONS: 204, métodos GET/POST/PUT/PATCH/DELETE/OPTIONS, headers permitidos Authorization y Content-Type; max-age 600. Respuestas permitidas reflejan el origen y agregan Vary: Origin. RateLimit, RateLimit-Policy y Retry-After están expuestos al navegador. No se habilitan cookies/credentials. Un Origin no permitido recibe 403, que el navegador puede presentar como fallo de red si no puede leer su respuesta.

Aunque el transporte acepta headers personalizados, no agregar X-Request-ID u otros headers no autorizados a una llamada de navegador entre orígenes sin acordar su incorporación a CORS. Accept es agregado por el cliente; Authorization/Content-Type se gestionan centralmente.

## Convención de respuesta y métodos

**El cliente devuelve el JSON completo**, no desenvuelve data:

```js
import api from './services/apiClient.js'; // Desde un módulo ubicado en src/.
const result = await api.get('/health');
const status = result.data.status;
```

- GET/DELETE: `(path, options)`; no body.
- POST/PUT/PATCH: `(path, data, options)`; un body JSON agrega Content-Type automáticamente.
- Opciones: `{ auth, query, signal, headers }`. No construir Authorization manualmente: el cliente lo rechaza.
- Respuesta vacía 204: null. **DELETE de like devuelve 200 con JSON**; solo DELETE de post/comentario devuelve null.
- No hay reintentos automáticos ni deduplicación. No llamar de nuevo a una mutación por un simple render; coordinar el envío desde el handler y su estado de carga.
- FormData está preparado en el transporte, pero estos endpoints no reciben archivos; no enviar FormData, attachments ni URLs blob como avatar.

## Registro, login e inicialización de sesión

Ejemplo para un futuro módulo de sesión en src/. La variable en memoria es solo un ejemplo de conexión al proveedor; esta tarjeta no decide persistencia ni agrega AuthContext.

```js
import api from './services/apiClient.js';
import authApi from './services/authApi.js';
import usersApi from './services/usersApi.js';

let currentToken = null;
let currentUser = null;
api.setTokenProvider(() => currentToken);

export async function register(fields, options = {}) {
  const result = await authApi.register({
    name: fields.name,
    username: fields.username,
    email: fields.email,
    password: fields.password,
  }, options);
  return result.data.user; // Registro no emite token.
}

export async function signIn(credentials, options = {}) {
  const result = await authApi.login(credentials, options);
  currentToken = result.data.token;
  const profile = await usersApi.getMe(options);
  currentUser = profile.data.user;
  return currentUser;
}

export async function initializeSession(restoredToken = null, options = {}) {
  currentToken = restoredToken;
  currentUser = null;
  if (!currentToken) return null; // Invitado: no llamar /me sin token.
  try {
    const result = await usersApi.getMe(options);
    currentUser = result.data.user;
    return currentUser;
  } catch (error) {
    if (error.status === 401 && error.code === 'UNAUTHORIZED') {
      currentToken = null;
      return null;
    }
    throw error; // Red/cancelación no prueban que la sesión haya vencido.
  }
}

export function clearSession() {
  currentToken = null;
  currentUser = null;
}
```

El futuro estado de autenticación debe coordinar errores de login/GET /me, exponer initializing/loading y evitar mostrar una vista privada antes de confirmar el perfil. Si falla la carga posterior a login, manejar ese estado explícitamente; no tratarla como perfil cargado. Una nueva carga de página pierde el token en este ejemplo: restoredToken solo se usará cuando se acuerde una política de persistencia. No escribir JWT en logs, `.env`, URLs o datos mock. No hay refresh tokens ni endpoint de logout/revocación.

Registro: name 2–80, username 3–30 ASCII alfanuméricos/`_`, email válido básico hasta 254, password mínimo 8 puntos de código Unicode y máximo 72 bytes UTF-8. Username/email se recortan y pasan a minúsculas; password conserva sus caracteres. Duplicados: 409 DUPLICATE_KEY. Login: 401 INVALID_CREDENTIALS no implica borrar una sesión anterior automáticamente.

## Perfil, edición y contraseña

```js
import usersApi from './services/usersApi.js';
const own = await usersApi.getMe();
const publicProfile = await usersApi.getPublicProfile('alexcodes');
const edited = await usersApi.updateMe({ bio: 'Software developer', avatar: 'https://example.com/avatar.png' });
const changed = await usersApi.changePassword({ currentPassword, newPassword });
```

Leer own/publicProfile/edited en `result.data.user`; changed devuelve `data.message`. Los nombres currentPassword/newPassword deben proceder del formulario; no guardar el borrador una vez enviada/cancelada la operación. INVALID_CURRENT_PASSWORD es 401 del campo actual, no una orden de cerrar sesión. Después del cambio, la contraseña anterior falla para login y los JWT previos siguen vigentes hasta expirar.

Perfil propio incluye email, createdAt y updatedAt. Perfil público excluye email y updatedAt. Edición permite únicamente name, username, bio y avatar; enviar solo cambios y evitar PATCH vacío. No enviar email, id, roles, banner, location, avatarUrl, archivos ni passwordHash. Avatar es una URL HTTP/HTTPS hasta 2048 caracteres o `""`; bio hasta 500 o `""`. Name conserva límites de registro. Username actualizado cambia la URL pública, no el ID del JWT.

## Futuro src/services/postsApi.js

Este archivo **no se creó en frontend**. Ejemplo completo para incorporar cuando se conecten las pantallas, ubicado junto a apiClient.js:

```js
import api from './apiClient.js';
const postPath = id => '/posts/' + encodeURIComponent(id);

export default {
  create: (data, options = {}) => api.post('/posts', data, { ...options, auth: true }),
  list: (query = {}, options = {}) => api.get('/posts', { ...options, query }),
  get: (id, options = {}) => api.get(postPath(id), options),
  byUser: (username, query = {}, options = {}) => api.get(
    '/users/' + encodeURIComponent(username) + '/posts', { ...options, query },
  ),
  remove: (id, options = {}) => api.delete(postPath(id), { ...options, auth: true }),
  like: (id, options = {}) => api.put(postPath(id) + '/like', undefined, { ...options, auth: true }),
  unlike: (id, options = {}) => api.delete(postPath(id) + '/like', { ...options, auth: true }),
};
```

Los GET permiten invitados por defecto. Para recuperar **likedByMe real** cuando exista sesión, pasar `{ auth: true }`; el proveedor debe devolver el token actual. Un token inválido suministrado devuelve 401, no una vista invitada silenciosa. `auth: false` omite JWT y devuelve likedByMe=false aunque ese usuario haya dado like.

```js
import postsApi from './services/postsApi.js'; // Archivo futuro mostrado arriba.
const created = await postsApi.create({
  content: 'My first Coffee Zone post',
  codeSnippet: '  console.log("Hello");\n',
  language: 'javascript',
});
const post = created.data.post;
const feed = await postsApi.list({ page: 1, limit: 20 }, { auth: true });
const detail = await postsApi.get(post.id, { auth: true });
const ownPosts = await postsApi.byUser('alexcodes', { page: 1, limit: 20 }, { auth: true });
const liked = await postsApi.like(post.id);
const unliked = await postsApi.unlike(post.id);
// liked/unliked.data: { postId, likedByMe, likesCount }; reemplazar esos valores en el estado.
await postsApi.remove(post.id); // null: 204, incluye limpieza transaccional de comentarios.
```

Crear devuelve data.post; feed/byUser devuelven data.posts y data.pagination; detail devuelve data.post. Los IDs reales son strings ObjectId de 24 hexadecimales, no IDs de fixtures. Solo el autor puede borrar un post. PUT/DELETE de like son idempotentes, no toggles: elegir la operación según el estado deseado y usar la respuesta, sin sumar/restar contadores a ciegas.

## Futuro src/services/commentsApi.js

```js
import api from './apiClient.js';
const commentsPath = postId => '/posts/' + encodeURIComponent(postId) + '/comments';

export default {
  list: (postId, query = {}, options = {}) => api.get(commentsPath(postId), { ...options, query }),
  create: (postId, content, options = {}) => api.post(commentsPath(postId), { content }, { ...options, auth: true }),
  remove: (postId, commentId, options = {}) => api.delete(
    commentsPath(postId) + '/' + encodeURIComponent(commentId), { ...options, auth: true },
  ),
};
```

```js
import commentsApi from './services/commentsApi.js';
const created = await commentsApi.create(postId, 'Great explanation!');
const comment = created.data.comment;
const page = await commentsApi.list(postId, { page: 1, limit: 20 }, { auth: true });
// page.data.comments y page.data.pagination.
await commentsApi.remove(postId, comment.id); // null, 204; solo su autor.
```

Content es string recortado de 1–500 unidades UTF-16. No enviar post/author/IDs/fechas en el body, parentId ni attachments. No hay edición, respuestas anidadas o likes de comentarios. El dueño del post no puede borrar comentarios ajenos por esta ruta. Crear/borrar un comentario mantiene commentsCount transaccionalmente; refrescar ese campo y la lista tras éxito. Un POST repetido por el cliente crea otro comentario: bloquear doble envío y no reintentar automáticamente.

## Diferencias respecto de los mocks

| API real | Forma local / acción necesaria |
| --- | --- |
| codeSnippet string, language separado | El mock usa `{ code, language }`; convertir al enviar/recibir. Conservar indentación. |
| likedByMe | Mapear a isLiked si se conserva la vista local; no deducirlo de likesCount. |
| likesCount | Número devuelto por servidor; no hay array público de likes. |
| commentsCount | Número independiente de la página cargada. PostCard usa comments.length actualmente: deberá leer commentsCount al integrarse. No fabricar arrays con ese tamaño. |
| author.avatar | Mapear a avatarUrl en las vistas actuales; avatarAccent es local, no un campo del servidor. |
| author puede ser null | Mostrar un autor eliminado/fallback antes de acceder a name/username. |
| IDs ObjectId | Conservar los IDs retornados; no reutilizar IDs de fixtures. |
| comments planos y paginados | ThreadPage local maneja árboles anidados; adaptar/limitar esa navegación, no inventar rutas de respuestas. |
| updatedAt cambia con comentarios | No inferir editedAt: no hay edición remota de post/comentario. Deshabilitar controles que prometan guardarla en servidor. |
| avatar como URL; sin banner/location/archivos | No enviar las propiedades locales ni simular persistencia remota de imágenes/adjuntos. |

Adaptador de envío de la forma local de CreatePost, para un futuro servicio:

```js
export function postBodyFromDraft(draft) {
  if (draft.attachments?.length) throw new Error('Attachments are not supported by this API yet.');
  const code = draft.codeSnippet?.code ?? '';
  const hasCode = code.trim().length > 0;
  return {
    content: draft.content ?? '',
    codeSnippet: hasCode ? code : '',
    language: hasCode ? (draft.codeSnippet?.language ?? '') : '',
  };
}
```

Un post exige texto significativo o código con language. No enviar el lenguaje seleccionado por defecto cuando el código esté vacío; codeSnippet de solo espacios se rechaza. Máximos: content 1000, codeSnippet 5000 y language 50 unidades UTF-16. Se conserva el límite global de 16384 bytes de JSON: caracteres multibyte/escapes pueden producir 413 aun dentro de los máximos de campos.

## Paginación, carga, errores y cancelación

Feed/por usuario: createdAt/_id descendentes. Comentarios: ambos ascendentes. page default 1, limit default 20, máximo 50, offset máximo 100000; enviar únicamente page/limit. La respuesta es `{ posts o comments, pagination: { page, limit, hasMore } }` dentro de data. No hay total ni totalPages. Usar hasMore para el botón siguiente, no `items.length === limit`.

Mantener estados distintos: carga inicial, carga de otra página, éxito vacío y error. Mostrar vacío solo después de un 200 con lista vacía; un fallo no es un feed vacío. Al anexar páginas, deduplicar visualmente por id porque los offsets pueden desplazarse con altas/bajas concurrentes; no prometer una instantánea. Tras crear/borrar, refrescar la página pertinente o actualizar el DTO confirmado. Deshabilitar botones mientras una mutación esté pendiente.

```js
import { ApiError } from './services/ApiError.js';
import postsApi from './services/postsApi.js';
const controller = new AbortController();
try {
  const result = await postsApi.list({ page: 1, limit: 20 }, { auth: true, signal: controller.signal });
  const { posts, pagination } = result.data;
  // Actualizar estado solo si esta sigue siendo la carga vigente de la pantalla.
} catch (error) {
  if (error.name === 'AbortError') {
    // No mostrar un error de conexión por una navegación/cancelación normal.
  } else if (error instanceof ApiError) {
    // error.status, error.code, error.message, error.details y error.retryAfter.
    // Mostrar el mensaje seguro; asociar details por field cuando exista.
  } else {
    throw error;
  }
}
// Desde el cleanup/acción de cancelación del consumidor: controller.abort().
```

AbortSignal se pasa también a authApi/usersApi mediante options. Cancelar fetch deja de esperar; **no deshace una mutación que el servidor ya haya confirmado**. Tras cancelar/perder una respuesta POST, refrescar antes de reenviar para no duplicar contenido.

| Caso | Manejo del consumidor |
| --- | --- |
| 400 VALIDATION_ERROR | Asociar details.field/message; algunos errores no incluyen details. |
| 401 INVALID_CREDENTIALS / INVALID_CURRENT_PASSWORD | Error del formulario correspondiente, no logout automático. |
| 401 UNAUTHORIZED en operación protegida | Gestionar sesión no válida y ofrecer login; distinguir una carga abortada o sin token local. |
| AUTH_TOKEN_MISSING / AUTH_TOKEN_UNAVAILABLE con status null | Problema local del proveedor; no hubo respuesta HTTP. |
| 403 POST_FORBIDDEN / COMMENT_FORBIDDEN | Permiso denegado; no repetir como otro autor. |
| 404 POST_NOT_FOUND / COMMENT_NOT_FOUND / USER_NOT_FOUND | Actualizar vista/recurso inexistente. |
| 409 DUPLICATE_KEY / PASSWORD_UPDATE_CONFLICT | Mostrar conflicto y permitir corrección/reintento informado. |
| 409 COMMENT_COUNT_CONFLICT | Requiere reconciliación administrativa del contador; no corregirlo desde frontend. |
| 413 / 415 | Tamaño o formato no admitido; no reintentar el mismo body automáticamente. |
| 429 | Respetar retryAfter en segundos si no es null; las cuotas actuales son 5 registros y 10 logins por IP en 15 minutos. |
| 500/503 | Mensaje genérico seguro; no mostrar stacks ni registrar bodies/tokens. |
| NETWORK_ERROR con status null | Backend, red, CORS o redirect bloqueado pueden ser indistinguibles; revisar Network y disponibilidad, no inventar HTTP 500. |
| INVALID_RESPONSE / INVALID_JSON_RESPONSE / RESPONSE_READ_ERROR | Respuesta no esperada; no tratarla como un éxito vacío. |

## Alcance de la entrega

Backend: [16 endpoints y health](posts-api-test-matrix.md), contratos [usuarios](users-api.md), [posts/likes](posts-api.md) y [comentarios](comments-api.md), flujo HTTP real contra replica set aislado. El cliente versionado permite estas llamadas, pero los servicios futuros mostrados y las pantallas aún requieren integración, estados de sesión y verificación en navegador. No se afirma que toda la aplicación esté conectada ni que se haya probado failover multinodo.
