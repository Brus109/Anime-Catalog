import { FormEvent, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Anime } from "../types/anime";
import Loading from "../components/Loading";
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
            <section className="search-hero">
                <div>
                    <span className="search-kicker">Advanced search</span>
                    <h1>Encuentra una serie por nombre, genero o ambos.</h1>
                    <p>
                        Usa un titulo parcial para descubrir coincidencias o combina el nombre con un genero para afinar los resultados.
                    </p>
                </div>
                <div className="search-hero-note">
                    <span>Busqueda rapida</span>
                    <strong>La barra superior sigue disponible para buscar solo por nombre.</strong>
                </div>
            </section>

            <section className="advanced-search-panel">
                <form className="advanced-search-form" onSubmit={handleSubmit}>
                    <label>
                        <span>Nombre del anime</span>
                        <input
                            type="search"
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                            placeholder="Ej. Spy x Family"
                        />
                    </label>
                    <label>
                        <span>Genero</span>
                        <select value={genre} onChange={(event) => setGenre(event.target.value)}>
                            <option value="">Todos los generos</option>
                            {GENRES.map((genreOption) => (
                                <option key={genreOption} value={genreOption}>{genreOption}</option>
                            ))}
                        </select>
                    </label>
                    <button type="submit" className="advanced-search-submit">Buscar anime</button>
                </form>
            </section>

            <section className="search-results-section">
                {!hasFilters ? (
                    <div className="search-empty-state">
                        <span>Explora el catalogo</span>
                        <h2>Escribe un nombre o selecciona un genero.</h2>
                    </div>
                ) : null}

                {isLoading ? <Loading compact /> : null}

                {!isLoading && error ? (
                    <div className="search-empty-state error">
                        <span>No disponible</span>
                        <h2>No pudimos completar la busqueda.</h2>
                        <p>{error}</p>
                    </div>
                ) : null}

                {!isLoading && !error && hasFilters && results.length === 0 ? (
                    <div className="search-empty-state">
                        <span>Sin coincidencias</span>
                        <h2>No encontramos animes con esos filtros.</h2>
                        <p>Prueba con otro nombre o elimina el filtro de genero.</p>
                    </div>
                ) : null}

                {!isLoading && !error && results.length > 0 ? (
                    <>
                        <div className="advanced-results-grid">
                            {results.map((anime) => (
                                <article className="advanced-result-card" key={anime.id}>
                                    <img src={anime.image} alt={anime.title} />
                                    <div>
                                        <span className="result-label">Anime encontrado</span>
                                        <h2>{anime.title}</h2>
                                        <Link to={`/anime/${anime.id}`}>Ver detalle</Link>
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
                            <span>Pagina {currentPage}</span>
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
            </section>
        </main>
    );
}

export default Search;
