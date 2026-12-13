import { FormEvent, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Anime } from "../types/anime";
import Loading from "../components/Loading";
import ScrollReveal from "../components/ScrollReveal";
import { prepareAnimeCoverTransition } from "../utils/animeTransitions";
import { fetchJsonCached } from "../utils/apiCache";
import "../styles/Search.css";

const GENRES = [
    "Action",
    "Adventure",
    "Comedy",
    "Drama",
    "Ecchi",
    "Fantasy",
    "Hentai",
    "Horror",
    "Mahou Shoujo",
    "Mecha",
    "Music",
    "Mystery",
    "Romance",
    "Sci-Fi",
    "Sports",
    "Supernatural",
    "Thriller",
    "Slice of Life",
    "Psychological"
];

function Search() {
    const [searchParams, setSearchParams] = useSearchParams();
    const queryParam = searchParams.get("q") || "";
    const genreParam = searchParams.get("genre") || "";
    const parsedPage = Number.parseInt(searchParams.get("page") || "1", 10);
    const currentPage = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
    const [query, setQuery] = useState(queryParam);
    const [genre, setGenre] = useState(genreParam);
    const [results, setResults] = useState<Anime[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        setQuery(queryParam);
        setGenre(genreParam);
    }, [queryParam, genreParam]);

    useEffect(() => {
        if (!queryParam.trim() && !genreParam) {
            setResults([]);
            setError("");
            return;
        }

        const controller = new AbortController();

        const loadResults = async () => {
            try {
                setIsLoading(true);
                setError("");

                const params = new URLSearchParams();
                if (queryParam.trim()) {
                    params.set("q", queryParam.trim());
                }
                if (genreParam) {
                    params.set("genre", genreParam);
                }
                params.set("page", String(currentPage));

                const data = await fetchJsonCached<Anime[]>(
                    `http://localhost:5000/api/search?${params.toString()}`,
                    `advanced-search-${params.toString()}`,
                    60 * 1000,
                    controller.signal
                );

                setResults(Array.isArray(data) ? data : []);
            } catch (err) {
                if ((err as Error).name === "AbortError") {
                    return;
                }

                setResults([]);
                setError(err instanceof Error ? err.message : "No pudimos completar la busqueda.");
            } finally {
                setIsLoading(false);
            }
        };

        loadResults();

        return () => controller.abort();
    }, [queryParam, genreParam, currentPage]);

    const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const nextParams: Record<string, string> = {};

        if (query.trim()) {
            nextParams.q = query.trim();
        }
        if (genre) {
            nextParams.genre = genre;
        }
        nextParams.page = "1";

        setSearchParams(nextParams);
    };

    const changePage = (page: number) => {
        const nextParams: Record<string, string> = { page: String(page) };

        if (queryParam.trim()) {
            nextParams.q = queryParam.trim();
        }
        if (genreParam) {
            nextParams.genre = genreParam;
        }

        setSearchParams(nextParams);
    };

    const hasFilters = Boolean(queryParam.trim() || genreParam);

    return (
        <main className="search-page">
            <ScrollReveal as="section" className="search-hero">
                <div>
                    <span className="search-kicker">Búsqueda avanzada</span>
                    <h1>Encuentra anime por título o género.</h1>
                    <p>
                        Busca por título o combina tu búsqueda con un género para encontrar justo lo que quieres ver.
                    </p>
                </div>
                <div className="search-hero-note">
                    <span>Búsqueda rápida</span>
                    <strong>Usa la barra superior para buscar por título.</strong>
                </div>
            </ScrollReveal>

            <ScrollReveal as="section" className="advanced-search-panel" delay={90}>
                <form className="advanced-search-form" onSubmit={handleSubmit}>
                    <label>
                        <span>Título del anime</span>
                        <input
                            type="search"
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                            placeholder="Ej. Spy x Family"
                        />
                    </label>
                    <label>
                        <span>Género</span>
                        <select value={genre} onChange={(event) => setGenre(event.target.value)}>
                            <option value="">Todos los géneros</option>
                            {GENRES.map((genreOption) => (
                                <option key={genreOption} value={genreOption}>{genreOption}</option>
                            ))}
                        </select>
                    </label>
                    <button type="submit" className="advanced-search-submit">Buscar</button>
                </form>
            </ScrollReveal>

            <ScrollReveal as="section" className="search-results-section" delay={150}>
                {!hasFilters ? (
                    <div className="search-empty-state">
                        <span>Explora el catálogo</span>
                        <h2>Escribe un título o elige un género.</h2>
                    </div>
                ) : null}

                {isLoading ? <Loading compact /> : null}

                {!isLoading && error ? (
                    <div className="search-empty-state error">
                        <span>No disponible</span>
                        <h2>No pudimos completar la búsqueda.</h2>
                        <p>{error}</p>
                    </div>
                ) : null}

                {!isLoading && !error && hasFilters && results.length === 0 ? (
                    <div className="search-empty-state">
                        <span>Sin coincidencias</span>
                        <h2>No encontramos animes con esos filtros.</h2>
                        <p>Prueba con otro título o cambia el género.</p>
                    </div>
                ) : null}

                {!isLoading && !error && results.length > 0 ? (
                    <>
                        <div className="advanced-results-grid">
                            {results.map((anime) => (
                                <article className="advanced-result-card" key={anime.id}>
                                    <img src={anime.image} alt={anime.title} />
                                    <div>
                                        <span className="result-label">Anime</span>
                                        <h2>{anime.title}</h2>
                                    <Link to={`/anime/${anime.id}`} viewTransition onClick={(event) => prepareAnimeCoverTransition(event.currentTarget.closest(".advanced-result-card")?.querySelector("img") || null, anime.id)}>Ver detalle</Link>
                                    </div>
                                </article>
                            ))}
                        </div>
                        <div className="search-pagination">
                            <button
                                type="button"
                                onClick={() => changePage(currentPage - 1)}
                                disabled={currentPage === 1}
                            >
                                Anterior
                            </button>
                            <span>Página {currentPage}</span>
                            <button
                                type="button"
                                onClick={() => changePage(currentPage + 1)}
                                disabled={results.length < 24}
                            >
                                Siguiente
                            </button>
                        </div>
                    </>
                ) : null}
            </ScrollReveal>
        </main>
    );
}

export default Search;
