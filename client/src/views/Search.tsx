import { FormEvent, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import ScrollReveal from "../components/ScrollReveal";
import WorkCard from "../components/WorkCard";
import { fetchJsonCached } from "../utils/apiCache";
import { WorkCapabilities, WorkQueryType, WorkSearchResponse } from "../types/work";
import { WORK_FORMAT_LABELS } from "../utils/workFormatLabels";
import { catalogPreviewCapabilities, isCatalogPreviewEnabled, searchCatalogPreview } from "../fixtures/catalogPreview";
import "../styles/Search.css";

const API_BASE_URL = process.env.REACT_APP_API_URL?.replace(/\/$/, "") || "http://localhost:5000/api";
const PAGE_SIZE = 24;
const EMPTY_SUPPORTED_TYPES: WorkCapabilities["supportedTypes"] = [];

const GENRES = [
    "Action", "Adventure", "Comedy", "Drama", "Ecchi", "Fantasy", "Horror", "Mahou Shoujo",
    "Mecha", "Music", "Mystery", "Romance", "Sci-Fi", "Sports", "Supernatural", "Thriller",
    "Slice of Life", "Psychological"
];

const TYPE_TABS: Array<{ value: WorkQueryType; label: string }> = [
    { value: "ALL", label: "Todo" },
    { value: "ANIME", label: "Anime" },
    { value: "MANGA", label: "Manga" }
];

function parseType(value: string | null): WorkQueryType {
    return value === "ANIME" || value === "MANGA" ? value : "ALL";
}

function SearchSkeletons() {
    return (
        <div className="works-results-grid" aria-label="Cargando resultados" aria-busy="true">
            {Array.from({ length: 8 }, (_, index) => <div className="work-card-skeleton" key={index} />)}
        </div>
    );
}

function Search() {
    const [searchParams, setSearchParams] = useSearchParams();
    const previewEnabled = isCatalogPreviewEnabled();
    const queryParam = searchParams.get("q") || "";
    const genreParam = searchParams.get("genre") || "";
    const formatParam = searchParams.get("format") || "";
    const selectedType = parseType(searchParams.get("type"));
    const parsedPage = Number.parseInt(searchParams.get("page") || "1", 10);
    const currentPage = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

    const [query, setQuery] = useState(queryParam);
    const [genre, setGenre] = useState(genreParam);
    const [format, setFormat] = useState(formatParam);
    const [capabilities, setCapabilities] = useState<WorkCapabilities | null>(null);
    const [capabilityError, setCapabilityError] = useState("");
    const [result, setResult] = useState<WorkSearchResponse | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState("");
    const [retryCount, setRetryCount] = useState(0);

    useEffect(() => {
        setQuery(queryParam);
        setGenre(genreParam);
        setFormat(formatParam);
    }, [queryParam, genreParam, formatParam]);

    useEffect(() => {
        if (previewEnabled) {
            setCapabilities(catalogPreviewCapabilities);
            setCapabilityError("");
            return;
        }
        const controller = new AbortController();
        let current = true;

        fetch(`${API_BASE_URL}/works/capabilities`, { signal: controller.signal })
            .then(async (response) => {
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || "No pudimos cargar el catálogo.");
                return data as WorkCapabilities;
            })
            .then((data) => {
                if (current) {
                    setCapabilities(data);
                    setCapabilityError("");
                }
            })
            .catch((requestError: unknown) => {
                if (current && (requestError as Error).name !== "AbortError") {
                    setCapabilityError(requestError instanceof Error ? requestError.message : "No pudimos cargar el catálogo.");
                }
            });

        return () => {
            current = false;
            controller.abort();
        };
    }, [previewEnabled]);

    const supportedTypes = capabilities?.supportedTypes ?? EMPTY_SUPPORTED_TYPES;
    const isTypeAvailable = (type: WorkQueryType) => type === "ALL"
        ? supportedTypes.some((supported) => supported === "ANIME" || supported === "MANGA")
        : supportedTypes.includes(type);
    const anyTypeAvailable = supportedTypes.some((supported) => supported === "ANIME" || supported === "MANGA");
    const selectedTypeAvailable = selectedType === "ALL" ? anyTypeAvailable : supportedTypes.includes(selectedType);
    const filtersAvailableForType = selectedType === "ALL"
        ? supportedTypes.length > 0
        : isTypeAvailable(selectedType);
    const canFilterGenre = Boolean(capabilities?.searchFilters.includes("genre") && filtersAvailableForType);
    const availableFormatValues = selectedType === "ALL"
        ? supportedTypes.flatMap((type) => capabilities?.searchFormats?.[type] || [])
        : capabilities?.searchFormats?.[selectedType] || [];
    const availableFormats = Array.from(new Set(availableFormatValues)).map((value) => ({
        value, label: WORK_FORMAT_LABELS[value] || value.replace(/_/g, " ").toLowerCase()
    }));
    const canFilterFormat = Boolean(capabilities?.searchFilters.includes("format") && filtersAvailableForType && availableFormats.length);
    const hasSearch = Boolean(queryParam.trim() || genreParam || formatParam);
    const activeTabIndex = TYPE_TABS.findIndex((tab) => tab.value === selectedType);

    useEffect(() => {
        if (previewEnabled) {
            const previewResult = hasSearch
                ? searchCatalogPreview(queryParam, selectedType, genreParam, formatParam, currentPage, PAGE_SIZE)
                : null;
            setResult(previewResult);
            setError("");
            setIsLoading(false);
            return;
        }
        if (!capabilities || !hasSearch) {
            setResult(null);
            setError("");
            setIsLoading(false);
            return;
        }

        if (!capabilities.operations.search || !selectedTypeAvailable) {
            setResult(null);
            setError("");
            setIsLoading(false);
            return;
        }

        const controller = new AbortController();
        let current = true;

        const loadWorks = async () => {
            const params = new URLSearchParams({ type: selectedType, page: String(currentPage), perPage: String(PAGE_SIZE) });
            if (queryParam.trim()) params.set("q", queryParam.trim());
            if (genreParam) params.set("genre", genreParam);
            if (formatParam) params.set("format", formatParam);

            try {
                setIsLoading(true);
                setError("");
                setResult(null);
                const data = await fetchJsonCached<WorkSearchResponse>(
                    `${API_BASE_URL}/works/search?${params.toString()}`,
                    `works-search-${params.toString()}`,
                    45 * 1000,
                    controller.signal
                );
                if (current) {
                    if (!Array.isArray(data.works)) throw new Error("La respuesta del catálogo no es válida.");
                    setResult(data);
                }
            } catch (requestError) {
                if (current && (requestError as Error).name !== "AbortError") {
                    setResult(null);
                    setError(requestError instanceof Error ? requestError.message : "No pudimos completar la búsqueda.");
                }
            } finally {
                if (current) setIsLoading(false);
            }
        };

        loadWorks();
        return () => {
            current = false;
            controller.abort();
        };
    }, [capabilities, currentPage, formatParam, genreParam, hasSearch, previewEnabled, queryParam, retryCount, selectedType, selectedTypeAvailable]);

    const updateUrl = (type: WorkQueryType, nextQuery: string, nextGenre: string, nextFormat: string, page = 1) => {
        const params = new URLSearchParams();
        if (nextQuery.trim()) params.set("q", nextQuery.trim());
        params.set("type", type);
        if (nextGenre) params.set("genre", nextGenre);
        if (nextFormat) params.set("format", nextFormat);
        if (page > 1) params.set("page", String(page));
        setSearchParams(params);
    };

    const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        updateUrl(selectedType, query, genre, format);
    };

    const changeType = (nextType: WorkQueryType) => {
        const genreRemainsApplicable = Boolean(
            capabilities?.searchFilters.includes("genre")
            && (nextType === "ALL" ? supportedTypes.length > 0 : isTypeAvailable(nextType))
        );
        const formatsForNextType = nextType === "ALL"
            ? supportedTypes.flatMap((type) => capabilities?.searchFormats?.[type] || [])
            : capabilities?.searchFormats?.[nextType] || [];
        const formatRemainsApplicable = Boolean(
            capabilities?.searchFilters.includes("format")
            && (nextType === "ALL" ? supportedTypes.length > 0 : isTypeAvailable(nextType))
            && formatsForNextType.some((option) => option === format)
        );
        const nextGenre = genreRemainsApplicable ? genre : "";
        const nextFormat = formatRemainsApplicable ? format : "";
        setGenre(nextGenre);
        setFormat(nextFormat);
        updateUrl(nextType, query, nextGenre, nextFormat);
    };

    const changePage = (page: number) => updateUrl(selectedType, queryParam, genreParam, formatParam, page);

    return (
        <main className="search-page">
            <ScrollReveal as="section" className="search-hero">
                <div className="search-hero-copy">
                    <span className="search-kicker">Explora el catálogo</span>
                    <h1>Encuentra tu próxima historia.</h1>
                    <p>Busca anime y manga por título y descubre nuevas historias para seguir.</p>
                </div>
                <div className="search-hero-aside" aria-hidden="true">
                    <span>Un catálogo, muchas historias</span>
                    <strong>Explora a tu manera.</strong>
                    <i />
                </div>
            </ScrollReveal>

            {previewEnabled ? <div className="catalog-preview-notice search-preview-notice" role="status"><span className="preview-dot" /><div><strong>Vista de desarrollo · proveedor simulado</strong><p>Los resultados y relaciones son datos locales de prueba; no se consulta ningún proveedor externo.</p></div></div> : null}

            <ScrollReveal as="section" className="unified-search-panel" delay={80}>
                <form className="unified-search-form" onSubmit={handleSubmit}>
                    <div
                        className="content-tabs"
                        role="tablist"
                        aria-label="Tipo de contenido"
                        style={{ "--tab-index": Math.max(0, activeTabIndex) } as React.CSSProperties}
                    >
                        <span className="content-tab-indicator" aria-hidden="true" />
                        {TYPE_TABS.map((tab) => (
                            <button
                                key={tab.value}
                                type="button"
                                role="tab"
                                aria-selected={selectedType === tab.value}
                                aria-label={tab.value === "MANGA" && !isTypeAvailable("MANGA") ? "Manga, todavía no disponible" : tab.label}
                                className={`content-tab${selectedType === tab.value ? " is-active" : ""}${tab.value === "MANGA" && !isTypeAvailable("MANGA") ? " is-unavailable" : ""}`}
                                onClick={() => changeType(tab.value)}
                            >
                                {tab.label}
                                {tab.value === "MANGA" && !isTypeAvailable("MANGA") ? <span className="tab-soon">Pronto</span> : null}
                            </button>
                        ))}
                    </div>

                    <div className="unified-query-row">
                        <label className="unified-query-field">
                            <span>¿Qué te gustaría encontrar?</span>
                            <div className="unified-query-input-wrap">
                                <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10.8" cy="10.8" r="6.6" /><path d="m16 16 4.5 4.5" /></svg>
                                <input
                                    type="search"
                                    value={query}
                                    onChange={(event) => setQuery(event.target.value)}
                                    placeholder="Título de anime o manga"
                                    maxLength={120}
                                />
                            </div>
                        </label>
                        <button type="submit" className="unified-search-submit" disabled={!query.trim() && !genre && !format}>
                            <span>Buscar</span><span aria-hidden="true">→</span>
                        </button>
                    </div>

                    {(canFilterGenre || canFilterFormat) ? (
                        <div className="search-filter-row" aria-label="Filtros de búsqueda">
                            {canFilterGenre ? (
                                <label className="search-filter-field filter-enter">
                                    <span>Género</span>
                                    <select value={genre} onChange={(event) => setGenre(event.target.value)}>
                                        <option value="">Todos los géneros</option>
                                        {GENRES.map((genreOption) => <option key={genreOption} value={genreOption}>{genreOption}</option>)}
                                    </select>
                                </label>
                            ) : null}
                            {canFilterFormat ? (
                                <label className="search-filter-field filter-enter">
                                    <span>Formato</span>
                                    <select value={format} onChange={(event) => setFormat(event.target.value)}>
                                        <option value="">Todos los formatos</option>
                                        {availableFormats.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                                    </select>
                                </label>
                            ) : null}
                            {genre || format ? (
                                <button type="button" className="clear-search-filters" onClick={() => { setGenre(""); setFormat(""); }}>
                                    Limpiar filtros
                                </button>
                            ) : null}
                        </div>
                    ) : null}
                </form>
            </ScrollReveal>

            <ScrollReveal as="section" className="search-results-section" delay={130}>
                {capabilityError ? (
                    <div className="search-message search-message-error" role="alert">
                        <span className="search-message-kicker">Catálogo no disponible</span>
                        <h2>No pudimos cargar las opciones de búsqueda.</h2>
                        <p>Inténtalo de nuevo en unos momentos.</p>
                    </div>
                ) : null}

                {!capabilityError && capabilities && !isTypeAvailable(selectedType) ? (
                    <div className="search-message search-message-info" role="status">
                        <span className="search-message-kicker">Manga</span>
                        <h2>El catálogo de manga estará disponible más adelante.</h2>
                        <p>Por ahora puedes seguir explorando anime.</p>
                    </div>
                ) : null}

                {!hasSearch && !capabilityError && isTypeAvailable(selectedType) ? (
                    <div className="search-message search-message-empty">
                        <span className="search-message-kicker">Tu próxima historia empieza aquí</span>
                        <h2>Busca un título o elige un género o formato.</h2>
                    </div>
                ) : null}

                {isLoading ? <SearchSkeletons /> : null}

                {!isLoading && error ? (
                    <div className="search-message search-message-error" role="alert">
                        <span className="search-message-kicker">No pudimos buscar</span>
                        <h2>Inténtalo de nuevo.</h2>
                        <p>{error}</p>
                        <button type="button" className="search-retry-button" onClick={() => setRetryCount((count) => count + 1)}>Reintentar</button>
                    </div>
                ) : null}

                {!isLoading && !error && result?.unsupportedTypes?.length ? (
                    <div className="partial-results-note" role="status">
                        <span className="partial-results-mark" aria-hidden="true">i</span>
                        <p>
                            {result.unsupportedTypes.includes("MANGA")
                                ? "Por ahora mostramos resultados de anime; el catálogo de manga aún no está disponible."
                                : "Algunos tipos de contenido no están disponibles en este catálogo."}
                        </p>
                    </div>
                ) : null}

                {!isLoading && !error && hasSearch && result?.works.length === 0 ? (
                    <div className="search-message search-message-empty">
                        <span className="search-message-kicker">Sin coincidencias</span>
                        <h2>No encontramos obras con esos filtros.</h2>
                        <p>Prueba con otro título o ajusta los filtros.</p>
                    </div>
                ) : null}

                {!isLoading && !error && result && result.works.length > 0 ? (
                    <>
                        <div className="results-heading">
                            <div>
                                <span className="search-message-kicker">Resultados</span>
                                <h2>{queryParam.trim() || "Tu selección"}</h2>
                            </div>
                            <span>{result.works.length} obras · página {currentPage}</span>
                        </div>
                        <div className="works-results-grid" aria-live="polite" aria-busy="false">
                            {result.works.map((work, index) => {
                                const id = work.externalIds.find((item) => item.provider === result.provider && item.contentType === work.type);
                                return <WorkCard key={`${id?.provider}:${id?.contentType}:${id?.value}`} work={work} provider={result.provider} index={index} />;
                            })}
                        </div>
                        <div className="search-pagination">
                            <button type="button" onClick={() => changePage(currentPage - 1)} disabled={currentPage === 1}>Anterior</button>
                            <span>Página {currentPage}</span>
                            <button type="button" onClick={() => changePage(currentPage + 1)} disabled={!result.hasNextPage}>Siguiente</button>
                        </div>
                    </>
                ) : null}
            </ScrollReveal>
        </main>
    );
}

export default Search;
