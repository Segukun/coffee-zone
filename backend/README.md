# Coffee Zone — Backend

Coffee Zone es una red social para desarrolladores y estudiantes de programación, con inspiración visual en X/Twitter y LinkedIn.

Esta rama (`backend`) incluye registro, login con JWT, consulta y edición de perfiles, creación/feed/consulta/eliminación de publicaciones, likes atómicos, comentarios con contadores y limpieza transaccionales, middleware de autenticación, health check, conexión a MongoDB, modelos `User`, `Post` y `Comment`, validaciones reutilizables y manejo global de errores.

## Stack y entorno común

- Node.js 24.x y npm, también utilizados en frontend.
- Express.js para HTTP, CORS con lista de orígenes autorizados y parser JSON con tamaño limitado.
- dotenv para cargar `.env` y nodemon para reiniciar el servidor durante el desarrollo.
- MongoDB y Mongoose para persistencia y ODM; el arranque conecta a MongoDB antes de escuchar solicitudes.
- bcrypt para hashes asíncronos de contraseñas y jsonwebtoken para JWT HS256.
- JavaScript con módulos ES (`import` / `export`), dos espacios de indentación, comillas simples y punto y coma.

`package.json` define las dependencias y `package-lock.json` fija sus versiones para instalaciones reproducibles. `npm test` combina mocks de almacenamiento y MongoDB temporal local para perfiles, sin credenciales reales. La integración adicional utiliza una base temporal aislada de MongoDB.

## Estructura

```text
backend/
├── src/
│   ├── config/
│   ├── controllers/
│   ├── services/
│   ├── models/
│   ├── routes/
│   ├── middlewares/
│   ├── utils/
│   ├── app.js
│   └── server.js
├── .env.example
├── test/
├── .gitignore
├── package.json
├── package-lock.json
└── README.md
```

Las carpetas vacías tienen un `.gitkeep` para que Git las conserve. Eliminarlo cuando se agregue el primer archivo real a esa carpeta.

## Arquitectura y responsabilidades

Flujo previsto de una solicitud:

```text
Route → Middleware → Controller → Service → Model → MongoDB
```

| Ubicación | Responsabilidad |
| --- | --- |
| `routes/` | Definir endpoints y asociarlos a middlewares y controllers. Sin lógica de negocio ni consultas a datos. |
| `middlewares/` | Interceptar solicitudes para autenticación y validaciones generales; centralizar manejo de errores. |
| `controllers/` | Recibir `request` y `response`, extraer parámetros, llamar a services y devolver respuestas HTTP. Evitar lógica de negocio compleja. |
| `services/` | Contener lógica de negocio, coordinar operaciones y utilizar models. No depender de `request` o `response` de Express. |
| `models/` | Definir schemas y Models de Mongoose, representar datos y permitir su acceso. |
| `config/` | Configuración general y conexión a MongoDB. |
| `utils/` | Funciones auxiliares reutilizables, con una responsabilidad clara. |
| `app.js` | Configurar Express, middlewares generales y registro de rutas. No iniciar el servidor. |
| `server.js` | Cargar dotenv, leer `PORT`, conectar a MongoDB e iniciar el servidor con `app.listen`. |

El orden en `app.js` es Helmet → CORS → límites de autenticación → validación de Content-Type → parser JSON → rutas → rutas no encontradas → errores globales. El health check confirma que el servidor HTTP responde y no comprueba la disponibilidad actual de la base de datos.

## Convenciones de nombres y código

- Carpetas, archivos, funciones, variables y código en inglés; documentación en español.
- Variables y funciones en `camelCase`: `createPost`, `getUserById`, `currentUser`, `postId`.
- Archivos por responsabilidad: `authController.js`, `authService.js`, `authRoutes.js`, `authMiddleware.js`.
- Models y sus archivos en `PascalCase`: `User` / `User.js`, `Post` / `Post.js`, `Comment` / `Comment.js`.
- Colecciones de MongoDB en minúsculas y plural: `users`, `posts`, `comments`.
- Un módulo con una responsabilidad clara. Dividir archivos cuando acumulen responsabilidades; priorizar código simple sobre abstracciones innecesarias.
- No acceder a models desde routes ni mover reglas de negocio a controllers.

## Contrato de la API

Todos los endpoints utilizarán el prefijo `/api`. Se registrará el prefijo en `app.js`; los routers definirán rutas relativas para evitar duplicarlo.

Endpoints públicos disponibles

| Método | Ruta | Resultado |
| --- | --- | --- |
| GET | `/api/health` | Estado del servidor, HTTP 200 |
| POST | `/api/auth/register` | Registro, HTTP 201 |
| POST | `/api/auth/login` | JWT y usuario, HTTP 200 |

Los endpoints `/api/users/me` utilizan el middleware de autenticación existente. La consulta por username es pública.

Rutas de publicaciones e interacciones disponibles; permisos y contratos en [Posts API](docs/posts-api.md) y [Comments API](docs/comments-api.md):

