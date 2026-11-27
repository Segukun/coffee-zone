# API de publicaciones

Implementación MVP de modelo, creación, feed, consulta, eliminación, publicaciones por usuario y likes. Los comentarios se documentan en [Comments API](comments-api.md). Los mensajes públicos están en inglés. Se mantienen los envelopes existentes `{ "data": ... }` y `{ "error": ... }`, incluyendo codeSnippet como string y language separado.

## Base de datos y compatibilidad

`src/config/database.js` conserva la URI legacy de `MONGODB_URI` y pasa explícitamente `{ dbName: 'coffeezone' }` a Mongoose. No se cambia el host, autenticación, TLS ni el archivo `.env`. La URI actual, sin esta opción, seleccionaba `test`; ese comportamiento no corresponde a la base de la aplicación.

Inspección de solo lectura de Atlas del 27/11/2026: `coffeezone` contiene `users`, `posts` y `comments`, cada una con cero documentos, sin validador de colección y con el índice estándar `_id_`. No hay documentos que convertir en esas colecciones. No se inspeccionaron ni trasladaron cuentas/documentos de la base `test`; no se considera una base descartable. Los usuarios que existan únicamente allí no quedan automáticamente disponibles en `coffeezone`.

Los modelos reutilizan explícitamente `users`, `posts` y `comments`. No se ejecutan migraciones, borrados de bases/colecciones ni `syncIndexes`. El arranque verifica soporte transaccional y espera `User.init()`, `Post.init()` y `Comment.init()`: puede agregar sus índices declarados, pero no elimina índices existentes. Si existe un conflicto de nombres/opciones de índices, se debe revisar antes de modificar datos o índices; no se resuelve borrándolos automáticamente. Los índices nuevos se verificaron en MongoDB temporal, sin aplicarlos a Atlas durante las pruebas.

## Modelo Post e índices

Colección: `posts`; timestamps de Mongoose activados; campos no declarados rechazados por el modelo.

| Campo almacenado | Tipo y reglas |
| --- | --- |
| `_id` | ObjectId generado por MongoDB/Mongoose. |
| `author` | ObjectId obligatorio, referencia a `User`, inmutable después de crear. Proviene exclusivamente del JWT validado. |
| `content` | String, default `""`, trim exterior, máximo 1000 unidades de string JavaScript. |
| `codeSnippet` | String, default `""`, máximo 5000 unidades de string JavaScript. No se recorta ni transforma: conserva indentación, tabs y saltos de línea. |
| `language` | String, default `""`, trim y minúsculas, máximo 50 unidades de string JavaScript. No impone un catálogo cerrado de lenguajes. |
| `likes` | Array de ObjectIds de User, default `[]`, administrado por el servidor. |
| `commentsCount` | Entero seguro no negativo, default `0`, administrado por el servidor. |
| `createdAt`, `updatedAt` | Fechas generadas por Mongoose. |

Debe existir texto significativo o código significativo. Si hay código, se exige lenguaje no vacío; si no hay código, el lenguaje debe estar vacío u omitido. Un snippet compuesto únicamente por espacios/saltos de línea se rechaza. El texto se recorta: si queda vacío, solo se admite cuando existe código válido. HTML y código son datos; el servidor nunca los ejecuta.

Los límites de campos se miden con `.length` de JavaScript (UTF-16), igual que otros campos del proyecto. Además sigue vigente el límite global de JSON de **16384 bytes (16 KiB)**, configurable mediante `JSON_BODY_LIMIT_BYTES`. Unicode multibyte o escapes JSON pueden superar ese tamaño aunque los campos cumplan sus límites: en ese caso se responde 413. No se aumentó el límite global para esta tarjeta.

Índices declarados, no únicos:

```js
{ createdAt: -1, _id: -1 }
{ author: 1, createdAt: -1, _id: -1 }
```

El índice `_id_` sigue existiendo. No se agrega un índice simple de author o createdAt, porque sería redundante para las consultas implementadas.

## Endpoints y autenticación

URL base local por defecto: `http://localhost:3000/api`.

