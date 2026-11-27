# API de comentarios y consistencia transaccional

Implementa comentarios planos de publicaciones. No hay respuestas anidadas, edición, likes de comentarios, adjuntos ni GIFs. El frontend actual admite funciones locales más amplias; deben adaptarse explícitamente al conectar HTTP, sin enviarlas a estos endpoints.

## Modelo e índice

Modelo `Comment`, colección existente `comments`, `strict: 'throw'` y timestamps de Mongoose:

| Campo | Tipo y reglas |
| --- | --- |
| `_id` | ObjectId generado por el servidor. |
| `post` | ObjectId obligatorio, referencia a Post, inmutable. Se toma de la URL validada. |
| `author` | ObjectId obligatorio, referencia a User, inmutable. Se toma exclusivamente del JWT. |
| `content` | String obligatorio, sin coerción de otros tipos; trim exterior, entre 1 y 500 unidades UTF-16 de JavaScript después del trim. |
| `createdAt`, `updatedAt` | Fechas generadas por Mongoose. |

Se rechazan strings vacíos o compuestos solo por espacios. HTML es texto, nunca se ejecuta. La inspección de CommentForm confirmó que todavía no impone un máximo: al integrar deberá respetar el límite de 500 y no enviar attachments ni parentId. Sigue vigente el parser JSON global de 16 KiB.

Índice compuesto no único para conversaciones: `{ post: 1, createdAt: 1, _id: 1 }`, además de `_id_`. No se agregan índices simples redundantes.

## Endpoints

Prefijo local por defecto: `http://localhost:3000/api`. Los métodos con body usan `Content-Type: application/json`. Los protegidos requieren `Authorization: Bearer <token obtenido en login>`.

| Método | Ruta | Autenticación | Éxito |
| --- | --- | --- | --- |
| POST | `/posts/:id/comments` | JWT obligatorio | 201 `{ data: { comment } }` |
| GET | `/posts/:id/comments` | Pública; JWT opcional y validado si se envía | 200 `{ data: { comments, pagination } }` |
| DELETE | `/posts/:id/comments/:commentId` | JWT obligatorio; solo autor del comentario | 204 vacío |

La autenticación opcional reutiliza el middleware de Posts API: Authorization ausente permite invitados; un header vacío, mal formado, JWT inválido/vencido, firma incorrecta o usuario inexistente devuelve 401. No se ignoran tokens inválidos. Todas las respuestas exitosas llevan `Cache-Control: no-store`.

### Representación pública

```json
{
  "id": "507f1f77bcf86cd799439031",
  "postId": "507f1f77bcf86cd799439021",
  "author": {
    "id": "507f1f77bcf86cd799439011",
    "name": "Alex Morgan",
    "username": "alexcodes",
    "bio": "Software developer",
    "avatar": "",
    "createdAt": "2026-11-27T12:00:00.000Z"
  },
  "content": "Great explanation!",
  "createdAt": "2026-11-27T13:00:00.000Z",
  "updatedAt": "2026-11-27T13:00:00.000Z"
}
```

Se usa la misma proyección pública de autor que en Posts API: nunca email, passwordHash ni campos internos. Si un autor deja de existir por una operación externa, author es null; no se filtra el documento original. Los comentarios no incluyen likes, listas anidadas ni `__v`. No se devuelven sesiones, errores crudos de MongoDB o credenciales.

### Crear: POST /api/posts/:id/comments

`id` debe ser un ObjectId hexadecimal de 24 caracteres. Único campo permitido en el body:

```json
{"content":"Great explanation!"}
```

El cliente no puede asignar post, postId, author, IDs, timestamps, `__v`, parentId, likes, attachments ni operadores MongoDB. Los campos adicionales invalidan toda la solicitud. Los query parameters no cambian el autor ni la publicación.

Dentro de una misma transacción se comprueba que el usuario y el post existan, se incrementa commentsCount del Post y se inserta el Comment. Solo se responde 201 después del commit. El envelope es `{ "data": { "comment": <representación pública> } }`.

### Listar: GET /api/posts/:id/comments

```http
GET /api/posts/507f1f77bcf86cd799439021/comments?page=1&limit=20
```

