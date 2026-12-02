# Coffee Zone — Auditoría final del frontend

Rama: develop. Base al iniciar: dee11f5. Se preservaron los cambios pendientes de perfil, contraseña, publicaciones e interacciones. Solo se modificó frontend; no hubo stage, commit, push ni merge.

## Resultado y criterio de entrega

La implementación del MVP está completa y pasa regresión automatizada e integración HTTP real con dos usuarios. La tarjeta Loading, Empty y Error queda implementada y verificada en DOM. No se declara aprobada la aceptación visual ni el recorrido end-to-end de navegador: la herramienta devolvió `The browser access host is unavailable`.

| Tarea frontend | Implementación | Evidencia |
| --- | --- | --- |
| Configuración/arquitectura y cliente HTTP | Completa | Tests del transporte, build y lint |
| Sign Up, Login y JWT | Completa | DOM simulado + HTTP real |
| Restauración, rutas protegidas y Logout | Completa | DOM de rutas, store y restauración HTTP |
| Perfil propio/público y Edit Profile | Completa | DOM + HTTP real, cambios de username |
| Contraseña | Completa | DOM + HTTP real; JWT previo sigue vigente |
| Feed y publicaciones por usuario | Completa | Paginación, deduplicación, límites y HTTP real |
| CreatePost y borrado | Completa | Texto/código, confirmación, propiedad, 204 y cascada |
| Likes | Completa | Estado confirmado, exclusión por post, HTTP real |
| Comentarios | Completa | Planos/paginados, propiedad, 204 y contador real |
| Loading / Empty / Error | Completa | Estados por componente y regresiones específicas |
| QA visual, responsive y navegador completo | Pendiente | Acceso al navegador no disponible |

## Estados y accesibilidad

| Flujo | Loading | Empty / Error / recuperación |
| --- | --- | --- |
| Inicialización de sesión | Checking your session, sin redirect privado prematuro | Unavailable conserva token y ofrece Try again/Clear session; 401 invalida |
| Login / Sign Up | aria-busy, botón de envío bloqueado y texto de progreso | Validación, credenciales, duplicados, 429 y red; borrador conservado |
| Perfil | Loading profile | Campos opcionales omitidos/iniciales; 404 separado de error recuperable |
| Edit Profile | Saving, formulario aria-busy, bloqueo de doble envío | Modal/borrador conservados, foco del campo con error, duplicados |
| Contraseña | Changing password, aria-busy | Errores de campo/red; éxito limpia claves y conserva sesión |
| Feed / Profile Posts | Loading publications / Load More | Vacíos explícitos solo tras 200; errores tienen Try again |
| CreatePost | Publishing, aria-busy | Borrador conservado; código inválido abre el editor |
| Like | Updating like, aria-busy y botón bloqueado | Estado no optimista; error conserva los valores anteriores |
| Borrar post | Deleting post visible fuera del menú cerrado | Bloquea acciones incompatibles; requiere confirmación y propiedad |
| Comentarios | Loading comments / Publishing | Vacío solo tras éxito; errores y paginación recuperables |
| Borrar comentario | Deleting comment únicamente en la fila afectada | Bloqueo compartido, sin etiquetar otro formulario como Publishing |
| Refresco de contador | Lectura del detalle tras write confirmado | Si falla, mantiene el comentario y ofrece Refresh count sin repetir POST |

Se verificaron mediante DOM etiquetas asociadas, aria-describedby/aria-invalid, roles de estado/error, selección de pestañas y foco con teclado. Appearance admite ambos temas y los tres tamaños de texto independientemente de la sesión. Esas pruebas no miden el layout real, el foco atrapado del dialog nativo, lectores de pantalla ni los breakpoints visuales. No se cambiaron colores, tipografías ni estructura responsive.

## Defectos corregidos durante la auditoría

1. Like no anunciaba su progreso; los borrados ocultaban su indicador dentro del menú cerrado. Se añadieron estados visibles/accesibles por componente.
2. El bloqueo compartido de comentarios hacía parecer que todas las filas se borraban o que el formulario estaba publicando. Ahora se distinguen la exclusión del post y la operación específica.
3. Un borrado podía solaparse con likes/cambios de comentarios. Se bloquean esas operaciones tanto en UI como en el store, sin serializar innecesariamente likes con comentarios.
4. Load More podía superar el offset máximo del backend. Se limita page/limit antes de enviar y se informa el límite de la vista.
5. Un 404 confirmado podía dejar posts/comentarios obsoletos en otras vistas. Se retiran sus referencias e invalidan solo las listas afectadas.
6. Vite podía saltar de puerto y preview usaba un origen distinto de CORS. Dev y preview usan 5173 con strictPort, sin ampliar CORS del backend.
7. El README aún decía que Express/MongoDB no eran necesarios. Se corrigieron arranque, configuración y alcance de las pruebas.
8. En enlaces directos a posts, el foco se intentaba mover antes de que existiera el encabezado. Ahora se enfoca al terminar la carga sin robar foco en actualizaciones de likes/contadores.

No se identificó un defecto concreto que requiriera modificar el backend.

## Endpoints consumidos

Base configurada únicamente mediante VITE_API_URL/apiConfig. El cliente devuelve el envelope completo; los servicios leen result.data. Los JWT nunca se guardan en URLs o logs.

