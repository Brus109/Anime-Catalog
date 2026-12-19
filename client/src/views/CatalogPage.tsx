import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import ScrollReveal from "../components/ScrollReveal";
import WorkCard from "../components/WorkCard";
import { fetchJsonCached } from "../utils/apiCache";
import { prepareAnimeCoverTransition } from "../utils/animeTransitions";
import { Anime } from "../types/anime";
import { Work, WorkCapabilities, WorkSearchResponse } from "../types/work";
import { workFormatLabel } from "../utils/workFormatLabels";
import { getMangaPreviewSections, MANGA_PREVIEW_PROVIDER, searchMangaPreview } from "../fixtures/mangaCatalog";
import { isCatalogPreviewEnabled } from "../fixtures/catalogPreview";
import { prepareWorkCoverTransition } from "../utils/workTransitions";
import "../styles/CatalogPage.css";

export type CatalogKind = "ANIME" | "MANGA";
const API_BASE_URL = process.env.REACT_APP_API_URL?.replace(/\/$/, "") || "http://localhost:5000/api";
const PAGE_SIZE = 16;

const GENRES = [
    "Action", "Adventure", "Comedy", "Drama", "Fantasy", "Horror", "Mystery", "Romance",
    "Sci-Fi", "Slice of Life", "Sports", "Supernatural", "Thriller", "Psychological"
];

const ANIME_CACHE = {
    popular: { url: `${API_BASE_URL}/popular`, key: "popular-v2" },
    season: { url: `${API_BASE_URL}/season`, key: "season-v2" },
    upcoming: { url: `${API_BASE_URL}/upcoming`, key: "upcoming-v2" }
};

export function isMangaCatalogPreviewEnabled(
    nodeEnv = process.env.NODE_ENV,
    setting = process.env.REACT_APP_CATALOG_PREVIEW
): boolean {
    return isCatalogPreviewEnabled(nodeEnv, setting);
}

function animeToWork(anime: Anime, provider: string): Work {
    return {
        externalIds: [{ provider, contentType: "ANIME", value: String(anime.id) }],
        type: "ANIME",
        title: anime.title,
        alternativeTitles: anime.titleEnglish ? [anime.titleEnglish] : [],
        coverImage: anime.image || null,
        synopsis: anime.synopsis || null,
        genres: anime.genres || [],
        status: anime.status || null,
        score: anime.score ?? null,
        anime: {
            episodes: anime.episodes ?? null,
            season: anime.season ?? null,
            year: anime.year ?? null,
            studios: anime.studios || []
        }
    };
}

function workKey(work: Work): string {
    const id = work.externalIds.find((external) => external.contentType === work.type) || work.externalIds[0];
    return id ? `${id.provider}:${id.contentType}:${id.value}` : `${work.type}:${work.title}`;
}

function normalizePage(value: string | null): number {
    const page = Number.parseInt(value || "1", 10);
    return Number.isFinite(page) && page > 0 ? page : 1;
}

function CatalogSkeleton() {
    return (
        <div className="catalog-card-grid" aria-label="Cargando catálogo" aria-busy="true">
            {Array.from({ length: 6 }, (_, index) => <div key={index} className="catalog-card-skeleton" />)}
        </div>
    );
}

function WorkSection({
    title,
    description,
    works,
    provider,
    interactive = true
}: {
    title: string;
    description: string;
    works: Work[];
    provider: string;
    interactive?: boolean;
}) {
    if (!works.length) return null;
    return (
        <ScrollReveal as="section" className="catalog-section">
            <div className="catalog-section-heading">
                <div><span className="catalog-section-kicker">Explora</span><h2>{title}</h2></div>
                <p>{description}</p>
            </div>
            <div className="catalog-card-grid">
                {works.map((work, index) => <WorkCard key={workKey(work)} work={work} provider={provider} index={index} interactive={interactive} />)}
            </div>
        </ScrollReveal>
    );
}