Comprueba ID y existencia del post. Reutiliza el validador de paginación de posts: page default 1, limit default 20 y máximo 50; enteros decimales positivos seguros, sin duplicados, arrays, objetos, espacios, exponentes ni parámetros adicionales. El offset máximo es 100000. Una página válida posterior al final devuelve lista vacía y hasMore=false.

Orden **createdAt ascendente, `_id` ascendente**, del comentario más antiguo al más reciente. Se leen como máximo limit+1 registros y se hace una única consulta de autores por lote. No hay N+1 ni cálculo de total global.

```json
{
  "data": {
    "comments": [],
    "pagination": { "page": 1, "limit": 20, "hasMore": false }
  }
}
```

Un post existente sin comentarios devuelve 200. Un post inexistente devuelve 404. Al igual que el feed, las páginas son lecturas actuales, no una instantánea compartida entre solicitudes; cambios concurrentes pueden desplazar offsets.

### Eliminar: DELETE /api/posts/:id/comments/:commentId

Sin body. Ambos identificadores deben ser válidos. El filtro de eliminación incluye simultáneamente `_id`, `post` y `author` del JWT; el autor del post **no** adquiere permiso para borrar comentarios ajenos.

La eliminación del comentario y el decremento del Post se realizan en la misma transacción. Solo se decrementa después de una eliminación autorizada efectiva. Un segundo DELETE del mismo comentario devuelve 404 y no vuelve a decrementar. Éxito: 204 sin JSON ni texto.

Un commentId que pertenece a otra publicación devuelve 404 COMMENT_NOT_FOUND, sin revelar su verdadera publicación. Si el comentario pertenece a este post pero es de otro autor, devuelve 403 COMMENT_FORBIDDEN. Body/query no pueden redirigir la identidad o la pertenencia.

## Transacciones y concurrencia

La URI legacy y la selección explícita de `coffeezone` permanecen intactas. `server.js` verifica capacidad de transacciones antes de inicializar los modelos y escuchar HTTP, y espera los índices de User, Post y Comment. Se exige replica set o mongos con sesiones y una versión compatible; un standalone se rechaza con diagnóstico seguro `MONGODB_TRANSACTIONS_UNSUPPORTED` / `TRANSACTION_SUPPORT_ERROR`.