| Método | Ruta | Autenticación | Éxito |
| --- | --- | --- | --- |
| POST | `/posts` | JWT obligatorio | 201 `{ data: { post } }` |
| GET | `/posts` | Pública, JWT opcional | 200 `{ data: { posts, pagination } }` |
| GET | `/posts/:id` | Pública, JWT opcional | 200 `{ data: { post } }` |
| DELETE | `/posts/:id` | JWT obligatorio; solo autor | 204 sin body |
| GET | `/users/:username/posts` | Pública, JWT opcional | 200 `{ data: { posts, pagination } }` |
| PUT | `/posts/:id/like` | JWT obligatorio | 200 `{ data: { postId, likedByMe, likesCount } }` |
| DELETE | `/posts/:id/like` | JWT obligatorio | 200, mismo contrato de estado |

Los endpoints de creación, listado y eliminación de comentarios son `/posts/:id/comments` y `/posts/:id/comments/:commentId`; sus contratos completos están en [Comments API](comments-api.md).

JWT opcional significa que puede omitirse Authorization. Si se envía el header, incluso vacío, se valida con el mismo middleware de autenticación: firma, expiración, algoritmo, subject y existencia del usuario. Un JWT inválido **no** se convierte silenciosamente en una solicitud invitada. El middleware opcional previo se conserva sin cambios.

```http
Authorization: Bearer <token obtenido con POST /api/auth/login>
```

POST requiere `Content-Type: application/json`. GET y DELETE no necesitan body. Las respuestas de publicaciones incluyen `Cache-Control: no-store`, porque `likedByMe` puede depender del usuario. Los errores siguen el middleware global. CORS permite GET, POST, PUT, PATCH, DELETE y OPTIONS para los orígenes ya autorizados; no se ampliaron esos orígenes ni se habilitaron cookies.

## Representación pública común

Creación, feed, detalle y publicaciones por usuario comparten `utils/postSerialization.js`:

```json
{
  "id": "507f1f77bcf86cd799439021",
  "author": {
    "id": "507f1f77bcf86cd799439011",
    "name": "Alex Morgan",
    "username": "alexcodes",
    "bio": "Software developer",
    "avatar": "",
    "createdAt": "2026-11-27T12:00:00.000Z"
  },
  "content": "My first Coffee Zone post",
  "codeSnippet": "console.log('Hello world');",
  "language": "javascript",
  "likesCount": 0,
  "likedByMe": false,
  "commentsCount": 0,
  "createdAt": "2026-11-27T12:30:00.000Z",
  "updatedAt": "2026-11-27T12:30:00.000Z"
}
```

El autor usa la representación pública de usuarios: id, name, username, bio, avatar y createdAt. No incluye email, passwordHash, updatedAt privado, `_id`, `__v` ni otros campos. Un documento antiguo de usuario sin timestamps puede omitir createdAt, igual que el contrato previo de perfiles.

`likesCount` se deriva de la longitud del array almacenado. `likedByMe` es false para invitados y comprueba la presencia del ID autenticado para usuarios válidos. Nunca se devuelve el array likes ni sus IDs. Si un autor deja de existir por una operación externa, `author` es null; los lectores no fallan ni exponen un documento privado. No se agrega eliminación de cuentas en esta tarjeta.

## POST /api/posts

Campos permitidos: content, codeSnippet, language. Todos son strings cuando se suministran. Se admiten texto solo, código solo y ambos combinados. Los valores omitidos se convierten en `""`.

```json
{
  "content": "My first Coffee Zone post",
  "codeSnippet": "  console.log('Hello world');\n",
  "language": "JavaScript"
}
```

Ejemplos mínimos adicionales:

```json
{"content":"Text-only post"}
```

```json
{"codeSnippet":"def hello():\n    return 'hello'\n","language":"python"}
```

El servicio comprueba de nuevo que el usuario autenticado exista antes de persistir. El cliente no puede enviar author, likes, commentsCount, id, `_id`, timestamps, `__v`, operadores MongoDB, attachments ni otros campos: se rechaza toda la solicitud con 400. No se modifica parcialmente ni se guarda un post rechazado.

Respuesta 201: `{ "data": { "post": <representación pública> } }`. Su autor es el usuario del JWT; likes y commentsCount comienzan vacíos/en cero.