```text
GET    /api/posts
POST   /api/posts
GET    /api/posts/:id
DELETE /api/posts/:id
GET    /api/users/:username/posts
PUT    /api/posts/:id/like
DELETE /api/posts/:id/like
GET    /api/posts/:id/comments
POST   /api/posts/:id/comments
DELETE /api/posts/:id/comments/:commentId
```

Respuesta exitosa:

```json
{
  "data": {}
}
```

`data` contendrá un objeto o una lista según la operación. Los códigos HTTP deben reflejar el resultado (por ejemplo, `200` para lectura y `201` para creación).

Respuesta de error:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request data.",
    "details": [{ "field": "email", "message": "Invalid email address." }]
  }
}
```

`code` es consistente y `details` es opcional; cada detalle contiene únicamente `field` y `message`. Los mensajes públicos se escriben en inglés. No se envían credenciales ni detalles internos. Las eliminaciones de posts y comentarios devuelven 204 sin body; like/unlike devuelven 200 con su estado dentro de data. Antes de conectar una operación, respetar el contrato documentado de campos, permisos y errores.

## Variables de entorno

Si `.env` no existe, copiar `.env.example` a `.env` dentro de `backend/` y completar `MONGODB_URI` y `JWT_SECRET`. No sobrescribir el archivo existente. Mantener la URI legacy funcional del entorno local y la selección explícita de coffeezone.

```dotenv
PORT=3000
MONGODB_URI=
JWT_SECRET=
JWT_EXPIRES_IN=1d
BCRYPT_ROUNDS=12
CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
LOGIN_RATE_LIMIT_MAX=10
REGISTER_RATE_LIMIT_MAX=5
AUTH_RATE_LIMIT_WINDOW_MS=900000
JSON_BODY_LIMIT_BYTES=16384
TRUST_PROXY=false
```

| Variable | Uso |
| --- | --- |
| `PORT` | Puerto HTTP entero entre 1 y 65535. Por defecto `3000` cuando no está definido. Un valor vacío es inválido. |
| `MONGODB_URI` | URI legacy de conexión a MongoDB, sin modificar. `config/database.js` selecciona explícitamente la base `coffeezone` mediante la opción `dbName`; no utiliza la base `test` aunque sea el default de la URI. |
| `JWT_SECRET` | Secreto privado aleatorio de al menos 32 bytes. Se rechazan valores triviales repetidos y placeholders conocidos. Se valida antes del arranque y al firmar/verificar. |
| `JWT_EXPIRES_IN` | Expiración positiva con unidad `s`, `m`, `h` o `d`, por ejemplo `30m`, `24h` o `1d`. Por defecto `1d`. |
| `BCRYPT_ROUNDS` | Costo entero de 10 a 14. Por defecto 12. |

Nunca subir `.env`, variantes locales ni credenciales. `.gitignore` permite versionar únicamente `.env.example` entre estos archivos. Mantener el ejemplo actualizado y sin valores sensibles. `server.js` importa `config/environment.js`, que carga siempre `backend/.env` mediante una ruta absoluta, incluso si se invoca Node desde otro directorio. Las variables ya presentes en el proceso tienen prioridad y no se sobrescriben.

## Instalación y ejecución

Desde la raíz del checkout de la rama `backend`:

```sh
cd backend
npm ci
```

Crear `.env` copiando `.env.example` (en PowerShell: `Copy-Item .env.example .env`).

Iniciar el servidor en desarrollo:

```sh
npm run dev
```

El script de desarrollo usa nodemon para reiniciar ante cambios. Para iniciar sin nodemon:

```sh
npm start
```

Ambos comandos muestran `Coffee Zone API running on port 3000` con la configuración local después de conectar a `coffeezone`, verificar soporte de transacciones y esperar la inicialización de índices de `User`, `Post` y `Comment`. Se necesita una `MONGODB_URI` válida, replica set o mongos con sesiones y permisos sobre esa base e índices. Se preservan `users`, `posts`, `comments` y los índices compatibles; no se ejecutan migraciones ni se borran colecciones. Los usuarios de otra base no se trasladan automáticamente. Detener el proceso con `Ctrl+C` antes de ejecutar el otro comando en el mismo puerto.

Probar `GET http://localhost:3000/api/health` en el navegador o con `curl.exe http://localhost:3000/api/health` en PowerShell. Responde con HTTP `200` y:

```json
{
  "data": {
    "status": "ok",
    "message": "Coffee Zone API is running"
  }
}
```

## Seguridad básica del MVP

`config/security.js` valida la configuración crítica antes de conectar a MongoDB o abrir el puerto HTTP. Comprueba la URI con el parser del driver, puerto, secreto y expiración JWT, costo bcrypt, CORS, límites y proxies. El diagnóstico usa códigos seguros como `AUTH_CONFIG_ERROR`, `MONGODB_URI_INVALID` o `SECURITY_CONFIG_ERROR` y nunca imprime los valores rechazados. El valor de la URI legacy permanece en el archivo local de configuración.

### CORS

