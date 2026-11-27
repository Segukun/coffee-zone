# API de autenticación y usuarios

Contrato contrastado con routes, controllers, services, validadores y serializadores del backend. Los ejemplos utilizan cuentas ficticias y mensajes públicos en inglés. Base local: `http://localhost:3000/api`.

| Método | Ruta | Autenticación | Éxito |
| --- | --- | --- | --- |
| POST | `/auth/register` | Pública | 201, `data.user` |
| POST | `/auth/login` | Pública | 200, `data.token` y `data.user` |
| GET | `/users/me` | Bearer JWT | 200, perfil propio en `data.user` |
| GET | `/users/:username` | Pública | 200, perfil público en `data.user` |
| PATCH | `/users/me` | Bearer JWT | 200, perfil propio actualizado |
| PATCH | `/users/me/password` | Bearer JWT | 200, confirmación en `data.message` |

`GET /users/:username/posts` pertenece a [Posts API](posts-api.md). El inventario completo de 16 endpoints más health está en la [matriz y auditoría final](posts-api-test-matrix.md).

## Convenciones HTTP y privacidad

Para bodies usar `Content-Type: application/json`; `Accept: application/json` es opcional y el cliente HTTP existente lo agrega. GET no necesita body ni Content-Type. En los tres endpoints protegidos:

```http
Authorization: Bearer <token devuelto por login>
```

Estos seis endpoints no definen query parameters. IDs o usernames enviados en query no cambian la cuenta autenticada. No hay rutas de edición de perfil/contraseña por un ID ajeno. El servicio usa exclusivamente el subject validado del JWT para operaciones propias.

Éxitos usan `{ "data": ... }`; errores usan `{ "error": { "code", "message", "details"? } }`. `details` es opcional y contiene solo field/message públicos. Los writes rechazados no guardan la parte válida de un body inválido. El cliente HTTP devuelve el JSON completo, sin extraer data automáticamente.

| Proyección | Campos exactos |
| --- | --- |
| Cuenta en registro/login | id, name, username, email, bio, avatar |
| Perfil propio | Los anteriores más createdAt y updatedAt |
| Perfil público | id, name, username, bio, avatar, createdAt |

Las fechas se serializan como strings ISO; documentos antiguos sin timestamps pueden omitir esas propiedades. Nunca se envían contraseñas, passwordHash, `_id`, `__v`, secretos JWT, URI, stacks o errores crudos de MongoDB. `id` es la representación pública del identificador. El email se devuelve solo al registrar/autenticar la cuenta y en su perfil propio. Solo login devuelve un JWT.

Login y respuestas exitosas de perfil propio/contraseña llevan `Cache-Control: no-store`.

## POST /api/auth/register

Crear una cuenta. Pública; header Content-Type JSON. Sin parámetros de ruta/query.

```json
{"name":"Alex Morgan","username":"alexcodes","email":"alex@example.com","password":"ExamplePassword123!"}
```

| Campo | Obligatorio | Regla y normalización |
| --- | --- | --- |
| name | Sí | String no vacío; trim exterior; 2–80 unidades UTF-16 después del trim. |
| username | Sí | String; trim/minúsculas; 3–30 letras ASCII, números o `_`; único. `me` no cumple el mínimo. |
| email | Sí | String; trim/minúsculas; formato básico sin espacios `local@domain.suffix`, hasta 254 unidades UTF-16; único. No verifica propiedad ni entregabilidad. |
| password | Sí | String no vacío ni compuesto solo por espacios; al menos 8 puntos de código Unicode y máximo 72 bytes UTF-8. Conserva espacios y mayúsculas exactamente. |

Los campos adicionales se ignoran; no pueden asignar IDs, roles ni passwordHash. Bio/avatar comienzan como `""`. El servicio guarda únicamente un hash bcrypt; los índices únicos resuelven carreras. La búsqueda previa usa collation sin distinguir mayúsculas para usuarios antiguos, además de normalizar los registros nuevos.

201, sin JWT ni timestamps:

```json
{
  "data": {
    "user": {
      "id":"507f1f77bcf86cd799439011",
      "name":"Alex Morgan",
      "username":"alexcodes",
      "email":"alex@example.com",
      "bio":"",
      "avatar":""
    }
  }
}
```

