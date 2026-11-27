# Matriz de pruebas y auditoría final del backend

Tarjeta: **Documentar y probar API de publicaciones**. Fecha: 27/11/2026. Rama backend, HEAD inicial `126e481` (Likes y comentarios). El directorio frontend sin seguimiento se preserva sin modificaciones. Se revisaron implementación, índices, validadores, seguridad, pruebas reales y documentación antes de añadir cobertura.

## Inventario real: 16 endpoints de aplicación más health

| Grupo | Método y ruta completos | Permiso | Contrato exitoso |
| --- | --- | --- | --- |
| Auth | POST `/api/auth/register` | Público | 201, data.user |
| Auth | POST `/api/auth/login` | Público | 200, data.token + data.user |
| Usuarios | GET `/api/users/me` | JWT | 200, data.user propio |
| Usuarios | GET `/api/users/:username` | Público | 200, data.user público |
| Usuarios | PATCH `/api/users/me` | JWT, propia cuenta | 200, data.user actualizado |
| Usuarios | PATCH `/api/users/me/password` | JWT + contraseña actual | 200, data.message |
| Posts | POST `/api/posts` | JWT | 201, data.post |
| Posts | GET `/api/posts` | Público; JWT opcional validado | 200, data.posts + data.pagination |
| Posts | GET `/api/posts/:id` | Público; JWT opcional validado | 200, data.post |
| Posts | DELETE `/api/posts/:id` | JWT, autor | 204 vacío; cascada de comentarios |
| Posts | GET `/api/users/:username/posts` | Público; JWT opcional validado | 200, data.posts + data.pagination |
| Likes | PUT `/api/posts/:id/like` | JWT, solo su like | 200, data.postId/likedByMe/likesCount |
| Likes | DELETE `/api/posts/:id/like` | JWT, solo su like | 200, mismo contrato |
| Comentarios | POST `/api/posts/:id/comments` | JWT | 201, data.comment |
| Comentarios | GET `/api/posts/:id/comments` | Público; JWT opcional validado | 200, data.comments + data.pagination |
| Comentarios | DELETE `/api/posts/:id/comments/:commentId` | JWT, autor del comentario | 204 vacío |
| Operación | GET `/api/health` | Público | 200, data.status=ok y mensaje |

No hay diferencias respecto del inventario solicitado. No hay edición de post/comentario, likes de comentarios, respuestas anidadas, archivos, refresh tokens ni filtros de feed adicionales. Los límites del frontend mock no definen endpoints nuevos.

Fuentes: `src/routes/authRoutes.js`, userRoutes.js, postRoutes.js, commentRoutes.js y app.js. Contratos completos: [usuarios](users-api.md), [posts/likes](posts-api.md), [comentarios](comments-api.md). Ejemplos del cliente: [guía para Juliana](frontend-integration.md).

## Modelos e índices finales

| Modelo / colección | Campos y garantías | Índices declarados además de `_id_` |
| --- | --- | --- |
| User / users | name, username/email normalizados, passwordHash excluido por defecto, bio/avatar, timestamps; límites HTTP en validadores de usuarios | username único; email único |
| Post / posts | author ObjectId requerido/inmutable; content; codeSnippet string preservado; language separado; likes array interno; commentsCount entero seguro no negativo; timestamps | `{ createdAt: -1, _id: -1 }`; `{ author: 1, createdAt: -1, _id: -1 }` |
| Comment / comments | post/author ObjectId requeridos/inmutables; content string sin coerción, trim, máximo 500; timestamps | `{ post: 1, createdAt: 1, _id: 1 }` |

No se agregan índices simples redundantes para posts/comentarios. La inicialización normal agrega índices declarados compatibles y no usa syncIndexes ni elimina índices. La base de aplicación permanece coffeezone; URI legacy y `.env` no se modificaron. No se migran datos de test.

## Fuentes de evidencia