`config/databaseTransactions.js` utiliza `mongoose.connection.transaction()`, que delega en withTransaction del driver. Usa primary, readConcern snapshot, writeConcern majority y maxCommitTimeMS=10000. El driver administra aborto, reintento del callback ante TransientTransactionError y reintento del commit ante UnknownTransactionCommitResult, dentro de sus límites de reintento. No se implementa un bucle propio ni fallback a escrituras sin transacción. Véanse [Mongoose Transactions](https://mongoosejs.com/docs/transactions.html) y [MongoDB Node.js Transactions](https://www.mongodb.com/docs/drivers/node/current/crud/transactions/).

Cada operación participante recibe explícitamente la **misma sesión**, incluidas las lecturas, comprobaciones de permisos y escrituras. Las operaciones del callback son secuenciales, sin Promise.all ni efectos externos. HTTP se responde fuera del callback, después de que transaction resuelva; no se envían notificaciones, logs de contenido ni respuestas durante intentos que podrían abortarse.

- **Creación:** lee el contador en la transacción, verifica entero seguro/rango, escribe primero Post con `$inc: 1` y luego inserta Comment. Un fallo del insert revierte también el contador y su updatedAt.
- **Eliminación de comentario:** elimina con filtro de propietario/post, comprueba el contador y aplica `$inc: -1`. Si falta el Post, el contador no es válido o falla el decremento, se revierte también el borrado del comentario.
- **Eliminación de post:** conserva el filtro `_id`+author, elimina Post y luego todos sus comentarios en la misma transacción. Un fallo de limpieza restaura el post y sus comentarios.
- **Carrera creación/borrado de post:** ambas operaciones escriben el mismo Post. MongoDB detecta la contención y aborta/reintenta el intento en conflicto; el resultado final es creación confirmada seguida de limpieza, o creación rechazada porque ya no existe el post. No queda un comentario huérfano.

Los contadores nunca se decrementan por debajo de cero ni se fuerzan artificialmente a cero. Contadores ausentes, negativos, fraccionarios, inseguros o que desbordarían/subdesbordarían producen 409 COMMENT_COUNT_CONFLICT y rollback. No se recalcula toda la colección en cada write; se requiere un estado inicial consistente y que las escrituras de comentarios utilicen esta API.

Los incrementos/decrementos actualizan updatedAt del post. Los likes son atómicos sobre un documento y no necesitan transacción; no alteran updatedAt, lo que mantiene la repetición de like/unlike sin cambios adicionales.

Si se usa createApp por separado contra un standalone, las mutaciones transaccionales fallan sin writes alternativos. Los errores nativos de falta de soporte se normalizan a 503; el middleware global mantiene su envelope seguro de servidor (`INTERNAL_SERVER_ERROR`). Un error de servidor no revela la sugerencia cruda del driver ni modifica retryWrites o la URI.

## Contadores existentes y estrategia de migración

Auditoría **de solo lectura** del 27/11/2026: Atlas expone replica set, sesiones y maxWireVersion 25; `coffeezone.users`, posts y comments continúan vacías, sin contadores inconsistentes ni comentarios huérfanos. No se necesita inicialización en este estado. No se accedió a datos de la base separada `test`, ni se escribieron documentos/índices en Atlas.

Si otro entorno contiene comentarios previos o writes externos, antes de habilitar las nuevas mutaciones:

1. Confirmar explícitamente la base `coffeezone`, respaldarla y obtener un inventario de esquemas/índices. No usar `test` ni asumir que pueda descartarse.
2. Realizar una auditoría de lectura: agrupar comentarios por post; comparar con commentsCount y detectar referencias inválidas/huérfanas, campos ausentes, tipos incompatibles, longitudes y timestamps. Un entero positivo también puede ser inconsistente y requiere reconciliación; la validación estructural del write no detecta por sí sola ese caso.
3. Probar la propuesta en una copia aislada. Resolver manualmente referencias incompatibles antes de convertirlas; no borrar ni reasignar comentarios automáticamente.
4. Durante una ventana de mantenimiento, detener las escrituras de posts/comentarios. En transacciones por post, contar comentarios reales y establecer únicamente commentsCount al total validado, preservando IDs, autores, contenido y timestamps (`timestamps: false` para ese mantenimiento). Pasar la misma sesión al count y al update; comprobar que el total sea un entero seguro no negativo. La operación debe ser idempotente.
5. Verificar nuevamente todos los conteos y referencias antes de reabrir writes. Conservar el respaldo y el informe de cambios. No eliminar bases, colecciones o índices compatibles.

Esta tarjeta **documenta** esa estrategia; no ejecuta ni incorpora una migración automática de producción.

## Errores públicos

| HTTP | Code | Caso |
| --- | --- | --- |
| 400 | VALIDATION_ERROR | ID, body/content, campos adicionales o paginación inválidos. |
| 400 | INVALID_JSON | Error del parser, incluido null como raíz no admitida. |
| 401 | UNAUTHORIZED | JWT obligatorio ausente/inválido o usuario inexistente; también en GET si se suministra un JWT inválido. |
| 403 | COMMENT_FORBIDDEN | `Only the author can delete this comment.` |
| 404 | POST_NOT_FOUND | `Post not found.` |
| 404 | COMMENT_NOT_FOUND | `Comment not found.`; incluye comentarios de otro post. |
| 409 | COMMENT_COUNT_CONFLICT | `The post comment count requires reconciliation.`; sin escrituras parciales. |
| 413/415 | Contrato global | Límite JSON o Content-Type inválido. |
| 500 | INTERNAL_SERVER_ERROR | Fallo inesperado; transacción abortada. |
| 503 | INTERNAL_SERVER_ERROR | Mutación sin soporte transaccional en un uso independiente de createApp; no hay fallback. |

CORS y los límites de autenticación previos permanecen activos. CORS admite ahora PUT y DELETE, además de GET/POST/PATCH/OPTIONS, sin ampliar orígenes ni habilitar cookies. No se agregan reintentos HTTP automáticos; un POST repetido por el cliente representa un comentario nuevo. Los reintentos internos de una transacción abortada no duplican comentarios.

## Pruebas ejecutables y evidencias

Desde `backend/`:

```sh
npm test
npm run test:integration
```

Solo el alcance nuevo:

```sh
npm test -- test/commentModelValidation.test.js test/likeService.test.js test/databaseTransactions.test.js test/interactions.integration.test.js
```

| Prueba | Evidencia |
| --- | --- |
| `commentModelValidation.test.js` | Validación/modelo, tipos sin coerción, límites, mass assignment, refs, índice y privacidad. Sin base de datos. |
| `likeService.test.js` | Mocks de queries: operadores `$addToSet`/`$pull`, usuario, post-image y rechazo de identificadores del cliente. |
| `databaseTransactions.test.js` | Tests unitarios de opciones/capacidad/diagnósticos y **standalone real** que rechaza las tres mutaciones transaccionales sin alterar documentos. |
| `interactions.integration.test.js` | **Replica set real**, HTTP local, sin mocks de persistencia; atomicidad/idempotencia, varios usuarios, auth, publicación correcta, conteos públicos, paginación, permisos, índices, batching de autores, sesiones reales y carreras. |
| Fallos de MongoDB reales | Failpoints solo en el mongod temporal: fallo al insertar después de incrementar, al decrementar después de borrar y al limpiar después de borrar Post; todos restauran exactamente el estado previo. |
| Reintentos reales | El servidor devuelve TransientTransactionError y UnknownTransactionCommitResult; se observa reintento de callback/commit y un único comentario/incremento final. |
| Contención forzada | Se bloquea temporalmente insert/cascade en el servidor local después de escribir Post para comprobar ambos órdenes de la carrera creación/borrado; nunca quedan huérfanos. |
| Regresión Posts API | La suite anterior se conserva y usa ahora un replica set para su eliminación transaccional. La representación existente sigue siendo codeSnippet string y language separado. |

Las pruebas transaccionales usan MongoMemoryReplSet de un nodo, WiredTiger y una base única `coffee_zone_interactions_test_<uuid>`; los comandos de testing habilitados/failpoints existen únicamente en ese proceso local. La prueba standalone usa `coffee_zone_standalone_test_<uuid>`. No se cargan `.env` ni URIs de Atlas. Se comprueba el nombre antes de limpiar fixtures y se cierran HTTP, Mongoose y mongod en finally; no se borra ninguna base/colección de Atlas. La cuenta de prueba, secretos y documentos son locales y ficticios.

Verificación del 27/11/2026: **155 tests nuevos reportados por node:test**, incluidos 104 del contenedor/suite HTTP con replica set y un caso standalone real. **635/635** tests principales y **8/8** de integración de autenticación, sin fallos, cancelaciones ni omisiones. La base inicial verificada era 480+8.

Auditoría final posterior: se conserva esa cobertura y se agrega **un** flujo HTTP completo con A/B registrados y JWT obtenidos por login, sin añadir otro replica set. La suite de interacciones pasa a **105/105** y la principal a **636/636**, más **8/8** de integración auth. Véanse la [matriz de pruebas](posts-api-test-matrix.md) y la [guía de integración](frontend-integration.md). Las cifras anteriores son el registro histórico de implementación, no pruebas nuevas duplicadas en esta auditoría.

El replica set de un nodo demuestra transacciones, rollback, conflictos y reintentos con errores inyectados por el servidor. No representa una prueba de failover entre varios nodos, carga de producción ni flujos completos en el navegador. La inspección de Atlas verificó capacidad y estado inicial; las mutaciones de prueba se ejecutaron únicamente en entornos aislados.

## Integración futura

- Consumir el JSON completo: `result.data.comment` y `result.data.comments`; un DELETE 204 devuelve null en el cliente HTTP existente.
- Usar el usuario del JWT; enviar solo `{ content }` en POST. No enviar el parentId local ni adjuntos. Solo se admiten comentarios directos de un post.
- Convertir la proyección pública de autor (`avatar`, nullable) al formato visual local si hace falta. El frontend debe mostrar errores/carga, limitar contenido a 500 y prevenir dobles envíos de POST.
- Tras crear/borrar, refrescar comentarios y commentsCount del post o actualizar el estado local tras el éxito confirmado. No fabricar un array de comentarios a partir de commentsCount.
- Para likes, usar los dos endpoints idempotentes de [Posts API](posts-api.md), reemplazando likesCount/likedByMe con el resultado; no incrementar contadores de forma ciega ni implementar un toggle HTTP no definido.
