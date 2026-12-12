import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Anime, AnimeRecommendation } from "../types/anime";
import Loading from "../components/Loading";
import "../styles/Recommendations.css";

type AnimeSource = Pick<Anime, "id" | "title" | "image">;

function Recommendations() {
    const [searchParams, setSearchParams] = useSearchParams();
    const animeIdFromQuery = searchParams.get("anime");

    const [selectedAnime, setSelectedAnime] = useState<AnimeSource | null>(null);
    const [recommendations, setRecommendations] = useState<AnimeRecommendation[]>([]);
    const [quickPicks, setQuickPicks] = useState<AnimeSource[]>([]);
    const [searchQuery, setSearchQuery] = useState("");
    const [searchResults, setSearchResults] = useState<AnimeSource[]>([]);
    const [isBootLoading, setIsBootLoading] = useState(true);
    const [isRecommendationsLoading, setIsRecommendationsLoading] = useState(false);
    const [isSearching, setIsSearching] = useState(false);
    const [error, setError] = useState("");
    const [searchError, setSearchError] = useState("");
    const [recommendationRetry, setRecommendationRetry] = useState(0);

    useEffect(() => {
        let isMounted = true;

        const loadQuickPicks = async () => {
            try {
                setIsBootLoading(true);
                setError("");

                const popularRes = await fetch("http://localhost:5000/api/popular");
                const popularData = popularRes.ok ? await popularRes.json() : [];
                const normalizedQuickPicks = Array.isArray(popularData) ? popularData.slice(0, 6) : [];

                if (!isMounted) {
                    return;
                }

                setQuickPicks(normalizedQuickPicks);

            } catch (err) {
                if (isMounted) {
                    setError(err instanceof Error ? err.message : "No pudimos preparar esta seccion.");
                }
            } finally {
                if (isMounted) {
                    setIsBootLoading(false);
                }
            }
        };

        loadQuickPicks();

        return () => {
            isMounted = false;
        };
    }, []);

    useEffect(() => {
        if (animeIdFromQuery || selectedAnime || quickPicks.length === 0) {
            return;
        }

        setSelectedAnime(quickPicks[0]);
        setSearchParams({ anime: String(quickPicks[0].id) }, { replace: true });
    }, [animeIdFromQuery, quickPicks, selectedAnime, setSearchParams]);

    useEffect(() => {
        if (!animeIdFromQuery) {
            return;
        }

        const controller = new AbortController();

        const loadSelectedAnime = async () => {
            try {
                const res = await fetch(`http://localhost:5000/api/anime/${animeIdFromQuery}`, {
                    signal: controller.signal
                });

                if (!res.ok) {
                    return;
                }

                const animeData = await res.json();
                setSelectedAnime({
                    id: animeData.id,
                    title: animeData.title,
                    image: animeData.image
                });
            } catch (err) {
                if ((err as Error).name !== "AbortError") {
                    // The selected card already contains enough data to load recommendations.
                }
            }
        };

        loadSelectedAnime();

        return () => controller.abort();
    }, [animeIdFromQuery]);

    useEffect(() => {
        let isMounted = true;
        const selectedAnimeId = selectedAnime?.id;

        if (!selectedAnimeId) {
            setRecommendations([]);
            return;
        }

        const fetchRecommendations = async () => {
            try {
                setIsRecommendationsLoading(true);
                setError("");
                setRecommendations([]);

                const res = await fetch(`http://localhost:5000/api/anime/${selectedAnimeId}/recommendations`);
                const data = await res.json();

                if (!res.ok) {
                    throw new Error(data.error || "No pudimos cargar recomendaciones.");
                }

                if (isMounted) {
                    setRecommendations(Array.isArray(data) ? data : []);
                }
            } catch (err) {
                if (isMounted) {
                    setRecommendations([]);
                    setError(err instanceof Error ? err.message : "No pudimos cargar recomendaciones.");
                }
            } finally {
                if (isMounted) {
                    setIsRecommendationsLoading(false);
                }
            }
        };

        fetchRecommendations();

        return () => {
            isMounted = false;
        };
    }, [selectedAnime?.id, recommendationRetry]);

    useEffect(() => {
        if (!searchQuery.trim()) {
            setSearchResults([]);
            setSearchError("");
            return;
        }

        const controller = new AbortController();
        const timeoutId = window.setTimeout(async () => {
            try {
                setIsSearching(true);
                setSearchError("");

                const res = await fetch(`http://localhost:5000/api/search?q=${encodeURIComponent(searchQuery)}`, {
                    signal: controller.signal
                });
                const data = await res.json();

                if (!res.ok) {
                    throw new Error(data.error || "No pudimos buscar animes.");
                }

                setSearchResults(Array.isArray(data) ? data : []);
            } catch (err) {
                if ((err as Error).name === "AbortError") {
                    return;
                }

                setSearchResults([]);
                setSearchError(err instanceof Error ? err.message : "No pudimos buscar animes.");
            } finally {
                setIsSearching(false);
            }
        }, 240);

        return () => {
            controller.abort();
            window.clearTimeout(timeoutId);
        };
    }, [searchQuery]);

    const handleSelectAnime = (anime: AnimeSource) => {
        setSelectedAnime(anime);
        setSearchQuery("");
        setSearchResults([]);
        setSearchError("");
        setSearchParams({ anime: String(anime.id) }, { replace: true });
    };

    const recommendationCountLabel = useMemo(() => {
        if (isRecommendationsLoading) {
            return "Cargando sugerencias...";
        }

        if (recommendations.length === 0) {
            return "Sin coincidencias por ahora";
        }

        return `${recommendations.length} recomendaciones activas`;
    }, [isRecommendationsLoading, recommendations.length]);

    if (isBootLoading) {
        return <Loading />;
    }

    return (
        <main className="recommendations-page">
            <section className="recommendations-hero">
                <div className="recommendations-copy">
                    <span className="recommendations-kicker">Recommendations</span>
                    <h1>Parte de un anime real y usa sus conexiones para seguir explorando.</h1>
                    <p>
                        Esta vista ya no depende de opciones fijas. Puedes llegar desde la ficha de una serie,
                        buscar cualquier titulo o tomar uno de los animes populares del momento como punto de partida.
                    </p>
                </div>

                <div className="recommendations-highlight">
                    <span className="highlight-label">Anime base</span>
                    <strong>{selectedAnime?.title || "Selecciona un anime"}</strong>
                    <p>{recommendationCountLabel}</p>
                    {selectedAnime ? (
                        <Link to={`/anime/${selectedAnime.id}`} className="highlight-link">
                            Abrir ficha del anime base
                        </Link>
                    ) : null}
                </div>
            </section>

            <section className="recommendations-shell recommendations-layout">
                <aside className="recommendations-sidebar">
                    <section className="selection-panel">
                        <div className="selection-heading">
                            <span className="highlight-label">Elegir origen</span>
                            <h2>Busca un anime o usa picks dinamicos</h2>
                        </div>

                        <label className="recommendations-search">
                            <span className="sr-only">Buscar anime para recomendaciones</span>
                            <input
                                type="text"
                                placeholder="Busca un anime para usarlo como base"
                                value={searchQuery}
                                onChange={(event) => setSearchQuery(event.target.value)}
                            />
                        </label>

                        {searchQuery.trim() ? (
                            <div className="search-results-panel">
                                {isSearching ? <p className="panel-copy">Buscando coincidencias...</p> : null}
                                {!isSearching && searchError ? <p className="panel-copy error">{searchError}</p> : null}
                                {!isSearching && !searchError && searchResults.length === 0 ? (
                                    <p className="panel-copy">No encontramos coincidencias para esa busqueda.</p>
                                ) : null}
                                {!isSearching && !searchError && searchResults.length > 0 ? (
                                    <div className="search-pick-list">
                                        {searchResults.map((anime) => (
                                            <button
                                                key={anime.id}
                                                type="button"
                                                className="search-pick"
                                                onClick={() => handleSelectAnime(anime)}
                                            >
                                                <img src={anime.image} alt={anime.title} />
                                                <span>{anime.title}</span>
                                            </button>
                                        ))}
                                    </div>
                                ) : null}
                            </div>
                        ) : (
                            <div className="quick-picks-panel">
                                <span className="highlight-label">Popular ahora</span>
                                <div className="quick-pick-list">
                                    {quickPicks.map((anime) => (
                                        <button
                                            key={anime.id}
                                            type="button"
                                            className={selectedAnime?.id === anime.id ? "quick-pick active" : "quick-pick"}
                                            onClick={() => handleSelectAnime(anime)}
                                        >
                                            <img src={anime.image} alt={anime.title} />
                                            <span>{anime.title}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </section>
                </aside>

                <section className="recommendations-main">
                    {error ? (
                        <section className="recommendations-error">
                            <span className="highlight-label">No disponible</span>
                            <h2>No se pudieron cargar recomendaciones ahora mismo.</h2>
                            <p>
                                {error.includes("Jikan timeout")
                                    ? "El servicio externo de recomendaciones no respondio a tiempo. Puedes reintentarlo en unos segundos."
                                    : error}
                            </p>
                            <button
                                type="button"
                                className="recommendation-secondary retry-recommendations"
                                onClick={() => setRecommendationRetry((attempt) => attempt + 1)}
                            >
                                Reintentar
                            </button>
                        </section>
                    ) : null}

                    {!error && isRecommendationsLoading ? (
                        <section className="recommendations-loading" aria-live="polite">
                            <Loading compact />
                        </section>
                    ) : null}

                    {!error && !isRecommendationsLoading && recommendations.length === 0 ? (
                        <section className="recommendations-empty">
                            <span className="highlight-label">Sin resultados</span>
                            <h2>Este anime no devolvio recomendaciones utiles por ahora.</h2>
                            <p>Prueba con otra serie desde la busqueda o desde los picks dinamicos.</p>
                        </section>
                    ) : null}

                    {!error && recommendations.length > 0 ? (
                        <section className="recommendations-grid">
                            {recommendations.map((anime, index) => (
                                <article key={anime.id} className="recommendation-card">
                                    <div className="recommendation-rank">{String(index + 1).padStart(2, "0")}</div>
                                    <div className="recommendation-art">
                                        <img src={anime.image} alt={anime.title} />
                                    </div>
                                    <div className="recommendation-body">
                                        <span className="highlight-label">
                                            {anime.fallback ? "Exploracion alternativa" : "Recommended pick"}
                                        </span>
                                        <h2>{anime.title}</h2>
                                        <div className="recommendation-meta">
                                            <span>{anime.votes ? `${anime.votes} votos en Jikan` : "Relacion disponible"}</span>
                                        </div>
                                        <div className="recommendation-actions">
                                            <Link to={`/anime/${anime.id}`} className="recommendation-link">
                                                Ver detalle
                                            </Link>
                                            <button
                                                type="button"
                                                className="recommendation-secondary"
                                                onClick={() => handleSelectAnime(anime)}
                                            >
                                                Usar como base
                                            </button>
                                        </div>
                                    </div>
                                </article>
                            ))}
                        </section>
                    ) : null}
                </section>
            </section>
        </main>
    );
}

export default Recommendations;
