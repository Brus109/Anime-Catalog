# Estrategia de pruebas

AnimeRep mantiene pruebas unitarias para backend y frontend, pruebas de integración MySQL optativas y compilaciones de producción. La automatización de navegador con Playwright se retiró; la fase 12.8 se cerró anticipadamente por decisión del propietario y no se considera completada. La fase 12.9 de integración continua está pospuesta.

Las reseñas privadas incluyen pruebas de validación de contenido e identidad, autorización/rutas y verificación del esquema, además de pruebas frontend de CRUD en fixture, spoilers y renderizado seguro. La validación de persistencia y migraciones MySQL requiere el entorno aislado configurado mediante `MYSQL_TEST_*`; nunca se ejecuta contra la base habitual.

Los artefactos locales de ejecuciones Playwright anteriores y cualquier `server/.env.e2e.local` existente se conservan sin uso ni modificación; no forman parte de los comandos actuales.

## Comandos

Desde la raíz del repositorio:

```powershell
npm run test:backend
npm run test:frontend
npm run build:backend
npm run build:frontend
npm run test:all
```

`test:all` ejecuta, en orden, las pruebas backend, las pruebas frontend y ambas compilaciones. No lanza navegadores ni servicios auxiliares.

## Integración MySQL

Las pruebas de integración se encuentran en `server/test/*Mysql.integration.test.ts`. Son opcionales y solo se ejecutan cuando se configura el entorno dedicado `MYSQL_TEST_*`; sin esa configuración, Node Test Runner las reporta como omitidas. La configuración exige una base con prefijo `anime_catalog_test`, host loopback y usuario de pruebas explícito. Nunca hereda las credenciales MySQL de la aplicación.

Consulta [database-migrations.md](../server/docs/database-migrations.md) para preparar el esquema aislado y la autenticación RSA de MySQL. No apuntes las variables `MYSQL_TEST_*` a `anime_catalog`, `anime_catalog_dev` ni a datos de usuarios reales.

## Desarrollo aislado

El entorno `anime_catalog_dev` sigue disponible mediante `npm run dev:isolated`, `npm run db:migrate:dev` y `npm run db:verify:dev` desde `server`. Su proveedor sintético está restringido a ese entorno aislado. Sigue [isolated-development-library.md](../server/docs/isolated-development-library.md) para las protecciones y validación manual. Estos comandos no forman parte de `test:all`.