| Módulo | Endpoints |
| --- | --- |
| Auth | POST /auth/register; POST /auth/login |
| Usuarios | GET /users/me; GET /users/:username; PATCH /users/me; PATCH /users/me/password |
| Posts | POST /posts; GET /posts; GET /posts/:id; DELETE /posts/:id; GET /users/:username/posts |
| Likes | PUT /posts/:id/like; DELETE /posts/:id/like |
| Comentarios | POST /posts/:id/comments; GET /posts/:id/comments; DELETE /posts/:id/comments/:commentId |
| Disponibilidad | GET /health (verificación de arranque) |

Son los 16 endpoints de aplicación y health. Las lecturas públicas usan JWT solo si existe una cuenta validada; los servicios de cuentas públicas fuerzan auth=false. Un 401 UNAUTHORIZED privado invalida la sesión; INVALID_CREDENTIALS e INVALID_CURRENT_PASSWORD no lo hacen. Los writes no se reintentan automáticamente.

## Configuración y seguridad

- Configuración local inspeccionada sin mostrar valores sensibles: VITE_API_URL válido, puerto de API coincidente y ambos orígenes 5173 permitidos.
- CORS de desarrollo: http://localhost:5173 y http://127.0.0.1:5173. Métodos GET/POST/PUT/PATCH/DELETE/OPTIONS; headers Authorization/Content-Type; RateLimit/RateLimit-Policy/Retry-After expuestos. Sin cookies, comodines ni cambios de producción.
- sessionStorage conserva únicamente el JWT; XSS podría leerlo. No hay refresh tokens, cookie HttpOnly ni revocación remota. Logout limpia la sesión/caché personalizado y aborta solicitudes; los datos públicos pueden volver a leerse como invitado.
- Texto y snippets se muestran como texto de React. No se ejecuta HTML/código enviado por usuarios. Author=null usa fallback sin permisos de autor; no se muestran datos privados en perfiles públicos.
- No hay imports de localData/previewPosts en los flujos activos. Los archivos históricos se conservaron sin usar mocks como fallback de red.
- La revisión de texto versionado/pendiente no detectó las credenciales locales ni claves privadas; no hay .env ni logs, bases, dist o node_modules versionados. No se añadieron dependencias ni cambió el lockfile.

## Evidencia de pruebas

| Nivel | Resultado | Alcance real |
| --- | --- | --- |
| Frontend npm test | 244 aprobadas; 12 nuevas frente a 232 | Unidad/DOM con fetch simulado |
| Frontend npm run test:integration | 12 aprobadas separadas | 11 etapas + contenedor, HTTP y datos reales desechables |
| Backend npm test | 636 aprobadas | Incluye MongoDB temporal, transacciones, concurrencia y rollback |
| Backend npm run test:integration | 8 aprobadas | Autenticación con MongoDB temporal; modo remoto deshabilitado |
| Frontend lint/build | Aprobados | Sin advertencias de lint; compilación de producción |
| API health y Vite | HTTP 200 | API, HTML, módulo transformado y fallback SPA en entorno aislado |
| git diff --check | Sin errores | Solo cambios frontend, incluidos los anteriores preservados |
| Navegador/console/Network visual | No ejecutado | Host de acceso no disponible |

La integración opcional vive en integration/mvp.integration.js, no en el conjunto unitario por defecto. Ejecutar npm ci en backend y frontend, luego npm run test:integration desde frontend. Inicia un MongoMemoryReplSet de un nodo y una base única cz_mvp_audit_<uuid>. Ignora .env y las URI de aplicación/testing; no usa coffeezone, test ni Atlas. Solo crea dos cuentas desechables y limpia HTTP, Vite, Mongoose y el proceso MongoDB al finalizar, incluso en fallo.

Las etapas HTTP comprueban registro A/B, Login A, restauración con /me, edición/username, contraseña anterior rechazada y JWT vigente, texto/código, feed/perfil paginados, Logout/lectura pública, Login B, perfil público A, like/unlike, comentario/borrado/counters, denegación de borrar post ajeno, reingreso A con clave nueva y borrado con cascada. Se verifican OPTIONS y rechazo de un Origin no autorizado. En este proceso de prueba se usa exclusivamente un Origin loopback efímero explícito, sin editar configuración de producción. No es failover multinodo ni E2E de navegador.

## Archivos de esta auditoría y estado final

Nuevos: src/utils/publicationPagination.js, integration/mvp.integration.js y docs/mvp-audit.md.

Ajustados: publicationsStore, PublicationList, PostCard, CommentForm, ThreadPage, vite.config.js, package.json (solo script de integración), eslint.config.js (scope Node del runner), test/publicationsApi.test.js, test/publicationsStore.test.js, test/authUi.test.js y README. Se preservaron todos los cambios anteriores de auth/perfil/contraseña/publicaciones; el backend y las credenciales locales permanecen intactos.

Limitaciones fuera del MVP: edición de posts/comentarios, adjuntos/GIFs, comentarios anidados o con likes, lista de replies por usuario, seguimiento/estadísticas, banner/location, recuperación de contraseña y Remember me. Los controles presentes se identifican como no disponibles o están deshabilitados. No hay actualizaciones en tiempo real; la paginación por offset puede moverse con cambios externos.

Dictamen: implementación y verificación automatizada/HTTP del MVP completas, aptas para revisión funcional. La entrega no debe describirse como visualmente aceptada ni completamente probada en navegador hasta ejecutar ese QA pendiente. Git queda en develop, con cambios frontend sin stage ni commits nuevos y sin push/merge.
