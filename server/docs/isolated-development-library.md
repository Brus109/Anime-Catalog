# AnimeRep: entorno aislado para validar la biblioteca

Esta guía prepara un backend de desarrollo en `127.0.0.1:5001`, una base exclusiva `anime_catalog_dev`, y un proveedor seleccionable. El proveedor sintético sigue siendo el modo predeterminado y no consulta AniList. La API unificada guarda cambios personales en MySQL real; no se activa el adaptador de biblioteca en memoria.

## Aislamiento y límites

- El lanzador `npm run dev:isolated` solo acepta `anime_catalog_dev`, `anime_catalog_dev_user`, un host loopback, `PORT=5001`, un JWT de desarrollo y una clave pública RSA fijada.
- Rechaza producción, `anime_catalog`, `anime_catalog_test`, bases arbitrarias, hosts remotos y credenciales que coincidan con el `.env` habitual o el entorno heredado del proceso.
- `ANIMEREP_DEV_CATALOG_PROVIDER=fixture` selecciona `animerep-dev-fixture`. `ANIMEREP_DEV_CATALOG_PROVIDER=anilist` permite consultar obras reales solo en este entorno, con `ANILIST_READING_ENABLED=true`. La selección sintética continúa disponible; MyAnimeList no se selecciona.
- Para AniList, el backend deshabilita `/api/library/works` salvo que `ANILIST_USAGE_AUTHORIZED=true` y `ANILIST_LIBRARY_STORAGE_AUTHORIZED=true`. Estas variables solo son confirmaciones locales; no conceden derechos ni sustituyen el permiso escrito.
- El servidor aislado permite CORS únicamente desde el frontend local en puerto 3001. El backend habitual continúa en puerto 5000 y no cambia su flag.
- Los datos de demostración son sintéticos, están marcados `[DEMO]` y usan identidades independientes de AniList/MAL. Los recursos de portada son SVG `data:` locales.
- No copies usuarios ni entradas de `anime_catalog`. No ejecutes backfill.
- `.env.dev.local` y `.env.development.local` están ignorados por Git. No publiques sus valores ni capturas que los contengan.

## Restricción de uso de AniList

