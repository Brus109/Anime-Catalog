import { Link, useParams } from "react-router-dom";
import { useNavigate } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faBookmark } from "@fortawesome/free-solid-svg-icons";
import { Anime, AnimeRelation } from "../types/anime";
import { LibraryStatus, LIBRARY_STATUS_LABELS, LIBRARY_STATUSES } from "../types/library";
import { fetchJsonCached } from "../utils/apiCache";
import { getStoredAuthUser, subscribeToAuthChanges, StoredAuthUser } from "../utils/authStorage";
import Loading from "../components/Loading";
import "../styles/AnimeDetail.css";

function AnimeDetail() {
    const { id } = useParams();
    const navigate = useNavigate();
    const [anime, setAnime] = useState<Anime | null>(null);
    const [relations, setRelations] = useState<AnimeRelation[]>([]);
    const [isRelationsLoading, setIsRelationsLoading] = useState(false);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");
    const [authUser, setAuthUser] = useState<StoredAuthUser | null>(() => getStoredAuthUser());
    const [isLibraryModalOpen, setIsLibraryModalOpen] = useState(false);
    const [libraryStatus, setLibraryStatus] = useState<LibraryStatus>("want_to_watch");
    const [isSavingToLibrary, setIsSavingToLibrary] = useState(false);
    const [libraryMessage, setLibraryMessage] = useState("");

    useEffect(() => subscribeToAuthChanges(() => setAuthUser(getStoredAuthUser())), []);

    const handleAddToLibrary = () => {
        if (!authUser) {
            const returnPath = id ? `/anime/${id}` : "/";
            navigate(`/auth/signin?redirect=${encodeURIComponent(returnPath)}`);
            return;
        }

        setLibraryMessage("");
        setIsLibraryModalOpen(true);
    };

    const saveToLibrary = async () => {
        if (!anime || !authUser?.accessToken) return;

        try {
            setIsSavingToLibrary(true);
            setLibraryMessage("");
            const response = await fetch("http://localhost:5000/api/library", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${authUser.accessToken}`
                },
                body: JSON.stringify({
                    animeId: anime.id,
                    title: anime.title,
                    image: anime.image,
                    status: libraryStatus
                })
            });
            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.error || "No pudimos agregar el anime a tu biblioteca.");
            }

            setIsLibraryModalOpen(false);
            setLibraryMessage(`Guardado en ${LIBRARY_STATUS_LABELS[libraryStatus]}.`);
        } catch (err) {
            setLibraryMessage(err instanceof Error ? err.message : "No pudimos agregar el anime a tu biblioteca.");
        } finally {
            setIsSavingToLibrary(false);
        }
    };

    useEffect(() => {
        window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    }, [id]);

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

                const data = await fetchJsonCached<Anime>(
                    `http://localhost:5000/api/anime/${id}`,
                    `anime-detail-${id}`,
                    10 * 60 * 1000
                );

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

    useEffect(() => {
        let isMounted = true;

        const fetchRelations = async () => {
            if (!id) return;

            try {
                setIsRelationsLoading(true);
                const data = await fetchJsonCached<AnimeRelation[]>(
                    `http://localhost:5000/api/anime/${id}/relations`,
                    `anime-relations-${id}`,
                    10 * 60 * 1000
                );

                if (isMounted) {
                    setRelations(Array.isArray(data) ? data : []);
                }
            } catch (err) {
                console.error("Failed to fetch anime relations: ", err);
                if (isMounted) {
                    setRelations([]);
                }
            } finally {
                if (isMounted) {
                    setIsRelationsLoading(false);
                }
            }
        };

        setRelations([]);
        fetchRelations();

        return () => {
            isMounted = false;
        };
    }, [id]);

    const relationLabels: Record<string, string> = {
        SEQUEL: "Secuela",
        PREQUEL: "Precuelas",
        SIDE_STORY: "Historia paralela",
        SPIN_OFF: "Spin-off",
        ALTERNATIVE: "Version alternativa",
        SUMMARY: "Resumen",
        OTHER: "Relacionado"
    };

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
                            <button type="button" className="detail-library-button" onClick={handleAddToLibrary}>
                                <FontAwesomeIcon icon={faBookmark} />
                                Agregar a biblioteca
                            </button>
                            <Link to={`/recommendations?anime=${anime.id}`} className="detail-chip detail-chip-link">
                                Ver recomendaciones de esta serie
                            </Link>
                            {libraryMessage ? <span className="detail-library-message">{libraryMessage}</span> : null}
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

                {!isRelationsLoading && relations.length > 0 ? (
                    <section className="related-anime-section">
                        <div className="related-anime-heading">
                            <div>
                                <span className="detail-section-label">Universo relacionado</span>
                                <h2>Más historias de esta serie</h2>
                            </div>
                            <p>Secuelas, precuelas, películas y otros animes conectados.</p>
                        </div>
                        <div className="related-anime-grid">
                            {relations.map((relation) => (
                                <Link className="related-anime-card" to={`/anime/${relation.id}`} key={`${relation.relationType}-${relation.id}`}>
                                    <img src={relation.image} alt={relation.title} />
                                    <div>
                                        <span>{relationLabels[relation.relationType] || "Relacionado"}</span>
                                        <h3>{relation.title}</h3>
                                        {relation.format ? <small>{relation.format}</small> : null}
                                    </div>
                                </Link>
                            ))}
                        </div>
                    </section>
                ) : null}
            </section>

            {isLibraryModalOpen ? (
                <div className="library-modal-backdrop" role="presentation" onClick={() => setIsLibraryModalOpen(false)}>
                    <section className="library-modal" role="dialog" aria-modal="true" aria-labelledby="library-modal-title" onClick={(event) => event.stopPropagation()}>
                        <span className="detail-eyebrow">Tu biblioteca</span>
                        <h2 id="library-modal-title">¿Dónde quieres guardar este anime?</h2>
                        <p>Elige una sección para organizarlo en tu cuenta.</p>
                        <div className="library-status-options">
                            {LIBRARY_STATUSES.map((status) => (
                                <label className={libraryStatus === status ? "library-status-option selected" : "library-status-option"} key={status}>
                                    <input
                                        type="radio"
                                        name="library-status"
                                        value={status}
                                        checked={libraryStatus === status}
                                        onChange={() => setLibraryStatus(status)}
                                    />
                                    <span>{LIBRARY_STATUS_LABELS[status]}</span>
                                </label>
                            ))}
                        </div>
                        <div className="library-modal-actions">
                            <button type="button" className="library-modal-cancel" onClick={() => setIsLibraryModalOpen(false)}>Cancelar</button>
                            <button type="button" className="library-modal-confirm" onClick={saveToLibrary} disabled={isSavingToLibrary}>
                                {isSavingToLibrary ? "Guardando..." : "Guardar anime"}
                            </button>
                        </div>
                    </section>
                </div>
            ) : null}
        </main>
    );
}

export default AnimeDetail;