function FeaturedWork({ work, provider, preview = false }: { work: Work; provider: string; preview?: boolean }) {
    const externalId = work.externalIds.find((id) => id.provider === provider && id.contentType === work.type);
    const animeId = externalId && work.type === "ANIME" ? Number(externalId.value) : NaN;
    const detailPath = externalId && work.type === "ANIME" && provider === "anilist" && Number.isSafeInteger(animeId)
        ? `/anime/${animeId}`
        : externalId ? `/works/${encodeURIComponent(provider)}/${work.type.toLowerCase()}/${encodeURIComponent(externalId.value)}` : null;
    const image = work.coverImage;

    return (
        <ScrollReveal as="section" className={`catalog-featured${preview ? " is-preview" : ""}`} style={{ "--catalog-feature-image": image ? `url(${JSON.stringify(image)})` : "none" } as React.CSSProperties}>
            <div className="catalog-featured-copy">
                <span className="catalog-featured-kicker">{preview ? "Muestra local" : work.type === "MANGA" ? "Lectura destacada" : "Anime destacado"}</span>
                <h2>{work.title}</h2>
                {work.synopsis ? <p>{work.synopsis.slice(0, 190)}{work.synopsis.length > 190 ? "…" : ""}</p> : <p>Explora el catálogo y encuentra tu siguiente lectura.</p>}
                {detailPath ? <Link className="catalog-featured-action" to={detailPath} viewTransition onClick={() => {
                    const image = document.querySelector(".catalog-featured-art img");
                    if (preview && externalId) prepareWorkCoverTransition(image, externalId.provider, externalId.contentType, externalId.value);
                    else prepareAnimeCoverTransition(image, animeId);
                }}>Ver detalles <span aria-hidden="true">↗</span></Link> : null}
            </div>
            <div className="catalog-featured-art" aria-hidden="true">{image ? <img src={image} alt="" fetchPriority="high" /> : <div className="catalog-featured-art-placeholder"><span>AnimeRep</span></div>}</div>
        </ScrollReveal>
    );
}

function AnimeCatalogSections({ capabilities }: { capabilities: WorkCapabilities }) {
    const [sections, setSections] = useState<Record<"popular" | "season" | "upcoming", Work[]>>({ popular: [], season: [], upcoming: [] });
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        if (!capabilities.supportedTypes.includes("ANIME")) {
            setIsLoading(false);
            return;
        }

        const controller = new AbortController();
        let current = true;
        const sections = Object.entries(ANIME_CACHE) as Array<["popular" | "season" | "upcoming", typeof ANIME_CACHE["popular"]]>;

        Promise.allSettled(sections.map(([, endpoint]) =>
            fetchJsonCached<Anime[]>(endpoint.url, endpoint.key, 5 * 60 * 1000, controller.signal)
        )).then((results) => {
            if (!current) return;
            const loaded: Record<"popular" | "season" | "upcoming", Work[]> = { popular: [], season: [], upcoming: [] };
            let failed = 0;
            results.forEach((result, index) => {
                const key = sections[index][0];
                if (result.status === "fulfilled") loaded[key] = result.value.map((anime) => animeToWork(anime, capabilities.provider));
                else if ((result.reason as Error)?.name !== "AbortError") failed += 1;
            });
            setSections(loaded);
            if (failed === results.length) setError("No pudimos cargar las listas de anime.");
            else if (failed > 0) setError("Algunas listas no están disponibles en este momento.");
            setIsLoading(false);
        });

        return () => { current = false; controller.abort(); };
    }, [capabilities]);

    const featured = sections.popular[0] || sections.season[0] || sections.upcoming[0];
    const popularWithoutFeatured = featured && sections.popular[0] === featured ? sections.popular.slice(1) : sections.popular;

    return (
        <>
            {isLoading ? <CatalogSkeleton /> : null}
            {!isLoading && error && !featured ? <div className="catalog-state catalog-state-error" role="alert"><strong>No pudimos cargar el catálogo de anime.</strong><p>{error}</p></div> : null}
            {!isLoading && featured ? <FeaturedWork work={featured} provider={capabilities.provider} /> : null}
            {error && featured ? <p className="catalog-partial-error" role="status">{error}</p> : null}
            {!isLoading && !featured && !error ? <div className="catalog-state"><strong>Aún no hay títulos para mostrar.</strong><p>Vuelve más tarde para explorar las listas de anime.</p></div> : null}
            <div className="catalog-sections">
                <WorkSection title="Más populares" description="Títulos ordenados por popularidad según el catálogo." works={popularWithoutFeatured} provider={capabilities.provider} />
                <WorkSection title="Temporada en curso" description="Anime que se emite durante la temporada actual." works={sections.season} provider={capabilities.provider} />
                <WorkSection title="Próximamente" description="Estrenos futuros anunciados en el catálogo." works={sections.upcoming} provider={capabilities.provider} />
            </div>
        </>
    );
}