`CORS_ORIGINS` es una lista separada por comas de orígenes HTTP/HTTPS completos, por ejemplo `http://localhost:5173,https://coffee.example`. Cada origen debe tener únicamente esquema, host y puerto opcional. Rutas, query strings, credenciales, comodines y entradas vacías se rechazan. Los orígenes se normalizan mediante URL.

En desarrollo, si la variable no está definida, se permiten `http://localhost:5173` y `http://127.0.0.1:5173`. En `NODE_ENV=production` la lista explícita es obligatoria. Los orígenes ajenos reciben 403 JSON con `CORS_ORIGIN_DENIED`. Las solicitudes sin Origin se procesan normalmente. Los preflights permitidos reciben 204 y admiten `Authorization` y `Content-Type`. Se permiten GET, POST, PUT, PATCH, DELETE y OPTIONS y se exponen los headers de límites y reintento. La API utiliza Bearer JWT y mantiene las credenciales CORS desactivadas.

CORS controla qué respuestas puede leer JavaScript desde el navegador. Los clientes sin navegador pueden hacer solicitudes y deben pasar los mismos controles de autenticación y autorización.

### Límites de autenticación

`express-rate-limit` aplica contadores separados por IP para `POST /api/auth/login` y `POST /api/auth/register`. Por defecto son 10 y 5 solicitudes, respectivamente, en 15 minutos. El generador de claves de la biblioteca contempla IPv4 y agrupa IPv6 por subred /56. Todas las solicitudes cuentan, incluidos éxitos, credenciales incorrectas, validaciones fallidas, JSON malformado y Content-Type incorrecto. Los límites se ejecutan antes de parsear el body.

La respuesta al superar el límite es HTTP 429

```json
{"error":{"code":"RATE_LIMIT_EXCEEDED","message":"Too many requests. Please try again later."}}
```

Se devuelven `RateLimit`, `RateLimit-Policy` y, al bloquear, `Retry-After`. Los contadores son independientes entre Login y Register y no afectan al health check ni a las rutas de perfiles. OPTIONS no consume intentos.

| Variable | Valor predeterminado | Validación |
| --- | --- | --- |
| `LOGIN_RATE_LIMIT_MAX` | 10 | Entero positivo |
| `REGISTER_RATE_LIMIT_MAX` | 5 | Entero positivo |
| `AUTH_RATE_LIMIT_WINDOW_MS` | 900000 | Entero positivo hasta 2147483647 ms |
| `JSON_BODY_LIMIT_BYTES` | 16384 | Entero positivo hasta 1048576 bytes |
| `TRUST_PROXY` | false | `false` o lista de IP/CIDR explícitos |

El almacenamiento es en memoria por proceso y se reinicia al reiniciar el servidor. Un despliegue con varias instancias necesita un store compartido para coordinar los límites. Esa infraestructura queda para el despliegue público.

### Proxy y HTTP

Localmente `trust proxy` está desactivado, de modo que los headers de IP enviados por un cliente no determinan su identidad. Detrás de un proxy configurado para sobrescribir headers de IP, indicar únicamente las IP/CIDR reales de ese proxy en `TRUST_PROXY`, por ejemplo `127.0.0.1/32,::1/128` para un proxy del mismo equipo. Los valores `true`, cantidades de saltos y redes /0 se rechazan. Antes del despliegue se debe verificar que todas las rutas de red atraviesen los proxies declarados y que el cliente no pueda falsificar su dirección.

Helmet aplica headers de seguridad y elimina `X-Powered-By`. CSP está desactivada para esta API REST y CORP admite acceso cross-origin sujeto a CORS. Los payloads JSON tienen un máximo predeterminado de 16 KiB, suficiente para los campos actuales del MVP. Un body excesivo devuelve 413 JSON. Las solicitudes POST/PUT/PATCH con body exigen `Content-Type: application/json` y reciben 415 si usan otro formato. Un JSON malformado devuelve 400 sin mostrar el contenido original.

### Auditoría y límites de alcance

Las contraseñas siguen usando bcrypt asíncrono, la política compartida de 8 caracteres y 72 bytes y la protección de concurrencia al cambiarlas. JWT conserva HS256, verificación de firma y expiración, `sub` e identidad mínima en `request.user`. Los JWT existentes siguen válidos hasta expirar después de cambiar la contraseña. El secreto debe generarse con aleatoriedad criptográfica, como muestra el comando de generación de esta documentación. La longitud y el rechazo de placeholders no demuestran por sí solos que un valor sea aleatorio.

Los serializadores seleccionan campos explícitos y las actualizaciones del perfil rechazan propiedades adicionales y operadores. El perfil público excluye el email. Los errores internos mantienen mensajes genéricos y los logs registran únicamente metadatos operativos permitidos. `.env` está ignorado por Git y `.env.example` contiene únicamente configuración pública y espacios para los secretos.