| Referencia | Archivo | Tipo de prueba |
| --- | --- | --- |
| F | `test/interactions.integration.test.js`, caso `complete HTTP flow covers all 16 application endpoints and health with registered users` | Nuevo flujo HTTP continuo con registros/logins reales y MongoMemoryReplSet. No mocks de persistencia. |
| P | `test/posts.integration.test.js` | HTTP con replica set real: posts, índices, validación, ownership, proyecciones y consultas por lote. |
| I | `test/interactions.integration.test.js`, demás casos | HTTP con replica set real: likes/comentarios, concurrencia, failpoints, sesiones y rollback. |
| M | `test/postModel.test.js`, `postValidation.test.js`, `postService.test.js`, `commentModelValidation.test.js`, `likeService.test.js` | Validación/modelos sin base y tests de servicios con queries simuladas; no prueban transacciones reales por sí solos. |
| T | `test/databaseTransactions.test.js` | 9 checks unitarios de capacidad/opciones y un standalone MongoDB real, sin fallback ni writes parciales. |
| U | `test/usersApi.integration.test.js`, `profiles.test.js`, `passwordChange.test.js` | HTTP y persistencia real en bases locales temporales. |
| A | `integration/auth.integration.js` | Comando separado, bcrypt/JWT y almacenamiento/índices reales, incluidas carreras de registro. |
| S | `test/security.test.js`, `errorMiddleware.test.js`, `authMiddleware.test.js`, startup/environment y validadores | Middleware HTTP real y casos unitarios/modelos/queries controlados. No se presentan como pruebas de persistencia. |

## Matriz de requisitos de posts, likes y comentarios

Los nombres siguientes son nombres reales o prefijos de tests parametrizados. P/I/F comparten la conexión real aislada de su archivo y sus comprobaciones de almacenamiento.

| Requisito | Evidencia ejecutada |
| --- | --- |
| Modelo, colección, referencias, timestamps e índices | M `Post model reuses posts...`; `Comment uses comments...`; P `actual compound indexes exist...`; I `comment lookup batches authors and has a real chronological compound index`. |
| Posts de texto/código/ambos, indentación y normalización | P `POST persists text only/code only/combined...`; M `post validation normalizes text/language while preserving code verbatim`; F verifica el mismo snippet tras actualizar perfil y autenticar. |
| Vacíos, tipos, límites y consistencia de lenguaje | M matrices de post/comment validation; P `invalid/mass-assigned POST...`; I `invalid comment body...`; límites exactos 1000/5000/50 y 500. |
| Límite global 16 KiB independiente de caracteres | P `16 KiB body limit can reject multibyte posts...`; S parser/tamaño/media type. |
| Autor exclusivamente del JWT | P persistencia y mass assignment; I body/query identity manipulation y `comment creation uses the JWT author...`; F registra A/B y verifica autores retornados y almacenados. |
| NoSQL injection y campos no editables | M objetos en strings, operadores y pagination; P/I arrays, `$ne`/`$gt`, claves desconocidas, IDs/fechas/author/likes/counts/attachments. |
| JWT requerido, inválido y opcional en lecturas | P e I matrices por endpoint: ausente, vacío, Basic, mal formado, firma incorrecta, vencido y usuario eliminado; lecturas invitadas válidas; S claims/algoritmos y rutas previas. |
| Feed cronológico estable y límites | P `feed orders by descending date then descending ObjectId...`, default 20/max 50, ventanas posteriores vacías y queries inseguras; M sort/lookahead/offset 100000. |
| Posts por usuario | P `user feed normalizes username...`, usuario inexistente/invalid username, vacío y exclusión de otros autores; F usa el username actualizado de A. |
| IDs y recursos inexistentes | P GET/DELETE malformed/nonexistent; I like/comment ID, existencia de padre y commentId que pertenece a otro post. |
| Privacidad de autor y contenido inerte | M serializadores; P/I claves públicas exactas, email/hash/tokens excluidos y HTML/código como strings; F conserva avatar y separa perfil propio/público. |
| Eliminación del post solo por autor | P ownership en servicio y HTTP; F B no puede borrar el post de A; filtros `_id`+author dentro de la transacción. |
| Likes atómicos e idempotentes | M `like service uses $addToSet/$pull and the mutation post-image`; I repetición sin cambios adicionales, ocho likes concurrentes del mismo usuario, dos usuarios y eliminación solo del propio like; F repite PUT y luego DELETE. |
| Estado público/personalizado de interacción | I `feed, details and user posts retain snippet/public author contracts and current interaction state`: verifica likesCount/likedByMe/commentsCount antes y después de like/comentario y de sus bajas; invitados y dos usuarios. |
| Crear/listar comentarios y paginar | I creación 201, lista vacía 200, trim/límites, oldest-first con desempate ObjectId, default 20/max 50, páginas vacías y exclusión de otro post; F recorre ambos endpoints. |
| Sin N+1 | P/I monitorizan comandos del driver: una consulta de autores para múltiples autores; selects públicos y consultas acotadas. |
| Eliminar comentario solo por autor | I `only the comment author may delete, even when the caller owns the post`; filtros `_id`+post+author; F A recibe 403 y B recibe 204. |
| Contador correcto, nunca negativo | I chequeos directos de Post.commentsCount contra countDocuments; baja concurrente duplicada decrementa una vez; negativos, fracciones, ausentes, overflow y underflow devuelven 409 con rollback. |
| Cascada post/comentarios atómica | I `post deletion removes all associated authors comments atomically...`; F crea otro comentario y verifica Post ausente y cero comentarios persistidos después de DELETE. |
| Misma sesión y commit | I monitoriza comandos de lectura, update, insert y commit con un único lsid/txnNumber; T opciones primary/snapshot/majority; código pasa session explícita. |
| Rollback real tras fallos parciales | I failpoints del servidor durante insert de Comment, decremento de Post y cascada de comentarios; snapshots completos iguales al estado anterior. F incluye otro fallo controlado después de incrementar Post. |
| Reintentos de callback/commit | I el servidor devuelve TransientTransactionError y UnknownTransactionCommitResult; se observan reintentos y un solo comentario/incremento final. |
| Carrera creación de comentario/borrado de post | I ocho carreras y dos contenciones forzadas, con creación o borrado reteniendo el lock de Post; F repite el escenario con dos usuarios realmente autenticados por login. Cero huérfanos. |
| Standalone no escribe parcialmente | T MongoDB standalone real rechaza creación/baja de comentario y borrado de post, conservando documentos; arranque identifica la falta de capacidad. |
| Errores seguros y compatibilidad previa | S errores parser/Mongoose/duplicados/5xx y logs seguros; U/A regresión completa de auth/perfiles/contraseña; F atraviesa todos esos módulos. |
| CORS PUT y DELETE, allowlist y headers | I preflights reales locales; S orígenes, Authorization/JSON, cuotas e IPs; verificación del servidor iniciado con ambos orígenes locales permitidos. |