function MangaCatalogSections({ previewEnabled, capabilities }: { previewEnabled: boolean; capabilities: WorkCapabilities }) {
    const [sections, setSections] = useState<Record<string, Work[]>>({});
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState("");
    const previewSections = useMemo(() => previewEnabled ? getMangaPreviewSections() : null, [previewEnabled]);

    useEffect(() => {
        if (previewEnabled || !capabilities.supportedTypes.includes("MANGA") || !capabilities.operations.popular) {
            setIsLoading(false);
            setSections({});
            setError("");
            return;
        }
        const controller = new AbortController();
        let current = true;
        setIsLoading(true);
        const categories: Array<[string, string]> = [
            ["MANGA", "popular?type=MANGA&format=MANGA&page=1"],
            ["MANHWA", "popular?type=MANGA&format=MANHWA&page=1"],
            ["MANHUA", "popular?type=MANGA&format=MANHUA&page=1"],
            ["NOVEL", "popular?type=MANGA&format=NOVEL&page=1"],
            ["ONE_SHOT", "popular?type=MANGA&format=ONE_SHOT&page=1"],
            ["RELEASING", "search?type=MANGA&status=RELEASING&perPage=16"],
            ...(capabilities.operations.trending ? [["TRENDING", "trending?type=MANGA&page=1"] as [string, string]] : [])
        ];
        Promise.allSettled(categories.map(([key, endpoint]) => fetchJsonCached<WorkSearchResponse>(
            `${API_BASE_URL}/works/${endpoint}`,
            `catalog-reading-${key.toLowerCase()}-${capabilities.provider}-v1`, 5 * 60 * 1000, controller.signal
        ))).then((results) => {
            if (!current) return;
            const loaded: Record<string, Work[]> = {};
            let failures = 0;
            results.forEach((result, index) => {
                if (result.status === "fulfilled") loaded[categories[index][0]] = result.value.works;
                else if ((result.reason as Error)?.name !== "AbortError") failures += 1;
            });
            setSections(loaded);
            setError(failures === results.length ? "No pudimos cargar las obras de lectura." : failures ? "Algunas listas de lectura no están disponibles." : "");
        }).finally(() => { if (current) setIsLoading(false); });
        return () => { current = false; controller.abort(); };
    }, [capabilities, previewEnabled]);

    if (!previewEnabled && !capabilities.supportedTypes.includes("MANGA")) {
        return (
            <section className="manga-unavailable" role="status">
                <div className="manga-unavailable-mark" aria-hidden="true"><span>読</span></div>
                <div>
                    <span className="catalog-section-kicker">Catálogo de lectura</span>
                    <h2>El catálogo de lectura aún no está disponible.</h2>
                    <p>{capabilities.provider} no ofrece obras de lectura por ahora. El buscador tampoco enviará consultas de manga a esta fuente.</p>
                    <Link className="catalog-featured-action" to="/anime" viewTransition>Explorar anime <span aria-hidden="true">↗</span></Link>
                </div>
            </section>
        );
    }

    if (!previewEnabled && !capabilities.operations.popular) {
        return <div className="catalog-provider-note" role="status"><strong>Esta fuente permite buscar lecturas, pero no ofrece una lista de populares.</strong><p>Usa el buscador para encontrar obras por título o formato.</p></div>;
    }

    const displayWorks = previewEnabled ? previewSections?.popular || [] : Object.values(sections).flat();
    const readingCategories: Array<[string, string, string]> = [
        ["MANGA", "Manga popular", "Obras clasificadas como manga por formato y origen japonés."],
        ["MANHWA", "Manhwa popular", "Obras de formato manga cuyo país de origen es Corea del Sur."],
        ["MANHUA", "Manhua popular", "Obras de formato manga cuyo país de origen es China."],
        ["NOVEL", "Novelas", "Obras que AniList identifica con formato novela."],
        ["ONE_SHOT", "One-shots", "Obras que AniList identifica como one-shot."],
        ["RELEASING", "En publicación", "Obras de lectura que AniList marca como actualmente en publicación."],
        ["TRENDING", "Tendencias", "Obras ordenadas por tendencia según AniList."]
    ];
    return (
        <>
            {isLoading ? <CatalogSkeleton /> : null}
            {!isLoading && error ? <div className="catalog-state catalog-state-error" role="alert"><strong>No pudimos cargar las obras de lectura.</strong><p>{error}</p></div> : null}
            {!isLoading && !error && !displayWorks.length ? <div className="catalog-state"><strong>Esta fuente aún no tiene lecturas para mostrar.</strong><p>Prueba una búsqueda por título o formato.</p></div> : null}
            {previewEnabled ? <div className="catalog-preview-notice" role="status">
                <span className="preview-dot" />
                <div><strong>Vista de desarrollo · proveedor simulado</strong><p>Estos títulos son fixtures locales para probar el diseño; no provienen de AniList ni representan datos reales.</p></div>
            </div> : null}
            {previewEnabled && displayWorks[0] ? <FeaturedWork work={displayWorks[0]} provider={MANGA_PREVIEW_PROVIDER} preview /> : null}
            <div className="catalog-sections">
                {previewEnabled ? <>
                    <WorkSection title="Muestras de lectura" description="Manga, manhwa, manhua y novelas de prueba." works={displayWorks.slice(1)} provider={MANGA_PREVIEW_PROVIDER} />
                    <WorkSection title="En publicación" description="Fixtures locales en estado de publicación." works={previewSections?.publishing || []} provider={MANGA_PREVIEW_PROVIDER} />
                    <WorkSection title="Finalizados" description="Fixtures locales con publicación finalizada." works={previewSections?.completed || []} provider={MANGA_PREVIEW_PROVIDER} />
                    <WorkSection title="Novelas" description="Obras de formato novela incluidas en la muestra." works={previewSections?.novels || []} provider={MANGA_PREVIEW_PROVIDER} />
                </> : readingCategories.map(([key, title, description]) => <WorkSection
                    key={key} title={title} description={description} works={sections[key] || []} provider={capabilities.provider}
                />)}
            </div>
        </>
    );
}