La auditoría de dependencias de esta tarjeta encontró dos alertas moderadas en Nodemon/minimatch, usadas en desarrollo. La corrección sugerida por npm exige cambiar el rango declarado de Nodemon. Se mantienen documentadas y no se aplicó `npm audit fix --force`. Las dependencias de producción no presentan alertas en esa revisión. Para despliegue público se deberán revisar HTTPS, orígenes reales, proxies, store compartido de límites, gestión y rotación de secretos y monitoreo seguro. Revocación de sesiones y recuperación de contraseña corresponden a próximas mejoras.

## Documentación de la API de usuarios

El [contrato completo de los seis endpoints](docs/users-api.md) incluye headers, cuerpos, normalización, respuestas, errores, privacidad y límites de CORS, rate limiting y JWT. La [matriz de requisitos y pruebas](docs/users-api-test-matrix.md) relaciona cada punto de la tarjeta con casos ejecutables y sus resultados.

Flujo para el frontend: registro → login para obtener `data.token` → perfil propio con `Authorization: Bearer <token>` → actualización parcial del perfil → cambio de contraseña con la actual. Consultar perfiles públicos por username sin JWT. Los JWT anteriores al cambio de contraseña siguen vigentes hasta vencer; la respuesta del cambio no emite otro token. La documentación incluye solicitudes reproducibles en PowerShell con cuentas ficticias.

## Registro y login

La implementación sigue `authRoutes.js` → `authController.js` → `authService.js` → `User`. Las reglas HTTP de autenticación se componen en `utils/authValidation.js` con las funciones de `validationUtils.js`. `config/auth.js` valida la configuración al usarla y la validación de arranque también la comprueba antes de aceptar solicitudes. Los errores controlados se propagan mediante `AppError`.

Para registrar un usuario, enviar `POST /api/auth/register` con `Content-Type: application/json` y el siguiente cuerpo

```json
{
  "name": "Alex Morgan",
  "username": "alexcodes",
  "email": "alex@example.com",
  "password": "ExamplePassword123!"
}
```

Se aplican las siguientes reglas

- Nombre de 2 a 80 caracteres, recortando espacios exteriores.
- Username de 3 a 30 caracteres ASCII, con letras, números o `_`, normalizado a minúsculas y sin espacios exteriores.
- Email con formato básico, hasta 254 caracteres, normalizado a minúsculas y sin espacios exteriores.
- Password con al menos 8 caracteres Unicode y hasta 72 bytes UTF-8. Los espacios de la contraseña se conservan. Strings vacíos o compuestos solo por espacios se rechazan.
- Todos los campos deben ser strings. Los datos adicionales del cliente se ignoran.

bcrypt utiliza sus operaciones asíncronas. El límite de 72 bytes se comprueba antes del hash y de la comparación para evitar truncamientos. Los usuarios se guardan en `users` con `passwordHash`. El schema excluye ese campo de las consultas por defecto y el service construye explícitamente la representación pública.

Los índices únicos de email y username resuelven las carreras de registro y sus errores 11000 llegan al middleware global como HTTP 409. La consulta previa usa collation sin distinguir mayúsculas para detectar también documentos existentes con identificadores mixtos. Los nuevos registros siempre almacenan identificadores normalizados.

El registro devuelve HTTP 201 con el siguiente formato

```json
{
  "data": {
    "user": {
      "id": "507f1f77bcf86cd799439011",
      "name": "Alex Morgan",
      "username": "alexcodes",
      "email": "alex@example.com",
      "bio": "",
      "avatar": ""
    }
  }
}
```

El token se obtiene con `POST /api/auth/login`

```json
{
  "email": "alex@example.com",
  "password": "ExamplePassword123!"
}
```

El login normaliza el email, solicita explícitamente el hash y compara con bcrypt. Las contraseñas de usuarios existentes pueden tener menos de 8 caracteres si fueron creadas antes de las reglas actuales de registro. El límite de 72 bytes se aplica también al login. Para emails inexistentes se ejecuta una comparación con un hash ficticio generado en memoria. El error HTTP 401 es idéntico para ambas credenciales incorrectas

```json
{ "error": { "code": "INVALID_CREDENTIALS", "message": "Invalid email or password" } }
```

Con credenciales válidas se devuelve HTTP 200, `Cache-Control: no-store` y `{ "data": { "token": "JWT_TOKEN", "user": { ... } } }`. El objeto user tiene los mismos campos públicos que el registro. El JWT contiene únicamente `sub`, `iat` y `exp`, se firma con HS256 y utiliza la duración configurada. Una configuración de firma ausente o inválida genera HTTP 500 con el mensaje genérico del middleware global.

Para generar un secreto local se puede ejecutar el siguiente comando y guardar su salida en el archivo local de configuración

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

## Middleware JWT

`middlewares/authMiddleware.js` exige `Authorization: Bearer JWT_TOKEN`. Usa `jwt.verify()` restringido a HS256, exige un `sub` ObjectId válido y un `exp` entero, y comprueba que el usuario siga existiendo. Asigna únicamente `{ id }` a `request.user`.

Un header ausente o malformado, token inválido, expirado, con algoritmo o firma incorrectos, o usuario eliminado, devuelve HTTP 401 con `UNAUTHORIZED` y `Authentication required.`. Los errores inesperados de almacenamiento conservan el manejo global de errores.