La [documentación oficial de AniList](https://docs.anilist.co/guide/terms-of-use) prohíbe usar su API en servicios competidores de listas o seguimiento, incluidos trackers de anime y manga, y prohíbe usarla como almacenamiento/backup de datos. AnimeRep combina descubrimiento y biblioteca personal, por lo que no se deben activar solicitudes reales ni persistir títulos, portadas o identidades externas de AniList hasta obtener autorización expresa para este caso. Ser un proyecto de portafolio no elimina por sí solo esa restricción. `ANILIST_USAGE_AUTHORIZED` bloquea las llamadas reales aisladas hasta la autorización; la escritura unificada requiere además `ANILIST_LIBRARY_STORAGE_AUTHORIZED`. Estas variables solo registran una confirmación local, no conceden derechos. La biblioteca unificada habitual sigue desactivada por defecto. No actives estas variables sin autorización.

Mientras la autorización no exista, valida el flujo de biblioteca con `fixture`. Aunque la selección `anilist` está preparada, el backend se niega a iniciarse con ese proveedor si falta la confirmación de autorización. Las pruebas automatizadas usan mocks y fixtures y no escriben ni consultan datos externos.

## Seleccionar el proveedor AniList en desarrollo aislado

Después de resolver la autorización de uso descrita arriba, modifica únicamente los archivos locales ignorados `server/.env.dev.local` y `client/.env.development.local`:

```dotenv
# server/.env.dev.local
ANIMEREP_DEV_CATALOG_PROVIDER=anilist
ANILIST_READING_ENABLED=true
LIBRARY_WORK_IDENTITY_ENABLED=true
ANILIST_USAGE_AUTHORIZED=true
ANILIST_LIBRARY_STORAGE_AUTHORIZED=true
```

```dotenv
# client/.env.development.local
REACT_APP_API_URL=http://localhost:5001/api
REACT_APP_LIBRARY_API_MODE=unified
REACT_APP_CATALOG_PROVIDER_ID=anilist
```

Sin autorización, no selecciones `anilist` ni definas estas confirmaciones. Para volver a las pruebas sintéticas, usa `ANIMEREP_DEV_CATALOG_PROVIDER=fixture`, `ANILIST_READING_ENABLED=false` y `REACT_APP_CATALOG_PROVIDER_ID=animerep-dev-fixture`. No modifiques el `.env` habitual.

## Operaciones administrativas pendientes

No ejecuté operaciones administrativas, SQL, migraciones ni conexiones a MySQL. Antes de seguir, inspecciona si el nombre de la base ya existe. Si ya existe, detente: no la borres, vacíes ni reutilices sin revisar su contenido.

Desde PowerShell, abre el cliente administrativo local:

```powershell
mysql --host=127.0.0.1 --port=3306 --user=root --password
```

En el prompt de MySQL, comprueba primero el nombre y plugin de autenticación:

```sql
SHOW DATABASES LIKE 'anime_catalog_dev';
SELECT user, host, plugin FROM mysql.user WHERE user = 'anime_catalog_dev_user';
```

Si la base o el usuario ya existen, no ejecutes los siguientes comandos hasta revisar y aprobar explícitamente ese estado. Para una instalación nueva, sustituye `<UNIQUE_RANDOM_PASSWORD>` por una contraseña nueva de al menos 20 caracteres, distinta de las credenciales habituales. No uses la contraseña del usuario root ni de la aplicación habitual:

```sql
CREATE DATABASE anime_catalog_dev CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'anime_catalog_dev_user'@'127.0.0.1' IDENTIFIED WITH caching_sha2_password BY '<UNIQUE_RANDOM_PASSWORD>';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES ON anime_catalog_dev.* TO 'anime_catalog_dev_user'@'127.0.0.1';
SHOW GRANTS FOR 'anime_catalog_dev_user'@'127.0.0.1';
```

El usuario no recibe permisos globales ni permisos sobre `anime_catalog` o `anime_catalog_test`. No ejecutes `DROP DATABASE`, `DROP USER`, `FOREIGN_KEY_CHECKS=0` ni el backfill.

Sal del cliente y localiza la clave pública del servidor, sin copiar una clave privada:

```powershell
mysql --host=127.0.0.1 --port=3306 --user=root --password --execute="SHOW VARIABLES LIKE 'caching_sha2_password_public_key_path'"
```

Si esa variable no está disponible, revisa la configuración de MySQL (`caching_sha2_password_public_key_path`) y la carpeta de datos configurada. La ruta sugerida en el ejemplo es solo una referencia; usa la ruta real que reporte tu instalación. El archivo debe ser la clave pública RSA PEM.

## Preparar variables locales

En una terminal PowerShell:

```powershell
cd C:\Users\Bruno\Documents\catalog\server
Copy-Item .env.dev.example .env.dev.local
notepad .env.dev.local
```

En `.env.dev.local`, reemplaza los dos marcadores por valores aleatorios distintos; coloca la contraseña de MySQL recién creada y la ruta real de la clave pública. No cambies `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_HOST`, `PORT`, el marcador de entorno ni el proveedor. Para generar valores aleatorios localmente sin incluirlos en un comando o archivo versionado:

```powershell
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$bytes = New-Object byte[] 48
$rng.GetBytes($bytes)
$devRandomValue = [Convert]::ToBase64String($bytes)
Remove-Variable bytes, rng
```

Copia `$devRandomValue` directamente al archivo local; no lo imprimas ni lo pegues en chats. Repite la generación para `JWT_SECRET`.

Para verificar la ruta de la clave antes de arrancar:

```powershell
Test-Path 'C:\ProgramData\MySQL\MySQL Server 8.0\Data\public_key.pem'
```

Usa en `.env.dev.local` la ruta real, incluso si difiere de la anterior.

## Esquema limpio y migraciones

Comprueba la base seleccionada y que esté vacía antes del baseline. Esta consulta es solo lectura:

```powershell
mysql --host=127.0.0.1 --port=3306 --user=anime_catalog_dev_user --password --database=anime_catalog_dev --execute="SELECT DATABASE(); SHOW TABLES;"
```

Si aparecen tablas no esperadas, detente y no las elimines. Para una base recién creada y vacía, inicializa las dos tablas requeridas por las migraciones mediante el baseline existente (no usa registros de otros entornos):

```powershell
mysql --host=127.0.0.1 --port=3306 --user=anime_catalog_dev_user --password --database=anime_catalog_dev
```

En el cliente interactivo ejecuta el archivo desde la raíz del proyecto:

```sql
SOURCE C:/Users/Bruno/Documents/catalog/server/sql/test-baseline.sql;
SHOW TABLES;
```

El archivo se llama `test-baseline.sql` por su origen, pero solo crea `users` y `library_entries`; no contiene datos personales ni selecciona una base por sí mismo. No lo ejecutes hasta haber confirmado `DATABASE() = anime_catalog_dev`.

Instala y comprueba migraciones con los comandos aislados; ambos cargan y validan `.env.dev.local` antes de crear un pool:

```powershell
cd C:\Users\Bruno\Documents\catalog\server
npm run db:migrate:dev
npm run db:verify:dev
npm run db:migrate:dev
```

La segunda migración debe indicar que el esquema está actualizado. El verificador comprueba las diez filas y checksums contra los archivos versionados, las tablas, la FK compuesta 007, el esquema de identidad 008, favorito 009 y progreso 010. No cambia ni corrige checksums. No uses `npm run db:migrate` para este entorno.

Si `anime_catalog_dev` ya tiene baseline y migraciones 001–009 aplicadas, **no vuelvas a ejecutar el baseline**. Desde PowerShell ejecuta únicamente:

```powershell
cd C:\Users\Bruno\Documents\catalog\server
npm run db:migrate:dev
npm run db:verify:dev
npm run db:migrate:dev
```

La primera orden debe aplicar solo `010_add_library_progress.sql`; la verificación debe informar 10/10 y la última orden debe ser una operación sin cambios. Esta guía no autoriza ni ejecuta esos comandos durante la implementación.

## Frontend aislado

En una segunda terminal:

```powershell
cd C:\Users\Bruno\Documents\catalog\client
Copy-Item .env.dev.example .env.development.local
$env:PORT = '3001'
npm start
```

No definas `REACT_APP_LIBRARY_PREVIEW` ni `REACT_APP_CATALOG_PREVIEW`: las escrituras deben usar HTTP y MySQL. La URL del frontend está fijada al backend de desarrollo en `http://localhost:5001/api`.

## Recorrido manual con persistencia real

Usa cuentas nuevas con correos sintéticos válidos y contraseñas elegidas por ti. No hay cuentas demo ni credenciales predeterminadas. Para probar aislamiento crea dos usuarios desde el formulario de registro, uno a la vez.

- Abre `http://localhost:3001/anime/4200000001` o `http://localhost:3001/works/animerep-dev-fixture/anime/4200000001`.
- Añade la obra, cambia estado y favorito; abre `http://localhost:3001/library` y confirma formato, estado e identidad `animerep-dev-fixture`.
- Recarga completamente, cambia el estado desde biblioteca y regresa al detalle. Debe reflejarse el cambio.
- Cierra sesión, inicia sesión con el segundo usuario y confirma que su biblioteca está vacía. Agrega la misma obra: debe compartir la identidad global de catálogo, pero crear una entrada personal independiente.
- Inicia sesión nuevamente como el primer usuario y confirma que su entrada y favorito se conservan.
- Repite con `/works/animerep-dev-fixture/manga/dev-manhwa-001`, luego prueba formatos `dev-manhua-001`, `dev-novel-001` y `dev-oneshot-001` en el detalle. Los formatos se guardan bajo tipo general `MANGA` y mantienen su formato concreto.
- Elimina las entradas de cada cuenta desde la UI y recarga para confirmar que no reaparecen.
- Reinicia solo el backend aislado con `Ctrl+C` y `npm run dev:isolated`; las entradas deben persistir.

Las relaciones sintéticas están codificadas explícitamente en el proveedor local (por ejemplo, adaptación entre `dev-manga-001` y `4200000001`), no se deducen por título. Para comprobar autorización entre usuarios, conserva el ID de una entrada del usuario A y usa el token del usuario B en una petición a `PATCH /api/library/works/{entryId}`: debe recibir `404`, sin cambiar la entrada de A.

## API y comprobaciones de error

La API usa bearer tokens del flujo de login normal. Ejemplo de consulta (no introduzcas tokens en archivos ni los compartas):

```powershell
$token = '<TOKEN_DE_LA_SESION_LOCAL>'
Invoke-RestMethod -Headers @{ Authorization = "Bearer $token" } http://localhost:5001/api/library/works
```

Para comprobar una sesión incorrecta, repite la consulta con un token expirado o sin `Authorization`; debe responder `401`. Sin `LIBRARY_WORK_IDENTITY_ENABLED=true`, los endpoints de identidad responden `404`; en el entorno normal el flag permanece `false`. No existe fallback silencioso a la API legacy.

Los tests MySQL existentes continúan limitados a `MYSQL_TEST_DATABASE` con prefijo `anime_catalog_test`; no apuntes esa suite a `anime_catalog_dev`. Ejecuta frontend/backend unit tests sin cargar credenciales de MySQL para pruebas unitarias. La validación real requiere ejecutar manualmente los pasos anteriores en tu MySQL local.

## Volver al entorno habitual y detenerse

- Detén cada proceso con `Ctrl+C` en su propia terminal; no mates procesos ajenos para liberar puertos.
- Cierra sesión en la cuenta de prueba y elimina las variables temporales de cada terminal al cerrarla.
- Inicia el frontend habitual en su configuración normal y el backend habitual con `npm run dev` desde `server`; sus puertos continúan en 3000/5000 y el flag legacy permanece intacto.
- Conserva o elimina `.env.dev.local` y `.env.development.local` manualmente; nunca las subas al repositorio.
- La base aislada no se elimina automáticamente. Si decides eliminarla en el futuro, revísala y aprueba esa operación por separado.

## Estado de validación

Preparar archivos, ejecutar tests unitarios y compilar no demuestra persistencia en MySQL. La suite automatizada actual no controla el navegador; las pruebas MySQL optativas usan exclusivamente una base `anime_catalog_test*`. Valida manualmente los cambios de desarrollo en `anime_catalog_dev` siguiendo este documento, sin reutilizar la base de pruebas ni modificar las credenciales habituales.
