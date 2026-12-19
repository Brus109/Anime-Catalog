# Unified Library API (Phase 12.2)

The endpoints below are authenticated and remain behind `LIBRARY_WORK_IDENTITY_ENABLED=true`. The flag stays disabled by default. They are parallel to the legacy anime-only `/api/library` routes.

## Entry shape

```json
{
  "id": "104",
  "workId": "9007199254740993",
  "animeId": null,
  "type": "MANGA",
  "format": "MANHWA",
  "externalIds": [{ "provider": "catalog-provider", "contentType": "MANGA", "value": "external-key" }],
  "resolutionStatus": "resolved",
  "title": "Title snapshot",
  "image": "https://example.invalid/cover.jpg",
  "status": "watching",
  "favorite": false,
  "progressCount": 0,
  "volumesRead": null,
  "createdAt": "2026-01-01T00:00:00.000Z",
  "updatedAt": "2026-01-01T00:00:00.000Z"
}
```

`id` and `workId` are decimal strings to preserve `BIGINT` precision. `animeId` is either a legacy-compatible unsigned integer or `null`; manga IDs are never copied into that field. Historical rows with `workId: null` remain in the unfiltered list and are returned with `type: "UNKNOWN"`, `resolutionStatus: "pending_resolution"`, and `externalIds: []`. The API does not infer their source or assign them a work identity.

## Operations

| Method and path | Behavior |
|---|---|
| `GET /api/library/works` | List the authenticated user's entries. Optional filters: `type=ANIME\|MANGA\|UNKNOWN`, `format`, `status=want_to_watch\|watching\|watched\|dropped`, `favorite=true\|false`, `sort=createdAt\|updatedAt`, and `order=asc\|desc`. Defaults: `updatedAt desc`. |
| `GET /api/library/works/favorites` | List favorites; accepts the same filters except `favorite` is forced to `true`. |
| `GET /api/library/works/:entryId` | Fetch one personal entry. Other users' entries return `404`. |
| `POST /api/library/works` | Add/update by `{ externalId: { provider, contentType, value }, title, image, status, format? }`. Provider must match the active provider. A repeated add for the same user and work updates the snapshot/status without clearing favorite. |
| `PATCH /api/library/works/:entryId` | Set `{ "status": "watching" }` using the existing four internal statuses. |
| `PATCH /api/library/works/:entryId/progress` | Set `{ "progressCount": 4, "volumesRead": 1 }`; `volumesRead` is optional and only valid for reading works. |
| `PUT /api/library/works/:entryId/favorite` | Idempotently mark an existing entry favorite. Does not create an entry. |
| `DELETE /api/library/works/:entryId/favorite` | Idempotently clear favorite. |
| `DELETE /api/library/works/:entryId` | Delete only that user's personal entry. Repeating the request returns `404`; the shared work and provider IDs remain. |

The API currently returns a JSON entry for favorite updates and status updates, `204` for successful entry deletion, `404` for missing/foreign entries, and `400` for invalid inputs. IDs are validated as positive unsigned `BIGINT` decimal strings.

## Legacy anime API

The authenticated legacy endpoints remain available at `GET|POST /api/library`, `PATCH /api/library/:animeId`, and `DELETE /api/library/:animeId`. They keep their original response shape and use the active provider's numeric anime ID only for new requests made against the fully migrated 001–009 schema. Historical `anime_id` values are not relabeled or linked from their number alone.

When all required identity/favorite schema objects are present, a new legacy add is adapted to the same provider-scoped identity resolution used by `POST /api/library/works`. This makes a legacy and unified add for the same owner and verified provider ID converge on one personal entry. A historical unresolved row occupying the legacy ID is retained unchanged; the save returns `409 LEGACY_IDENTITY_UNRESOLVED` for manual review. If that legacy ID is already linked to another provider-scoped work, the save returns `409 LEGACY_IDENTITY_COLLISION`. Neither case merges records. An identity that cannot be represented in the legacy unsigned integer contract also returns a conflict.

Both APIs use owner-scoped, field-specific mutations for status, favorite, and deletion. A status patch changes only `status`; a favorite patch changes only `is_favorite`; deleting either API removes only the personal `library_entries` row. Repeated legacy deletion returns `404`; shared works and external IDs remain. Manga-only rows and works without an `anime_id` projection cannot be updated or deleted through legacy routes. Favorites remain exposed only through the unified API.

The legacy service detects schema capabilities at runtime. On the original schema it avoids references to `works`, `work_id`, and `is_favorite`; the unified API remains gated by its explicit flag and fails closed when required migrations are missing. Runtime startup does not apply migrations.

## Provider and coexistence limits

The active AniList adapter currently declares support for anime only. Consequently its library route rejects manga writes with `CONTENT_TYPE_NOT_READY` (`501`), even though the schema and service support manga when a provider explicitly advertises `MANGA`. Tests use a simulated provider; they make no external requests and do not enable MyAnimeList.

Anime's legacy `anime_id` projection is populated only for numeric IDs from the configured legacy-compatible provider that fit `INT UNSIGNED`. Manga and provider-scoped identities without a verified legacy projection store `anime_id = NULL`. The legacy anime API excludes non-anime rows and refuses to update a linked non-anime row. Shared status/favorite/delete mutations are centralized; legacy HTTP contracts remain adapters over the shared personal-entry model.

Favorite is an independent `is_favorite` flag on a user's library row, introduced by migration 009. Existing entries receive `false`; no historical favorites are inferred. Migration 010 adds personal progress: `progressCount` is a `0..4294967295` unsigned integer defaulting to zero, where zero means no progress recorded (and is also the explicit zero value); it means episodes for anime and chapters for reading works. `volumesRead` is nullable and only accepted for reading works. Existing entries start at zero with `volumesRead: null`; no totals are inferred or fetched. Unknown totals are accepted. Updates do not change status or favorite. Entries with unresolved work identity/type return `409` rather than guessing the unit. Invalid, negative, fractional, or out-of-range values return `400`; other users' entries return `404`.

The endpoint requires authentication and the existing `LIBRARY_WORK_IDENTITY_ENABLED=true` gate. Request body: `{ "progressCount"?: integer, "volumesRead"?: integer | null }`; at least one field is required. A volumes-only request omits `progressCount`, so the chapter counter is not rewritten. Omitting `volumesRead` leaves its current value unchanged; `null` clears it. Providing any `volumesRead` value for anime is rejected. Maximums follow MySQL `INT UNSIGNED` (`4294967295`).

## Frontend integration conditions

The unified API requires migrations 001–010 to be applied and verified in the intended database and remains behind `LIBRARY_WORK_IDENTITY_ENABLED=true` (unset/false by default in the habitual environment). AniList provider capability and authorization gates are unchanged. Legacy routes remain available with their original response shape.