Errores propios: 400 VALIDATION_ERROR, 401 UNAUTHORIZED; también aplican errores globales de JSON, tamaño, Content-Type, CORS y almacenamiento.

## PUT /api/posts/:id/like y DELETE /api/posts/:id/like

Ambos requieren JWT, un ObjectId válido y un usuario/post existentes. No llevan campos de body (se admite `{}` vacío). Se rechazan userId, author, likes u otros campos enviados; los query parameters no permiten seleccionar otro usuario. La identidad se toma exclusivamente del JWT validado.

PUT aplica `$addToSet: { likes: userId }`; DELETE aplica `$pull: { likes: userId }`. Son operaciones atómicas sobre Post, idempotentes y seguras ante solicitudes concurrentes: repetir PUT no duplica al usuario y repetir DELETE no decrementa un contador separado. Solo se modifica el like del solicitante. No se implementa un toggle ni likes de comentarios.

Los dos devuelven **200**, incluso si no había nada que cambiar:

```json
{"data":{"postId":"507f1f77bcf86cd799439021","likedByMe":true,"likesCount":1}}
```

El estado proviene de la imagen posterior devuelta por `findByIdAndUpdate` con `returnDocument: 'after'`, no de una lectura preliminar. DELETE devuelve likedByMe=false y la cantidad restante de likes. Nunca se expone likes ni sus IDs. Los likes no modifican updatedAt; repetir una operación tampoco altera timestamps.

Errores: 400 VALIDATION_ERROR para ID/campos inválidos, 401 UNAUTHORIZED y 404 POST_NOT_FOUND; errores inesperados conservan el envelope global seguro. No hace falta una transacción para modificar un único Post. Feed, detalle y publicaciones por usuario calculan likesCount y likedByMe desde el estado almacenado actualizado, manteniendo false para invitados.

## GET /api/posts: feed y paginación

```http
GET /api/posts?page=1&limit=20
```

| Query | Regla |
| --- | --- |
| `page` | Opcional, default 1. String decimal de entero positivo seguro. |
| `limit` | Opcional, default 20. Entero decimal entre 1 y 50 inclusive. |

Se rechazan valores vacíos, negativos, cero, decimales, notación exponencial, ceros iniciales, espacios, arrays, objetos, duplicados y parámetros desconocidos. El offset `(page - 1) * limit` debe ser un entero seguro y no superar **100000**. Por ejemplo, page=5001/limit=20 es el último offset admitido para ese tamaño; page=5002 devuelve 400. No hay paginación por cursor en este MVP.

Orden: createdAt descendente y `_id` descendente como desempate estable. Se leen como máximo limit+1 posts para determinar hasMore; no se consulta toda la colección ni se calcula un total global. Los autores se cargan con una única consulta populate por lote, no una por post.

```json
{
  "data": {
    "posts": [],
    "pagination": { "page": 1, "limit": 20, "hasMore": false }
  }
}
```

Cuando hay publicaciones, posts contiene la representación pública común. Una página válida sin resultados devuelve 200 y hasMore=false. `hasMore` refleja el lote leído, no una instantánea transaccional: nuevas altas o eliminaciones entre solicitudes pueden desplazar páginas de una paginación por offset.

## GET /api/posts/:id

`id` debe contener exactamente 24 caracteres hexadecimales. No acepta objetos ni coerción numérica. Devuelve 200 con `{ "data": { "post": ... } }`.

- ID mal formado: 400 VALIDATION_ERROR.
- ID válido inexistente: 404 POST_NOT_FOUND.
- JWT suministrado inválido: 401 UNAUTHORIZED antes de consultar la publicación.

No define query ni body. Usa la misma autenticación opcional, proyección pública y likedByMe que el feed.

## DELETE /api/posts/:id

Requiere JWT y un ID válido. La mutación utiliza simultáneamente `_id` y `author` del JWT en `findOneAndDelete`; no depende de una comprobación de permisos realizada únicamente en una lectura anterior. Los IDs, autores o usernames enviados en body/query no cambian la identidad de la operación.