Una futura ruta puede utilizarlo del siguiente modo, una vez que exista su controller

```js
import authMiddleware from '../middlewares/authMiddleware.js';

router.post('/', authMiddleware, createPost);
// createPost puede acceder a request.user.id.
```

## Perfiles de usuario

| Método | Endpoint | Autenticación | Resultado |
| --- | --- | --- | --- |
| GET | `/api/users/me` | Bearer JWT | Perfil propio con email y ambas fechas |
| GET | `/api/users/:username` | Público | Perfil público, con fecha de creación |
| PATCH | `/api/users/me` | Bearer JWT | Actualización parcial del perfil propio |

La ruta específica `/me` se registra primero. `me` queda reservado por el mínimo de tres caracteres del username, compartido entre registro, edición y consulta pública. Los parámetros username se recortan y normalizan a minúsculas. La búsqueda usa collation para encontrar también documentos antiguos con mayúsculas.

Las rutas protegidas obtienen la identidad exclusivamente de `request.user.id`. Un JWT de un usuario eliminado devuelve 401. Si el usuario desaparece después de autenticar y antes de la consulta o actualización, el service devuelve 404.

El perfil propio contiene `id`, `name`, `username`, `email`, `bio`, `avatar`, `createdAt` y `updatedAt`. La representación pública contiene únicamente `id`, `name`, `username`, `bio`, `avatar` y `createdAt`. `userSerialization.js` selecciona explícitamente cada propiedad y comparte la representación de cuenta con los endpoints de autenticación. Sus respuestas existentes conservan sus campos.

Ejemplo de edición parcial

```http
PATCH /api/users/me
Authorization: Bearer JWT_TOKEN
Content-Type: application/json

{"name":"Alex Morgan","username":"alexdev","bio":"Software developer","avatar":"https://example.com/avatar.png"}
```

Reglas de los campos editables

- `name` debe ser string de 2 a 80 caracteres después de recortar espacios.
- `username` debe contener entre 3 y 30 letras ASCII, números o `_`. Se guarda en minúsculas.
- `bio` admite hasta 500 caracteres y una cadena vacía para borrar la descripción.
- `avatar` admite hasta 2048 caracteres, una URL absoluta HTTP/HTTPS sin credenciales incrustadas, o una cadena vacía para borrarlo. El servidor almacena la referencia URL.

Todos los campos deben ser strings. Se recortan espacios exteriores. El cuerpo debe contener al menos un campo editable. Cualquier campo adicional, incluido `id`, `_id`, `email`, `passwordHash`, fechas, roles u operadores MongoDB, provoca 400 y se rechaza toda la actualización.

La actualización usa un `$set` construido con campos permitidos y un filtro basado en la identidad autenticada. Los campos omitidos conservan sus valores, incluso ante ediciones concurrentes de campos diferentes. Mongoose actualiza `updatedAt` y conserva `createdAt`.

La respuesta HTTP 200 de consulta propia o edición tiene este formato

```json
{
  "data": {
    "user": {
      "id": "507f1f77bcf86cd799439011",
      "name": "Alex Morgan",
      "username": "alexdev",
      "email": "alex@example.com",
      "bio": "Software developer",
      "avatar": "https://example.com/avatar.png",
      "createdAt": "2026-11-17T12:00:00.000Z",
      "updatedAt": "2026-11-17T13:00:00.000Z"
    }
  }
}
```

La respuesta de `GET /api/users/alexdev` usa el mismo envoltorio `data.user` con los campos públicos indicados arriba. Las respuestas propias llevan `Cache-Control: no-store`.

Los errores siguen el formato global. Datos inválidos generan 400 `VALIDATION_ERROR`, autenticación inválida 401 `UNAUTHORIZED`, perfiles ausentes 404 `USER_NOT_FOUND` y usernames ocupados 409 `DUPLICATE_KEY`. Una comprobación previa excluye al propio usuario, permitiendo conservar su username. El índice único sigue resolviendo conflictos concurrentes. Los errores inesperados generan 500 con mensaje genérico.

`test/profiles.test.js` prueba las tres rutas con un MongoDB local temporal, separado de Atlas y de los usuarios reales. Comprueba protección de identidad, privacidad, tipos, límites, campos prohibidos, actualizaciones parciales, timestamps y carreras contra el índice único. `npm test` incluye estas pruebas y la regresión de autenticación. Su primera ejecución puede descargar el binario oficial mediante la dependencia de desarrollo ya existente `mongodb-memory-server`.

La eliminación de cuentas queda pendiente. Antes de implementar `DELETE /api/users/me` se debe definir el tratamiento de publicaciones, comentarios, likes y referencias al usuario en otras colecciones. Las políticas de eliminación de documentos relacionados se definirán en esa tarjeta.

## Cambio de contraseña

`PATCH /api/users/me/password` requiere `Authorization: Bearer JWT_TOKEN` y usa exclusivamente `request.user.id`. El body admite exactamente `currentPassword` y `newPassword`, ambos strings presentes y con contenido. Los campos adicionales y operadores MongoDB generan HTTP 400.

