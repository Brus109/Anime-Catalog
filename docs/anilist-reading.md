# AniList Reading Catalog

AnimeRep preserves AniList's source `format` and `countryOfOrigin`. The labels Manga, Manhwa, and Manhua are AnimeRep presentation categories derived only when AniList explicitly returns both `format: MANGA` and a country: `JP` -> Manga, `KR` -> Manhwa, `CN` -> Manhua. When the country is absent, the UI may display AniList's generic `MANGA` label, but it does not classify the work into one of those country-based categories. A missing country remains missing and is never inferred from a title. `NOVEL` and `ONE_SHOT` remain separate source formats; novels are not grouped as manga.

The reading queries are opt-in. Set `ANILIST_READING_ENABLED=true` in the backend environment only after confirming that the planned use is permitted under AniList's current terms. It defaults to `false`; with it disabled, the provider advertises anime only and rejects manga details/search without issuing reading queries. Existing anime routes continue to use their compatibility services.

The provider maps only fields returned by AniList. Staff roles are used for author/illustrator presentation when their role text identifies story or art; missing creator roles and publication data remain absent. Work relationships come only from AniList's explicit relation edges and retain AniList ID plus content type. Recommendations use a separate endpoint/response from relations. No metadata is bulk-stored and no cross-provider ID matching is performed.

The `/api/works` surface supports `type=ALL|ANIME|MANGA`, reading format aliases (`MANHWA`, `MANHUA`, `NOVEL`, `ONE_SHOT`), `format`, `genre`, `status`, and pagination. Reading format filters use AniList's native `format` and `countryOfOrigin` arguments. The manga page uses provider-backed popular format lists, the native `RELEASING` status filter, and AniList's trending sort when advertised.

MyAnimeList remains unselected and is not used by this integration. MangaUpdates is out of scope for this phase.