function CatalogPage({ type, previewEnabled }: { type: CatalogKind; previewEnabled?: boolean }) {
    const [searchParams, setSearchParams] = useSearchParams();
    const actualPreview = previewEnabled ?? isCatalogPreviewEnabled();
    const isPreview = type === "MANGA" && actualPreview;
    const queryParam = searchParams.get("q") || "";
    const genreParam = searchParams.get("genre") || "";
    const formatParam = searchParams.get("format") || "";
    const statusParam = searchParams.get("status") || "";
    const page = normalizePage(searchParams.get("page"));
    const [query, setQuery] = useState(queryParam);
    const [genre, setGenre] = useState(genreParam);
    const [format, setFormat] = useState(formatParam);
    const [status, setStatus] = useState(statusParam);
    const [capabilities, setCapabilities] = useState<WorkCapabilities | null>(null);
    const [capabilityError, setCapabilityError] = useState("");
    const [searchResult, setSearchResult] = useState<WorkSearchResponse | null>(null);
    const [searchError, setSearchError] = useState("");
    const [isSearchLoading, setIsSearchLoading] = useState(false);

    useEffect(() => { setQuery(queryParam); setGenre(genreParam); setFormat(formatParam); setStatus(statusParam); }, [queryParam, genreParam, formatParam, statusParam]);

    useEffect(() => {
        if (isPreview) {
            setCapabilities({
                provider: MANGA_PREVIEW_PROVIDER,
                supportedTypes: ["MANGA"],
                operations: { search: true, popular: true, details: true, relations: true, recommendations: false },
                searchFilters: ["genre", "format"],
                searchFormats: { MANGA: ["MANGA", "MANHWA", "MANHUA", "NOVEL", "ONE_SHOT"] }
            });
            return;
        }
        const controller = new AbortController();
        let current = true;
        fetch(`${API_BASE_URL}/works/capabilities`, { signal: controller.signal })
            .then(async (response) => {
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || "No pudimos consultar las capacidades del catálogo.");
                return data as WorkCapabilities;
            })
            .then((data) => { if (current) { setCapabilities(data); setCapabilityError(""); } })
            .catch((error: unknown) => { if (current && (error as Error).name !== "AbortError") setCapabilityError(error instanceof Error ? error.message : "No pudimos consultar el catálogo."); });
        return () => { current = false; controller.abort(); };
    }, [isPreview]);

    const supportedTypes = capabilities?.supportedTypes || [];
    const hasSearch = Boolean(queryParam.trim() || genreParam || formatParam || statusParam);
    const supportsCurrentType = Boolean(capabilities?.supportedTypes.includes(type));
    const genreAvailable = Boolean(isPreview || capabilities?.searchFilters.includes("genre"));
    const formatAvailable = Boolean(isPreview || (capabilities?.searchFilters.includes("format") && capabilities.searchFormats?.[type]?.length));
    const fixtureResult = useMemo(() => isPreview && hasSearch
        ? searchMangaPreview(queryParam, genreParam, formatParam, page)
        : null, [formatParam, genreParam, hasSearch, isPreview, page, queryParam]);

    useEffect(() => {
        if (!capabilities || !hasSearch || (isPreview && type === "MANGA")) {
            setSearchResult(null);
            setSearchError("");
            setIsSearchLoading(false);
            return;
        }
        if (!capabilities.supportedTypes.includes(type) || !capabilities.operations.search) {
            setSearchResult(null);
            setSearchError("");
            setIsSearchLoading(false);
            return;
        }

        const controller = new AbortController();
        let current = true;
        const params = new URLSearchParams({ type, page: String(page), perPage: String(PAGE_SIZE) });
        if (queryParam.trim()) params.set("q", queryParam.trim());
        if (genreParam) params.set("genre", genreParam);
        if (formatParam) params.set("format", formatParam);
        if (statusParam) params.set("status", statusParam);
        setSearchError("");
        setSearchResult(null);
        setIsSearchLoading(true);
        fetchJsonCached<WorkSearchResponse>(`${API_BASE_URL}/works/search?${params}`, `catalog-search-${params}`, 45 * 1000, controller.signal)
            .then((result) => { if (current) setSearchResult(result); })
            .catch((error: unknown) => { if (current && (error as Error).name !== "AbortError") setSearchError(error instanceof Error ? error.message : "No pudimos completar la búsqueda."); })
            .finally(() => { if (current) setIsSearchLoading(false); });
        return () => { current = false; controller.abort(); };
    }, [capabilities, formatParam, genreParam, hasSearch, isPreview, page, queryParam, statusParam, type]);

    const effectiveResult = fixtureResult || searchResult;
    const searchSupported = Boolean(capabilities?.operations.search && (supportsCurrentType || isPreview));
    const title = type === "ANIME" ? "Catálogo de anime" : "Catálogo de manga";
    const subtitle = type === "ANIME"
        ? "Explora series, estrenos y temporadas con información del catálogo."
        : "Manga, manhwa, manhua y novelas en un mismo espacio.";

    const submitSearch = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const params = new URLSearchParams();
        params.set("type", type);
        if (query.trim()) params.set("q", query.trim());
        if (genre) params.set("genre", genre);
        if (format) params.set("format", format);
        if (status) params.set("status", status);
        setSearchParams(params);
    };

    const goToPage = (nextPage: number) => {
        const params = new URLSearchParams(searchParams);
        if (nextPage <= 1) params.delete("page");
        else params.set("page", String(nextPage));
        params.set("type", type);
        setSearchParams(params);
    };

    const featuredAnime = !isPreview && type === "ANIME" && searchSupported;
    const displayedResult = effectiveResult;

    return (
        <main className={`catalog-page catalog-page-${type.toLowerCase()}`}>
            <header className="catalog-page-heading">
                <span className="catalog-page-eyebrow">AnimeRep · Descubrimiento</span>
                <div className="catalog-page-title-row"><div><h1>{title}</h1><p>{subtitle}</p></div><nav className="catalog-switch" aria-label="Secciones del catálogo"><Link to="/anime" className={type === "ANIME" ? "is-active" : ""} aria-current={type === "ANIME" ? "page" : undefined} viewTransition>Anime</Link><Link to="/manga" className={type === "MANGA" ? "is-active" : ""} aria-current={type === "MANGA" ? "page" : undefined} viewTransition>Manga</Link></nav></div>
            </header>

            {capabilityError ? <div className="catalog-state catalog-state-error" role="alert"><strong>No pudimos consultar las capacidades del catálogo.</strong><p>{capabilityError}</p></div> : null}
            {!capabilities && !capabilityError ? <div className="catalog-capability-skeleton" aria-label="Preparando catálogo" aria-busy="true" /> : null}

            {capabilities && !capabilityError ? (
                <>
                    {featuredAnime ? <AnimeCatalogSections capabilities={capabilities} /> : null}
                    {type === "ANIME" && genreAvailable ? (
                        <ScrollReveal as="section" className="catalog-genre-explore" aria-labelledby="catalog-genres-title">
                            <div><span className="catalog-section-kicker">Encuentra tu próximo anime</span><h2 id="catalog-genres-title">Explora por género</h2></div>
                            <div className="catalog-genre-list">
                                {GENRES.map((item) => <button key={item} type="button" onClick={() => { const params = new URLSearchParams({ type: "ANIME", genre: item }); setSearchParams(params); }}>{item}</button>)}
                            </div>
                        </ScrollReveal>
                    ) : null}
                    {type === "MANGA" ? <MangaCatalogSections previewEnabled={isPreview} capabilities={capabilities} /> : null}

                    {searchSupported || (type === "MANGA" && isPreview) ? (
                        <section className="catalog-explorer" aria-labelledby="catalog-explorer-title">
                            <div className="catalog-section-heading">
                                <div><span className="catalog-section-kicker">Busca en el catálogo</span><h2 id="catalog-explorer-title">Explorar todas las obras</h2></div>
                                <p>Combina un título con los filtros que ofrece esta fuente.</p>
                            </div>
                            <form className="catalog-search-form" onSubmit={submitSearch}>
                                <label className="catalog-search-query"><span>Título</span><input value={query} onChange={(event) => setQuery(event.target.value)} maxLength={120} placeholder={type === "ANIME" ? "Buscar anime por título" : "Buscar obra por título"} /></label>
                                {genreAvailable ? <label><span>Género</span><select value={genre} onChange={(event) => setGenre(event.target.value)}><option value="">Todos los géneros</option>{GENRES.map((item) => <option key={item} value={item}>{item}</option>)}</select></label> : null}
                                {formatAvailable ? <label><span>Formato</span><select value={format} onChange={(event) => setFormat(event.target.value)}><option value="">Todos los formatos</option>{(capabilities.searchFormats?.[type] || []).map((item) => <option key={item} value={item}>{workFormatLabel(item) || item}</option>)}</select></label> : null}
                                {capabilities.searchFilters.includes("status") && type === "MANGA" ? <label><span>Publicación</span><select value={status} onChange={(event) => setStatus(event.target.value)}><option value="">Cualquier estado</option><option value="RELEASING">En publicación</option><option value="FINISHED">Finalizado</option><option value="HIATUS">En pausa</option><option value="NOT_YET_RELEASED">Próximo</option><option value="CANCELLED">Cancelado</option></select></label> : null}
                                <button type="submit" disabled={!query.trim() && !genre && !format}>Buscar</button>
                            </form>

                            {isSearchLoading ? <CatalogSkeleton /> : null}
                            {!isSearchLoading && searchError ? <div className="catalog-state catalog-state-error" role="alert"><strong>No pudimos completar la búsqueda.</strong><p>{searchError}</p></div> : null}
                            {!isSearchLoading && hasSearch && displayedResult && displayedResult.works.length === 0 ? <div className="catalog-state"><strong>No encontramos obras con esos filtros.</strong><p>Prueba con otro título o cambia los filtros.</p></div> : null}
                            {!isSearchLoading && displayedResult?.works.length ? <>
                                {isPreview ? <p className="catalog-preview-result-note">Resultados de muestra local, no datos reales.</p> : null}
                                <div className="catalog-card-grid" aria-live="polite">
                                    {displayedResult.works.map((work, index) => <WorkCard key={workKey(work)} work={work} provider={displayedResult.provider} index={index} interactive={!isPreview} />)}
                                </div>
                                <div className="catalog-pagination"><button type="button" onClick={() => goToPage(page - 1)} disabled={page <= 1}>Anterior</button><span>Página {page}{displayedResult.total != null ? ` · ${displayedResult.total} resultados` : ""}</span><button type="button" onClick={() => goToPage(page + 1)} disabled={!displayedResult.hasNextPage}>Siguiente</button></div>
                            </> : null}
                        </section>
                    ) : null}
                </>
            ) : null}

            {!capabilityError && capabilities && !supportedTypes.includes(type) && type === "ANIME" ? <div className="catalog-provider-note" role="status"><span className="catalog-section-kicker">Fuente actual · {capabilities.provider}</span><strong>El proveedor actual no ofrece este catálogo.</strong><p>Prueba más tarde o explora otra sección.</p></div> : null}
        </main>
    );
}

export default CatalogPage;