```http
PATCH /api/users/me/password
Authorization: Bearer JWT_TOKEN
Content-Type: application/json

{"currentPassword":"CurrentPassword123!","newPassword":"NewPassword456!"}
```

El service verifica la contraseña actual mediante `bcrypt.compare()`. Una contraseña incorrecta genera HTTP 401 con `INVALID_CURRENT_PASSWORD` y `Current password is incorrect`. Después aplica a la nueva contraseña la política compartida con Sign Up, de al menos 8 caracteres Unicode y máximo 72 bytes UTF-8, y comprueba con bcrypt que sea diferente de la anterior. Los espacios y las mayúsculas se conservan exactamente. La contraseña actual también respeta el máximo de bytes para evitar truncamientos, pero admite contraseñas antiguas menores de ocho caracteres.

El hash nuevo se genera de forma asíncrona con el mismo `getBcryptRounds()` del registro, por defecto `BCRYPT_ROUNDS=12`. La actualización filtra por `_id` y por el hash que se verificó. Si otra solicitud cambia ese hash primero, la actualización no coincide y devuelve HTTP 409 `PASSWORD_UPDATE_CONFLICT`. El cliente deberá volver a intentar la operación con la contraseña actualizada.

Se actualiza únicamente `passwordHash`, además de `updatedAt` gestionado por Mongoose. El perfil y `createdAt` se conservan. La respuesta HTTP 200 lleva `Cache-Control: no-store` y el siguiente contenido

```json
{"data":{"message":"Password updated successfully"}}
```

Datos inválidos o contraseña nueva igual a la actual generan 400 `VALIDATION_ERROR`. El middleware JWT conserva su respuesta 401 para tokens inválidos o usuarios eliminados. Si el usuario desaparece después de autenticar, el service devuelve 404 `USER_NOT_FOUND`. Los errores inesperados se procesan como 500 con mensaje genérico mediante el middleware global.

Los JWT ya emitidos siguen siendo válidos hasta su vencimiento. Cambiar la contraseña no cierra las sesiones que ya tengan tokens válidos. La respuesta de cambio no emite otro token. La revocación de sesiones queda para una mejora futura.

`test/passwordChange.test.js` ejecuta los casos de autenticación, validación, privacidad, Login posterior, timestamps y actualizaciones concurrentes contra MongoDB temporal local. Forma parte de `npm test` y utiliza únicamente usuarios ficticios de ese proceso temporal.

## Publicaciones

El [contrato de publicaciones](docs/posts-api.md) documenta modelo, índices, selección de `coffeezone`, límites y adaptación futura del frontend. Implementa `POST /api/posts`, `GET /api/posts`, `GET /api/posts/:id`, `DELETE /api/posts/:id` y `GET /api/users/:username/posts`.

Los writes requieren JWT; eliminar exige propiedad en el filtro de MongoDB. Las lecturas admiten invitados, pero rechazan todo Authorization inválido suministrado. El feed usa page/limit acotados, orden createdAt/_id descendente y una consulta de autores por lote. Se conserva codeSnippet como string y language separado. No hay adjuntos ni edición remota de posts.

Los likes utilizan `PUT/DELETE /api/posts/:id/like` con `$addToSet`/`$pull`, idempotencia y el estado devuelto por la mutación, sin publicar el array de usuarios. [Comments API](docs/comments-api.md) describe POST/GET `/api/posts/:id/comments` y DELETE `/api/posts/:id/comments/:commentId`, límite de 500 caracteres, permisos exclusivos del autor, paginación ascendente y contadores transaccionales. Borrar un post limpia también sus comentarios en la misma transacción. No hay respuestas anidadas, edición, adjuntos ni likes de comentarios.

`npm test` incluye la regresión de posts y las pruebas de interacciones con replica sets locales únicos `coffee_zone_posts_test_<uuid>` / `coffee_zone_interactions_test_<uuid>`, además de un standalone aislado que verifica rechazo sin fallback. Se probaron rollback, reintentos y contención reales mediante fallos de servidor en el mongod temporal; los fixtures no utilizan Atlas ni su base `test`. Resultado actual: 636 pruebas principales y 8 de integración de autenticación aprobadas. Los documentos enlazados distinguen mocks, MongoDB real y las limitaciones del replica set de un nodo.

## Auditoría final e integración con frontend

La [matriz de publicaciones, likes y comentarios](docs/posts-api-test-matrix.md) contiene los **16 endpoints de aplicación más health**, modelos/índices, resultados y estado de las nueve tarjetas. Se agregó un solo flujo HTTP a la suite real existente: registro/login A/B, perfiles y contraseña, posts, likes, comentarios, permisos, cascada, rollback y carrera creación/borrado. No se alteraron los contratos ni se reemplazaron pruebas reales por mocks.