Errores: 400 VALIDATION_ERROR por campos faltantes, vacíos, tipo/formato/límites; 409 DUPLICATE_KEY por email/username ocupado. También aplican errores globales de parser, CORS, tamaño, media type, rate limiting y servidor.

```json
{"error":{"code":"DUPLICATE_KEY","message":"Email or username is already in use."}}
```

Una carrera contra un índice único puede devolver el mismo code con `A record with these details already exists.` y un detalle público del campo, sin su valor. No depender de un único mensaje de duplicado.

## POST /api/auth/login

Autenticar y obtener un JWT. Pública; Content-Type JSON; sin parámetros de ruta/query.

```json
{"email":"alex@example.com","password":"ExamplePassword123!"}
```

Ambos campos son strings obligatorios no vacíos. Email tiene la misma normalización, formato y máximo del registro. Password conserva sus caracteres y tiene máximo de 72 bytes; admite contraseñas antiguas menores de 8 caracteres, sin imponerles el mínimo actual de registro. Se ignoran campos adicionales.

200: `{ "data": { "token": "<JWT real devuelto por el servidor>", "user": <cuenta> } }`. La cuenta contiene exactamente los seis campos mostrados en registro. El token HS256 contiene solo sub (ID), iat y exp, con duración `JWT_EXPIRES_IN`, default `1d`. No contiene email ni perfil. Para utilizarlo, enviar el valor real mediante Bearer, nunca el placeholder del ejemplo.

```json
{
  "data": {
    "token":"<JWT real devuelto por login>",
    "user": {
      "id":"507f1f77bcf86cd799439011",
      "name":"Alex Morgan",
      "username":"alexcodes",
      "email":"alex@example.com",
      "bio":"",
      "avatar":""
    }
  }
}
```

Errores: 400 VALIDATION_ERROR por input inválido; 401 INVALID_CREDENTIALS tanto para contraseña incorrecta como email inexistente; errores globales. Ambas credenciales fallidas devuelven exactamente:

```json
{"error":{"code":"INVALID_CREDENTIALS","message":"Invalid email or password"}}
```

Se compara un hash ficticio en memoria cuando el email no existe. Una configuración de firma inválida conserva el 500 genérico del middleware global.

## GET /api/users/me

Consulta privada. Requiere Bearer; sin body, variables de ruta ni query. No se redirige a otra cuenta por identificadores del cliente.

200, perfil propio:

```json
{
  "data": {
    "user": {
      "id":"507f1f77bcf86cd799439011",
      "name":"Alex Morgan",
      "username":"alexcodes",
      "email":"alex@example.com",
      "bio":"Software developer",
      "avatar":"https://example.com/avatar.png",
      "createdAt":"2026-11-27T12:00:00.000Z",
      "updatedAt":"2026-11-27T13:00:00.000Z"
    }
  }
}
```

Errores: 401 UNAUTHORIZED; 404 USER_NOT_FOUND si el usuario desaparece después de autenticar (`Profile not found.`); errores globales CORS/servidor. Si ya había sido eliminado antes de validar el JWT, se devuelve 401.

## GET /api/users/:username

Consulta pública, sin headers obligatorios ni body. Username requerido en la ruta; aplicar encodeURIComponent al construirla. Se recorta y normaliza a minúsculas, valida 3–30 caracteres ASCII alfanuméricos/`_` y busca con collation compatible con documentos antiguos. No define query.

Ejemplo: `GET /api/users/ALEXCODES`. 200:

```json
{
  "data": {
    "user": {
      "id":"507f1f77bcf86cd799439011",
      "name":"Alex Morgan",
      "username":"alexcodes",
      "bio":"Software developer",
      "avatar":"https://example.com/avatar.png",
      "createdAt":"2026-11-27T12:00:00.000Z"
    }
  }
}
```

Email y updatedAt no aparecen. Un Authorization opcional no transforma esta proyección en privada: este endpoint de usuarios no aplica el middleware JWT opcional de posts. `/me`, incluido `/ME`, es la ruta privada registrada antes que el parámetro.

Errores: 400 VALIDATION_ERROR por username inválido; 404 USER_NOT_FOUND (`Profile not found.`) para username válido inexistente; CORS/servidor.