## Flujo HTTP añadido sin duplicar infraestructura

F extiende el archivo existente, conservando todos sus casos. Los fixtures propios del nuevo flujo se crean mediante la API, no insertando directamente usuarios para obtener sus JWT:

1. GET health; registrar A/B y loguear a ambos.
2. GET/PATCH perfil propio de A, consulta pública y conservación completa de la cuenta B.
3. Cambio de contraseña de A, login viejo rechazado/nuevo aceptado y JWT anterior aún válido.
4. Crear post A y consultar feed, detalle y publicaciones de su username actualizado.
5. Like B, repetición sin duplicado y unlike con estado resultante.
6. Comentario B, listado y commentsCount actualizado.
7. B no puede borrar post A; A no puede borrar comentario B.
8. B elimina su comentario; se verifica contador cero.
9. Crear otro comentario, borrar post A y comprobar directamente en MongoDB la cascada.
10. Crear otro post por HTTP, provocar fallo real del insert de comentario, comprobar rollback exacto y ejecutar una carrera HTTP entre comentario B y borrado A sin huérfanos.

No se sustituyen las pruebas previas de carreras, índices o rollback por mocks. Un solo caso adicional cubre la unión de los módulos; no se agregó otro MongoMemoryReplSet ni dependencias.

## Ejecución y alcance de los resultados

Node.js 24.13.0, Windows. Comandos desde backend:

```sh
npm test
npm run test:integration
npm test -- --test-reporter=spec test/interactions.integration.test.js
```

| Verificación | Resultado |
| --- | --- |
| Base inicial, antes de editar | 635/635 principales y 8/8 integración auth. |
| Grupo unitario/controladores/seguridad sin MongoMemory | 269/269, sin fallos ni skips. |
| Suite real de interacciones con el flujo nuevo | 105/105, sin fallos ni skips; incluye contenedor. |
| Regresión principal final | 636/636; 1 caso nuevo frente a la base inicial. |
| Integración auth separada | 8/8, MongoDB temporal real, no producción. |
| Fallos/cancelaciones/skips finales | 0/0/0. |

Clasificación de la suite principal: 269 checks en archivos sin MongoDB, 10 en databaseTransactions (9 unitarios + 1 standalone real) y 357 en los otros cinco archivos con bases reales temporales. Equivale a 278 checks unitarios/sintéticos y 358 con MongoDB, contando contenedores según node:test; las 8 pruebas auth del comando separado no se incluyen en 636. Son categorías de infraestructura, no un porcentaje de cobertura de líneas.