Respuesta exitosa: **204, sin JSON ni texto**. Si el post existe pero pertenece a otro usuario, devuelve 403 POST_FORBIDDEN. Si no existe, devuelve 404 POST_NOT_FOUND. Un ID inválido devuelve 400 y un JWT ausente/inválido, 401. Dos eliminaciones concurrentes del autor producen un éxito y un 404.

La eliminación no altera usuarios ni otras publicaciones. Ahora elimina Post y **todos sus comentarios asociados en una misma transacción**, con la misma sesión y sin respuestas parciales. Si falla la limpieza, se restaura todo. La creación de comentarios escribe primero el mismo Post, por lo que una carrera creación/borrado genera conflicto/reintento y no deja comentarios huérfanos. Requiere MongoDB con transacciones, sin fallback a writes inconsistentes. La estrategia, rollback y mantenimiento de commentsCount se detallan en [Comments API](comments-api.md).

## GET /api/users/:username/posts

Username con las reglas existentes: trim exterior, minúsculas, 3–30 caracteres ASCII alfanuméricos o `_`; búsqueda sin distinguir mayúsculas, compatible con usuarios antiguos. La ruta utiliza el username real, no un alias `/me/posts`.

```http
GET /api/users/alexcodes/posts?page=1&limit=20
```

Comprueba que el usuario exista y filtra por su ObjectId. Reutiliza orden, paginación, carga de autores y serialización del feed global. Devuelve `{ "data": { "posts": [...], "pagination": ... } }`.

- Usuario existente sin posts: 200 con posts vacío.
- Usuario inexistente: 404 USER_NOT_FOUND, `Profile not found.`.
- Username o paginación inválidos: 400 VALIDATION_ERROR.
- Authorization inválido, si se envía: 401 UNAUTHORIZED.

Se conservan GET `/api/users/me`, GET `/api/users/:username` y las rutas previas de edición y contraseña.

## Errores

