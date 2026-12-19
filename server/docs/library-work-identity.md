# Biblioteca e identidad de obras

## Contratos

La API existente (`/api/library`) y sus rutas `PATCH`/`DELETE` por `animeId` no cambian. Sigue usando `anime_id`, conserva las respuestas históricas y no asigna proveedor a datos existentes.

La API de transición está aislada bajo `/api/library/works` y protegida por el mismo JWT. Su bandera `LIBRARY_WORK_IDENTITY_ENABLED` está desactivada por defecto. Mientras está apagada, un usuario autenticado recibe 404 en este prefijo; sin sesión recibe 401.

- `GET /api/library/works` enumera las entradas propias e incluye `workId`, tipo e identidad externa cuando existen. Las entradas históricas sin `work_id` siguen apareciendo con estos campos en `null`.
- `POST /api/library/works` recibe `externalId: { provider, contentType, value }`, `title`, `image` y un estado legacy. Solo acepta el proveedor activo y, por ahora, escrituras `ANIME` con ID numérico compatible con `anime_id`.
- `PATCH /api/library/works/:entryId` cambia el estado de una entrada propia.
- `DELETE /api/library/works/:entryId` elimina únicamente la entrada propia; no elimina la obra ni sus otras identidades.

La API interna de resolución conserva el espacio compuesto `(provider, contentType, externalId)`. Crea la obra y su identidad dentro de la misma transacción que la entrada de biblioteca. El índice único de MySQL arbitra carreras; una identidad ya creada se reutiliza y una candidata vacía se elimina dentro de esa transacción. Nunca se reconcilian proveedores por título ni por coincidencia numérica.

## Límites heredados y compatibilidad

Antes de migrar `001–007`, la aplicación habitual continúa usando solamente `/api/library`; el nuevo endpoint está apagado. Si se habilita por error sin el esquema requerido, responde `503 IDENTITY_SCHEMA_UNAVAILABLE` y no escribe.

Después de aplicar y verificar `001–007` en una base aprobada, la API paralela puede habilitarse. El endpoint viejo permanece intacto durante la transición. El nuevo endpoint lista entradas `work_id IS NULL`, pero no las vincula automáticamente. Si un alta nueva colisiona con un `anime_id` histórico sin procedencia, devuelve `409 LEGACY_IDENTITY_UNRESOLVED` y mantiene el registro intacto.

Aunque el dominio y las tablas de identidad admiten `MANGA`, la biblioteca física todavía exige `anime_id INT UNSIGNED NOT NULL` y unicidad `(user_id, anime_id)`. Por eso el nuevo endpoint devuelve `501 CONTENT_TYPE_NOT_READY` para manga/manhwa/manhua/novelas; no afirma que AniList ni la biblioteca actual ya los soporten. El seguimiento de episodios/capítulos no se incorpora aquí.

El backfill existente permanece como operación manual y separada. No se ejecuta al arrancar la aplicación ni durante los CRUD. Solo puede usar entradas con procedencia demostrada en su manifiesto; las demás quedan pendientes y accesibles.

## Activación futura

No habilitar en `anime_catalog` durante esta fase. Antes de habilitar en cualquier entorno:

1. Confirmar backup y ventana de mantenimiento apropiados.
2. Aplicar y verificar las migraciones `001–007` en ese entorno mediante el procedimiento aprobado.
3. Revisar y validar por separado el manifiesto del backfill; no inferir proveedor a partir de `anime_id` o título.
4. Validar en staging las rutas antiguas, la API paralela, usuarios aislados, identidad concurrente y registros históricos pendientes.
5. Configurar `LIBRARY_WORK_IDENTITY_ENABLED=true` y reiniciar la API. Mantener la bandera `false` es el estado predeterminado y el rollback inmediato de exposición de la API nueva.

`anime_id` no debe retirarse hasta que todas las aplicaciones consumidoras migren a identidad interna, todos los registros tengan identidad verificada o una política explícita para pendientes, la unicidad pueda expresarse como `(user_id, work_id)` sin pérdida, y se haya probado la reversión/restauración con datos reales. Esta fase no modifica migraciones ni ejecuta backfill en datos personales.