```json
{"error":{"code":"VALIDATION_ERROR","message":"Invalid username.","details":[{"field":"username","message":"Username must contain 3 to 30 letters, numbers, or underscores."}]}}
```

## PATCH /api/users/me

Actualización parcial propia. Requiere Bearer y Content-Type JSON. Sin parámetros de ruta/query. Al menos un campo editable:

```json
{"name":"Alex Morgan","username":"alexdev","bio":"Software developer","avatar":"https://example.com/avatar.png"}
```

| Campo opcional | Reglas |
| --- | --- |
| name | String, trim; 2–80 unidades UTF-16. |
| username | String, trim/minúsculas; 3–30 ASCII alfanuméricos o `_`; único excluyendo al propio usuario. Puede conservar el username actual. |
| bio | String, trim; hasta 500 unidades UTF-16; `""` lo borra. |
| avatar | String, trim; URL absoluta HTTP/HTTPS con hostname, sin credenciales incrustadas ni espacios; hasta 2048 unidades UTF-16; `""` la borra. Es una referencia URL, no un archivo. |

Se rechazan objeto vacío, array, null, tipos incorrectos y cualquier campo adicional: id, `_id`, userId, email, contraseñas, fechas, roles u operadores MongoDB. A diferencia de registro/login, los extras invalidan el body completo. Los campos omitidos se conservan. Se usa un `$set` construido explícitamente y el ID del JWT.

200: `{ "data": { "user": <perfil propio completo mostrado en GET /me> } }`, incluyendo email y ambas fechas. Conserva createdAt y actualiza updatedAt.

Errores: 400 VALIDATION_ERROR; 401 UNAUTHORIZED; 404 USER_NOT_FOUND si desaparece tras autenticar; 409 DUPLICATE_KEY por username ocupado, incluida carrera real de índice; errores globales.

```json
{"error":{"code":"DUPLICATE_KEY","message":"Username is already in use."}}
```

```json
{"error":{"code":"VALIDATION_ERROR","message":"Provide only editable profile fields: name, username, bio, avatar."}}
```

## PATCH /api/users/me/password

Cambio propio de contraseña. Requiere Bearer y Content-Type JSON. Sin parámetros de ruta/query; body con exactamente estos campos:

```json
{"currentPassword":"ExamplePassword123!","newPassword":"ReplacementPassword456!"}
```

Ambos son strings obligatorios no vacíos. No admite confirmPassword ni identificadores adicionales. CurrentPassword conserva espacios/case, permite claves antiguas cortas y exige máximo de 72 bytes UTF-8. NewPassword conserva sus caracteres, exige mínimo de 8 puntos de código Unicode, máximo de 72 bytes UTF-8 y ser diferente de la actual.

Después de validar campos/tipos/extras, se verifica la contraseña actual antes de comprobar longitud/diferencia de la nueva. Se genera un hash bcrypt y actualiza con filtro por ID y hash anterior, evitando sobrescribir un cambio concurrente.

200:

```json
{"data":{"message":"Password updated successfully"}}
```

Solo cambian passwordHash y updatedAt; no retorna perfil, contraseña, hash ni nuevo token. La contraseña anterior deja de servir para login. **Los JWT anteriores siguen vigentes hasta expirar**, mientras la cuenta exista y el secreto siga siendo válido; no hay revocación ni refresh tokens.

Errores: 400 VALIDATION_ERROR por campos/política/clave igual; 401 UNAUTHORIZED por JWT; 401 INVALID_CURRENT_PASSWORD; 404 USER_NOT_FOUND (`User not found.`) si desaparece tras autenticar; 409 PASSWORD_UPDATE_CONFLICT cuando cambió el hash entre verificación y update; errores globales.

```json
{"error":{"code":"INVALID_CURRENT_PASSWORD","message":"Current password is incorrect"}}
```

```json
{"error":{"code":"VALIDATION_ERROR","message":"New password must differ from the current password."}}
```

```json
{"error":{"code":"PASSWORD_UPDATE_CONFLICT","message":"Password changed during this request. Please retry."}}
```

## Errores comunes y orden de middleware