Ejemplo de validación:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid post data.",
    "details": [{ "field": "content", "message": "Provide text or a non-empty code snippet." }]
  }
}
```

| HTTP | Code | Caso / mensaje |
| --- | --- | --- |
| 400 | VALIDATION_ERROR | Cuerpo/campos, consistencia, ID, username o paginación inválidos. |
| 400 | INVALID_JSON | Parser JSON inválido o valor raíz no admitido, como null. |
| 401 | UNAUTHORIZED | `Authentication required.`; incluye usuarios de JWT eliminados. |
| 403 | POST_FORBIDDEN | `Only the author can delete this post.` |
| 403 | CORS_ORIGIN_DENIED | Origin fuera de la configuración existente. |
| 404 | POST_NOT_FOUND | `Post not found.` |
| 404 | USER_NOT_FOUND | `Profile not found.` en publicaciones por usuario. |
| 404 | NOT_FOUND | Ruta/método no implementados. |
| 413 | HTTP_ERROR | Body superior al límite JSON; `Payload Too Large`. |
| 415 | UNSUPPORTED_MEDIA_TYPE | POST con body sin Content-Type JSON. |
| 500 | INTERNAL_SERVER_ERROR | `An unexpected server error occurred.`; sin detalles privados. |
| 503 | INTERNAL_SERVER_ERROR | Uso independiente de createApp sin soporte de transacciones al borrar un post; sin fallback. El arranque normal rechaza esa configuración. |

No se agregaron límites específicos para posts. Los límites existentes de registro/login permanecen activos y conservan 429/Retry-After. Los errores del parser o de CORS pueden ocurrir antes que la autenticación de ruta. No se imprimen cuerpos, snippets, JWT, emails privados ni errores crudos de MongoDB en logs.

## Integración futura del frontend

El cliente HTTP de develop devuelve el JSON completo: leer `result.data.post` o `result.data.posts` y `result.data.pagination`. DELETE de post/comentario devuelve null (204); DELETE de like devuelve JSON de estado (200). Para likedByMe personalizado, los GET deberán solicitar auth=true cuando exista sesión; para invitados se omite Authorization. Los wrappers listos para copiar y las adaptaciones de los mocks están en la [guía de frontend](frontend-integration.md).

Los componentes actuales usan una forma local distinta. La futura capa de servicios/adaptación deberá:

- Enviar `codeSnippet` como string y `language` separado, extrayéndolos del objeto local `{ code, language }`.
- Convertir el snippet plano recibido a ese objeto local cuando haya código.
- Mapear `likedByMe` a `isLiked` y `author.avatar` a `author.avatarUrl` si se conserva el contrato visual actual.
- Mostrar commentsCount sin fabricar arrays de comentarios; cargar la lista real mediante [Comments API](comments-api.md).
- Filtrar por author.id en los usos locales que aún lo requieran y tolerar author=null para autores ausentes.
- Adaptar o deshabilitar explícitamente el envío de adjuntos: attachments se rechaza, no hay endpoint de archivos y un post de solo adjuntos no es válido.
- Respetar límites, paginación y estados de carga/errores. Autorizar POST/PUT/DELETE con el JWT y usar los resultados de like/unlike. No hay edición remota de posts ni adjuntos implementados; los comentarios son planos.

No se modificaron componentes, estilos, servicios ni datos del frontend.

## Pruebas y reproducción

Desde `backend/`:

```sh
npm test
npm run test:integration
```

Solo las pruebas nuevas:

```sh
npm test -- test/postValidation.test.js test/postModel.test.js test/postService.test.js test/posts.integration.test.js
```

| Archivo | Verificación |
| --- | --- |
| `test/postValidation.test.js` | Tipos, vacío, límites, snippet/lenguaje, mass assignment, ObjectId y enteros/offsets seguros. |
| `test/postModel.test.js` | Invariantes de writes internos, defaults, refs, colección, índices declarados y serialización pública. |
| `test/postService.test.js` | Existencia del autor, persistencia explícita, selección pública, sort/lookahead, usuario ausente y propiedad dentro de la mutación. |
| `test/posts.integration.test.js` | HTTP con MongoDB real temporal: creación/persistencia, rechazos sin writes, JWT en cada ruta, likes públicos/personalizados, índices reales, orden/paginación, filtros de autor, IDs, eliminación, concurrencia, CORS DELETE y ausencia de N+1 medida con eventos del driver. |
| `test/startup.test.js` | La URI original llega sin cambios a Mongoose y se selecciona explícitamente coffeezone. |

La integración de posts inicia siempre un MongoMemoryReplSet local en 127.0.0.1, utiliza una base única `coffee_zone_posts_test_<uuid>` e ignora ambas variables MongoDB de aplicación/testing. El replica set permite verificar la eliminación transaccional. Solo limpia documentos de esa base después de comprobar su nombre y cierra HTTP, Mongoose y el proceso temporal en finally. No carga `.env`, no usa la base existente `test`, no necesita datos reales ni borra bases/colecciones de Atlas.

Resultado original de Posts API, verificado el 27/11/2026: **175 pruebas nuevas reportadas por node:test** (incluye el contenedor HTTP); **480/480** en la suite principal, frente a 305 iniciales, y **8/8** en la integración existente. La ampliación de likes/comentarios mantiene esta regresión y llega a **635/635 + 8/8**, con 155 tests adicionales; las evidencias transaccionales están en [Comments API](comments-api.md). Sin fallos, cancelaciones ni omisiones. Las comprobaciones de Atlas fueron exclusivamente de lectura; no se realizaron POST/DELETE contra datos reales.

La auditoría final añade un único flujo HTTP continuo a la suite de interacciones existente: registra/loguea dos usuarios y atraviesa los 16 endpoints más health, con cascada, rollback y concurrencia en replica set aislado. Resultado actual: **636/636 principales + 8/8 integración auth**, sin fallos ni skips. La [matriz de posts/comentarios y auditoría](posts-api-test-matrix.md) relaciona cada requisito con las pruebas existentes, distingue infraestructura y resume los nueve criterios de entrega. El arranque real y health también se verificaron sin crear registros de prueba en Atlas.

| Tarjeta | Estado |
| --- | --- |
| Crear modelo de Publicación | Implementada y verificada. |
| Implementar creación de publicaciones | Implementada y verificada. |
| Implementar feed de publicaciones | Implementada y verificada. |
| Consultar y eliminar publicaciones | Implementada y verificada. |
| Implementar publicaciones por usuario | Implementada y verificada. |