La [guía para Juliana](docs/frontend-integration.md) revisa los exports reales de apiClient/authApi/usersApi, configuración de VITE_API_URL y proveedor JWT, ejemplos futuros de postsApi/commentsApi, errores/cancelación y diferencias de DTO. Conserva codeSnippet como string, language separado, likedByMe/likesCount/commentsCount y avatar. No se crearon archivos ni se conectaron pantallas dentro de frontend.

El arranque real con la configuración local y GET `/api/health` devolvieron éxito. Se verificaron preflights PUT/DELETE para http://localhost:5173 y http://127.0.0.1:5173, sin registros de prueba en Atlas. `npm ls` y el lockfile son consistentes. La auditoría actual de producción reporta cero vulnerabilidades; permanecen dos moderadas de desarrollo (Nodemon/minimatch), ya documentadas, sin aplicar audit fix --force. El backend cumple los criterios definidos del MVP; la integración de pantallas y su verificación en navegador continúan pendientes, y no se afirma failover multinodo.

## Diagnóstico seguro del arranque

Si falla el inicio, `utils/startupDiagnostics.js` registra la etapa (`database` o `http`), tipo, código, categoría y una orientación estática en inglés. También extrae códigos seguros de errores anidados de selección de servidores. Nunca registra el mensaje original, stack, hostname, URI, credenciales ni la topología completa. Los nombres y códigos de texto se filtran mediante listas permitidas; los desconocidos se muestran como `UnknownError` / `UNKNOWN`.

Por ejemplo, `DNS_ERROR` + `ECONNREFUSED` + `querySrv` indica un rechazo de la consulta DNS antes de conectar y autenticar. Revisar el resolvedor de la interfaz de red activa, el DNS proporcionado por VPN/router y las reglas que afectan consultas SRV/TXT. Una prueba con otro resolvedor permite distinguir ese problema de credenciales o configuración de Atlas. La aplicación no cambia los DNS del equipo ni incorpora un resolvedor público automáticamente.

Otras categorías distinguen configuración ausente o URI inválida, autenticación, permisos, TLS, red, selección de servidores y puerto ocupado. `TRANSACTION_SUPPORT_ERROR` / `MONGODB_TRANSACTIONS_UNSUPPORTED` indica que debe usarse un replica set o mongos con sesiones; no se cambia retryWrites ni se continúa sin transacciones. Son orientaciones de diagnóstico; por ejemplo, un timeout no demuestra por sí solo que la IP esté fuera de la lista de Atlas. La conexión a MongoDB sigue siendo obligatoria antes de abrir el puerto HTTP y se mantiene la validación TLS.

## Validaciones y manejo de errores

`src/utils/AppError.js` representa un error controlado. Controllers y services pueden lanzarlo sin construir respuestas HTTP:

```js
import AppError from '../utils/AppError.js';

throw new AppError('Resource not found.', 404, 'RESOURCE_NOT_FOUND');
```

El constructor recibe `(message, statusCode, code, details)`. Acepta códigos de error enteros entre 400 y 599. El mensaje y los detalles de errores controlados deben ser texto público escrito por el desarrollador: nunca interpolar contraseñas, tokens, documentos ni valores recibidos.

Express 5 propaga automáticamente los errores de handlers `async` y promesas **retornadas**. No se necesita un wrapper asíncrono. Los callbacks deben enviar sus errores mediante `next(error)`; los services solo lanzan errores y no dependen de Express. Registrar las nuevas rutas **antes** de los dos middlewares finales.

| Caso | HTTP | Código de respuesta |
| --- | --- | --- |
| `AppError` controlado de cliente | 400–499 | Código indicado; por defecto `APP_ERROR` |
| JSON malformado | 400 | `INVALID_JSON` |
| Mongoose `ValidationError` | 400 | `VALIDATION_ERROR` |
| Mongoose `CastError` | 400 | `INVALID_VALUE` |
| MongoDB código 11000 | 409 | `DUPLICATE_KEY` |
| Endpoint inexistente | 404 | `NOT_FOUND` |
| Otro error con `statusCode` o `status` válido | Se conserva, p. ej. 401, 403, 413, 415, 422 o 429 | `HTTP_ERROR` para 4xx |
| Error inesperado o código inválido | 500 | `INTERNAL_SERVER_ERROR` |
| Cualquier error 5xx | Se conserva, p. ej. 503 | `INTERNAL_SERVER_ERROR` |

`errorMiddleware.js` no devuelve mensajes crudos de Mongoose, valores rechazados, documentos ni stacks. En validaciones solo devuelve nombres de campos con formato seguro y mensajes genéricos. En índices duplicados informa únicamente los nombres públicos `email`, `username` y `_id`; otros índices reciben el mismo 409 sin detalles. Ampliar esa lista explícita cuando otro campo público lo requiera.

Todos los errores 5xx, incluso los creados con `AppError`, usan un mensaje genérico y omiten detalles. El log HTTP registra solo método y código de estado, sin URL, query, body, mensaje original ni stack. El diagnóstico de arranque descrito arriba se limita a la consola del servidor y no se envía al cliente. Si la respuesta ya comenzó, el middleware delega en `next(error)` para evitar escribir dos respuestas.