| HTTP | Code | Caso / mensaje |
| --- | --- | --- |
| 400 | INVALID_JSON | JSON mal formado o raíz no admitida por el parser, como null: `Request body must contain valid JSON.` |
| 400 | VALIDATION_ERROR | Reglas de campos; details puede faltar. |
| 400 | INVALID_VALUE | Cast de Mongoose: `Invalid request data.` |
| 401 | UNAUTHORIZED | Bearer ausente/mal formado, JWT inválido/vencido/firma/algoritmo/claims incorrectos o usuario eliminado: `Authentication required.` |
| 403 | CORS_ORIGIN_DENIED | `Origin is not allowed.` |
| 404 | NOT_FOUND | Método/ruta no implementados: `Endpoint not found.` |
| 409 | DUPLICATE_KEY | Conflicto de unicidad, con mensajes según precheck o índice. |
| 413 | HTTP_ERROR | `Payload Too Large`. |
| 415 | UNSUPPORTED_MEDIA_TYPE | Body POST/PATCH no JSON: `Content-Type must be application/json.` |
| 429 | RATE_LIMIT_EXCEEDED | `Too many requests. Please try again later.` |
| 500 | INTERNAL_SERVER_ERROR | `An unexpected server error occurred.` |

CORS, rate limiting y parser se ejecutan antes del controller. Un JSON inválido puede devolver 400 antes de comprobar JWT, y un login con contador agotado devuelve 429 antes de validar credenciales. No asumir que todo 401 implica cerrar sesión: login y contraseña actual tienen códigos propios.

## Límites y flujo de frontend

Registro → login → guardar token según la futura política de sesión → GET /me → PATCH de campos editados → cambio de contraseña. Usar GET /:username para vistas públicas. Ejemplos listos para consumir los exports actuales: [guía de integración](frontend-integration.md).

| Configuración | Valor por defecto / efecto |
| --- | --- |
| JWT_EXPIRES_IN | 1d; entero positivo con s/m/h/d; vencido requiere login. |
| REGISTER_RATE_LIMIT_MAX | 5 intentos por IP por ventana. |
| LOGIN_RATE_LIMIT_MAX | 10 intentos, contador independiente. |
| AUTH_RATE_LIMIT_WINDOW_MS | 900000 (15 minutos); cuentan éxitos, validaciones fallidas, JSON/media type incorrectos y credenciales inválidas. |
| Headers de límites | RateLimit, RateLimit-Policy y Retry-After en 429, expuestos por CORS. |
| Store de límites | Memoria por proceso; reiniciar resetea contadores. Un store compartido para varios procesos queda fuera de este MVP. |
| JSON_BODY_LIMIT_BYTES | 16384; rango configurable 1–1048576. |
| CORS_ORIGINS | Desarrollo: http://localhost:5173 y http://127.0.0.1:5173. Producción exige lista explícita. Origin no permitido/null devuelve 403; sin Origin funciona. |
| Preflight | OPTIONS permite GET/POST/PUT/PATCH/DELETE y Content-Type/Authorization; 204, max-age 600; no consume cuotas auth. Sin cookies ni wildcard; Vary: Origin. |
| TRUST_PROXY | false; solo IP/CIDR configurados explícitamente. IPv6 se agrupa por /56 para límites; no confiar en headers reenviados sin proxy autorizado. |

Instalación, variables y arranque: [README](../README.md). Desde backend: `npm ci`, `npm run dev` o `npm start`. Conservar `.env` existente y su URI; la aplicación selecciona coffeezone explícitamente. No usar producción para solicitudes de ejemplo que creen cuentas.

## Pruebas

```sh
npm test
npm run test:integration
```

La [matriz de usuarios](users-api-test-matrix.md) conserva la trazabilidad original. La [auditoría final](posts-api-test-matrix.md) distingue pruebas unitarias, MongoDB temporal, replica set y verificación de arranque real. El flujo completo en `test/interactions.integration.test.js` usa HTTP para registrar/loguear A/B, perfiles, contraseña, posts, likes y comentarios, y verifica cascada, concurrencia y rollback con una base local única.

Las suites no cargan credenciales locales para sus fixtures. La integración separada usa MongoDB temporal por defecto; si MONGODB_TEST_URI existe activa el modo remoto de testing. Mantenerla sin definir para pruebas exclusivamente locales, nunca apuntarla a producción ni a la base existente test. El binario oficial de MongoDB puede descargarse en la primera ejecución; los procesos se detienen al finalizar.
