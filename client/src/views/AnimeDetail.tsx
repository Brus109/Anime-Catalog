import { Link, useParams } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";
import { Anime } from "../types/anime";
import Loading from "../components/Loading";
import "../styles/AnimeDetail.css";

function AnimeDetail() {
    const { id } = useParams();
    const [anime, setAnime] = useState<Anime | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        let isMounted = true;

        const fetchAnime = async () => {
            if (!id) {
                setError("No encontramos el anime solicitado.");
                setIsLoading(false);
                return;
            }

            try {
                setIsLoading(true);
                setError("");

                const res = await fetch(`http://localhost:5000/api/anime/${id}`);
                const data = await res.json();

                if (!res.ok) {
                    throw new Error(data.error || "No pudimos cargar este anime.");
                }

                if (isMounted) {
                    setAnime(data);
                }
            } catch (err) {
                console.error("Failed to fetch anime details: ", err);
                if (isMounted) {
                    setError(err instanceof Error ? err.message : "No pudimos cargar este anime.");
                }
            } finally {
                if (isMounted) {
                    setIsLoading(false);
                }
            }
        };

        fetchAnime();

        return () => {
            isMounted = false;
        };
    }, [id]);

    const facts = useMemo(() => {
        if (!anime) {
            return [];
        }

        return [
            { label: "Score", value: anime.score ? anime.score.toFixed(2) : "Sin score" },
            { label: "Episodes", value: anime.episodes ? `${anime.episodes}` : "No confirmado" },
            { label: "Season", value: anime.season ? `${anime.season}${anime.year ? ` ${anime.year}` : ""}` : (anime.year ? `${anime.year}` : "Sin fecha") },
            { label: "Status", value: anime.status || "Sin estado" }
        ];
    }, [anime]);

    if (isLoading) {
        return <Loading />;
    }

    if (error || !anime) {
        return (
            <main className="anime-detail-page">
                <section className="anime-detail-shell anime-detail-error">
                    <span className="detail-eyebrow">Anime detail</span>
                    <h1>No pudimos cargar esta ficha.</h1>
                    <p>{error || "Este anime no esta disponible ahora mismo."}</p>
                </section>
            </main>
        );
    }

    return (
        <main className="anime-detail-page">
            <section className="anime-detail-shell">
                <div className="detail-hero">
                    <div className="detail-poster-column">
                        <div className="detail-poster-frame">
                            <img src={anime.image} alt={anime.title} className="detail-poster" />
                        </div>
                    </div>

                    <div className="detail-copy-column">
                        <span className="detail-eyebrow">Anime profile</span>
                        <h1 className="detail-title">{anime.title}</h1>
                        {anime.titleEnglish ? <p className="detail-subtitle">{anime.titleEnglish}</p> : null}

                        <div className="detail-chip-row">
                            {(anime.genres || []).slice(0, 4).map((genre) => (
                                <span key={genre} className="detail-chip">{genre}</span>
                            ))}
                            {anime.rating ? <span className="detail-chip muted">{anime.rating}</span> : null}
                        </div>

                        <div className="detail-fact-grid">
                            {facts.map((fact) => (
                                <article key={fact.label} className="detail-fact-card">
                                    <span>{fact.label}</span>
                                    <strong>{fact.value}</strong>
                                </article>
                            ))}
                        </div>

                        <div className="detail-chip-row">
                            <Link to={`/recommendations?anime=${anime.id}`} className="detail-chip detail-chip-link">
                                Ver recomendaciones de esta serie
                            </Link>
                        </div>
                    </div>
                </div>

                <section className="detail-content-grid">
                    <article className="detail-panel">
                        <span className="detail-section-label">Synopsis</span>
                        <h2>Lo que define a esta serie</h2>
                        <p>{anime.synopsis || "No synopsis available."}</p>
                    </article>

                    <aside className="detail-sidebar">
                        <article className="detail-panel">
                            <span className="detail-section-label">Production notes</span>
                            <ul className="detail-list">
                                <li>
                                    <span>Studios</span>
                                    <strong>{anime.studios && anime.studios.length > 0 ? anime.studios.join(", ") : "No disponible"}</strong>
                                </li>
                                <li>
                                    <span>Classification</span>
                                    <strong>{anime.rating || "No disponible"}</strong>
                                </li>
                                <li>
                                    <span>Release window</span>
                                    <strong>{anime.season ? `${anime.season}${anime.year ? ` ${anime.year}` : ""}` : (anime.year ? `${anime.year}` : "No disponible")}</strong>
                                </li>
                            </ul>
                        </article>

                        <article className="detail-panel">
                            <span className="detail-section-label">Genres</span>
                            <div className="detail-tag-grid">
                                {(anime.genres && anime.genres.length > 0) ? (
                                    anime.genres.map((genre) => (
                                        <span key={genre} className="detail-tag">{genre}</span>
                                    ))
                                ) : (
                                    <p className="detail-empty-copy">No hay generos cargados para este anime.</p>
                                )}
                            </div>
                        </article>
                    </aside>
                </section>
            </section>
        </main>
    );
}

export default AnimeDetail;