Las funciones de `src/utils/validationUtils.js` no modifican los datos ni dependen de rutas:

| Función | Uso |
| --- | --- |
| `isRequired(value)` | Rechaza `null`, `undefined` y strings vacíos o con espacios. `0` y `false` son valores presentes; no valida su tipo. |
| `isNonEmptyString(value)` | Exige un string con contenido. |
| `isType(value, type)` | Tipos `string`, `number` finito, `boolean`, `array` u `object` plano. Un tipo no soportado es un error de programación. |
| `isEmail(value)` | Formato básico, sin espacios; no verifica que la cuenta exista. |
| `isObjectId(value)` | String hexadecimal de exactamente 24 caracteres; no verifica que el recurso exista. |
| `hasLength(value, { min, max })` | Límites inclusivos elegidos por el caller para strings o arrays, sin políticas predefinidas. Usa `.length` sin recortar espacios; límites inválidos generan `RangeError`. |
| `validateRequiredFields(data, fields)` | Devuelve una lista `{ field, message }`, o `[]` si los campos propios requeridos están presentes. Rechaza bodies que no sean objetos planos. |

Ejemplo para un futuro controller, sin registrar un endpoint nuevo:

```js
import AppError from '../utils/AppError.js';
import { isEmail, validateRequiredFields } from '../utils/validationUtils.js';

const details = validateRequiredFields(request.body, ['email']);
if (details.length === 0 && !isEmail(request.body.email)) {
  details.push({ field: 'email', message: 'Invalid email address.' });
}
if (details.length > 0) {
  throw new AppError('Invalid request data.', 400, 'VALIDATION_ERROR', details);
}
```

Las utilidades generales mantienen su independencia de las rutas. Las reglas de registro y login se encuentran en `authValidation.js`.

## Pruebas

```sh
npm test
```

Se utiliza `node:test`, `assert` y `fetch` de Node 24. `register.test.js`, `login.test.js` y `authMiddleware.test.js` verifican cada tarjeta por separado con mocks de consultas. bcrypt y JWT ejecutan sus operaciones reales. La suite incluye las regresiones de errores, validaciones, arranque y seguridad, además de pruebas HTTP de perfiles y contraseñas con MongoDB temporal. Los tests HTTP utilizan puertos locales temporales.

`npm test` también incluye `test/usersApi.integration.test.js`: recorre los seis endpoints, comprueba el almacenamiento real, los registros rechazados, el rechazo de JWT en cada ruta protegida y el aislamiento entre dos cuentas mediante snapshots completos de MongoDB. Esta suite inicia siempre su propio MongoDB local, ignora `MONGODB_URI` y `MONGODB_TEST_URI`, no carga `.env` y detiene sus procesos al finalizar. Para ejecutar solo esos casos:

```sh
npm test -- --test-reporter=spec test/usersApi.integration.test.js
```

Las pruebas adicionales de carreras de registro contra índices reales se ejecutan por separado:

```sh
npm run test:integration
```

Por defecto utiliza `mongodb-memory-server`, una dependencia de desarrollo que inicia un proceso MongoDB temporal local con el binario oficial. La primera instalación o ejecución descarga ese binario y requiere acceso a Internet. El proceso se detiene al finalizar. Mantener `MONGODB_TEST_URI` sin definir para usar únicamente el MongoDB temporal local. El modo remoto opcional debe apuntar exclusivamente a un servidor y una cuenta de testing; nunca usar producción ni cuentas reales.

El script crea una base nueva `coffee_zone_auth_test_<uuid>` con `dbName`, espera sus índices únicos y comprueba registro, hashes, duplicados, una carrera real de índices, login, JWT, documentos antiguos y usuario eliminado. Crea únicamente usuarios ficticios en esa base y elimina esa misma base al finalizar, comprobando el nombre antes de eliminarla. La cuenta de testing remota debe tener permisos para crear y eliminar la base temporal. La suite normal combina mocks y MongoDB temporal local y no carga el archivo local de credenciales.

## Cómo agregar una nueva funcionalidad

Ejemplo conceptual para publicaciones, a realizar en una tarea posterior:

1. Acordar el contrato HTTP con frontend y crear o actualizar el model `Post` en `models/Post.js`.
2. Crear `services/postService.js` con las reglas de negocio y operaciones sobre el model.
3. Crear `controllers/postController.js` para extraer parámetros, invocar el service y responder con el formato acordado.
4. Crear `routes/postRoutes.js` para asociar métodos y rutas relativas a sus controllers.
5. Registrar las rutas bajo `/api/posts` en `app.js`.
6. Agregar y conectar middlewares de validación o autenticación si corresponde.

Trabajar los cambios de `backend/` en la rama `backend`. Mantener responsabilidades separadas, actualizar este README y `.env.example` si cambia el contrato o la configuración, y agregar verificaciones relevantes cuando exista comportamiento. Si se agrega una dependencia, actualizar también `package-lock.json`; no subir `node_modules/` ni secretos.