El replica set es **de un nodo**, WiredTiger. Verifica sesiones, commits, conflictos, rollback y reintentos con errores devueltos por mongod mediante failpoints. No representa failover multinodo, carga de producción ni navegación real. El failover multinodo no es requisito del MVP académico.

Los datos de integración se crean en bases locales únicas con prefijo coffee_zone_*_test_<uuid>, se comprueba el nombre antes de limpiar y se cierran HTTP/Mongoose/mongod en finally. No se carga `.env` para fixtures ni se usa la base existente test. La integración auth conserva su modo remoto opcional MONGODB_TEST_URI; dejarlo sin definir para reproducir únicamente pruebas locales.

## Entrega y auditoría de configuración

| Punto | Evidencia / resultado |
| --- | --- |
| Arranque real | `npm run dev`: MongoDB connected y servidor en puerto 3000. Después se detuvo el proceso iniciado para la auditoría. |
| Salud | GET `/api/health` real: 200 y envelope exacto. Health verifica HTTP, no un chequeo continuo de base. |
| MongoDB | Se conserva dbName coffeezone y URI legacy; el arranque valida transacciones e inicializa índices compatibles. No se crearon/eliminaron registros de prueba en Atlas ni se ejecutaron migraciones. |
| Orígenes actuales | http://localhost:5173 y http://127.0.0.1:5173, comprobados con preflight real PUT/DELETE y headers Authorization/Content-Type. |
| Límites actuales | JSON 16384 bytes; 10 logins y 5 registros por IP/900000 ms; trust proxy false. |
| Dependencias | npm ls sin dependencias faltantes; package.json y raíz del lockfile coinciden en nombre, versión, dependencias, devDependencies y engines. No se modificaron paquetes. |
| Vulnerabilidades producción | `npm audit --omit=dev --json`: 0. |
| Herramientas de desarrollo | `npm audit --json`: 2 alertas moderadas existentes en minimatch/Nodemon. El comando sale 1 por esas alertas; no es una prueba funcional fallida. No se aplicó audit fix --force ni downgrade fuera del rango declarado. |
| Secretos | backend/.env ignorado y no rastreado; .env.example rastreado sin credenciales. No se copiaron secretos al frontend, docs o logs. |
| Cambios funcionales | No se detectó un defecto concreto que requiriera modificar src/ o contratos. Se añadió cobertura de integración y se corrigió documentación. |
| Correcciones documentales | Usuarios en español; diferencia entre DELETE like 200 JSON y DELETE post/comment 204; guía actual frente al README frontend histórico y ejemplos con exports reales. |
| Git | Solo cambios dentro de backend; frontend sin seguimiento permanece intacto. Sin cambios de rama, commits, push, merges, rebase ni staging. |

Las alertas de desarrollo permanecen documentadas y requieren una actualización evaluada aparte; no bloquean las rutas ni afectan la auditoría de dependencias de producción. No se afirma que toda dependencia de desarrollo esté libre de alertas.

## Estado individual de las nueve tarjetas

| Tarjeta | Estado y evidencia principal |
| --- | --- |
| Crear modelo de Publicación | Completa; esquema, invariantes e índices reales. |
| Implementar creación de publicaciones | Completa; JWT, validación y persistencia HTTP. |
| Implementar feed de publicaciones | Completa; orden, límites y autores por lote. |
| Consultar y eliminar publicaciones | Completa; permisos en mutación, transacción y cascada. |
| Implementar publicaciones por usuario | Completa; username, filtrado y paginación. |
| Implementar sistema de likes | Completa; atomicidad, idempotencia y estado posterior. |
| Crear modelo de Comentario | Completa; colección separada, refs, límites e índice. |
| Implementar comentarios | Completa; HTTP, permisos, contadores, rollback y concurrencia. |
| Documentar y probar API de publicaciones | Completa; inventario, matriz, guía, regresión y flujo HTTP integral. |

**Conclusión:** el backend cumple los criterios funcionales y de seguridad definidos para este MVP según los resultados ejecutados. La conexión de pantallas, sesión y servicios del frontend sigue pendiente de implementación/verificación en navegador; no se declara completa toda la aplicación. No quedan verificaciones backend requeridas bloqueadas. Se conserva la limitación explícita de testing de un nodo y las alertas existentes de tooling de desarrollo.
