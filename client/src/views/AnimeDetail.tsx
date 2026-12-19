import { Link, useParams } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";
import { Anime } from "../types/anime";
import { WorkRelation, WorkRelationsResponse, WorkType } from "../types/work";
import WorkLibraryActions from "../components/WorkLibraryActions";
import WorkReviewSection from "../components/WorkReviewSection";
import { fetchJsonCached } from "../utils/apiCache";
import Loading from "../components/Loading";
import "../styles/AnimeDetail.css";
import ScrollReveal from "../components/ScrollReveal";
import RelatedWorks from "../components/RelatedWorks";
import API_BASE_URL from "../utils/apiBaseUrl";

const ANIME_PROVIDER_ID = process.env.REACT_APP_CATALOG_PROVIDER_ID || "anilist";

const STATUS_LABELS: Record<string, string> = {
    FINISHED: "Finalizado",
    RELEASING: "En emisión",
    NOT_YET_RELEASED: "Aún no estrenado",
    CANCELLED: "Cancelado",
    HIATUS: "En pausa"
};

const SEASON_LABELS: Record<string, string> = { SPRING: "Primavera", SUMMER: "Verano", FALL: "Otoño", WINTER: "Invierno" };

function animeAiringLabel(season?: string | null, year?: number | null): string {
    const translatedSeason = season ? SEASON_LABELS[season.toUpperCase()] || season : null;
    return [translatedSeason, year].filter(Boolean).join(" ") || "Sin fecha";
}

function AnimeDetail() {
    const { id } = useParams();
    const [anime, setAnime] = useState<Anime | null>(null);
    const [relations, setRelations] = useState<WorkRelation[]>([]);
    const [relationsProvider, setRelationsProvider] = useState("anilist");
    const [relatedSupportedTypes, setRelatedSupportedTypes] = useState<WorkType[] | undefined>();
    const [isRelationsLoading, setIsRelationsLoading] = useState(false);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");
    const [imageFailed, setImageFailed] = useState(false);

    useEffect(() => {
        let isMounted = true;
        const controller = new AbortController();

        const fetchAnime = async () => {
            if (!id) {
                setError("No encontramos el anime solicitado.");
                setIsLoading(false);
                return;
            }

            try {
                setIsLoading(true);
                setError("");
                setImageFailed(false);

                const data = await fetchJsonCached<Anime>(
                    `${API_BASE_URL}/anime/${id}`,
                    `anime-detail-${id}`,
                    10 * 60 * 1000,
                    controller.signal
                );

                if (isMounted) {
                    setAnime(data);
                }
            } catch (err) {
                if ((err as Error).name === "AbortError") return;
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
            controller.abort();
        };
    }, [id]);

    useEffect(() => {
        let isMounted = true;
        const controller = new AbortController();

        const fetchRelations = async () => {
            if (!id) return;

            try {
                setIsRelationsLoading(true);
                const data = await fetchJsonCached<WorkRelationsResponse>(
                    `${API_BASE_URL}/works/${encodeURIComponent(ANIME_PROVIDER_ID)}/anime/${encodeURIComponent(id)}/relations`,
                    `anime-work-relations-${id}`,
                    10 * 60 * 1000,
                    controller.signal
                );

                if (isMounted) {
                    setRelationsProvider(data.provider || ANIME_PROVIDER_ID);
                    setRelations(Array.isArray(data.relations) ? data.relations : []);
                    setRelatedSupportedTypes(data.supportedTypes);
                }
            } catch (err) {
                if ((err as Error).name === "AbortError") return;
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
        setRelatedSupportedTypes(undefined);
        fetchRelations();

        return () => {
            isMounted = false;
            controller.abort();
        };
    }, [id]);

    const facts = useMemo(() => {
        if (!anime) {
            return [];
        }

        return [
            { label: "Puntuación externa", value: anime.score ? anime.score.toFixed(2) : "Sin puntuación" },
            { label: "Episodios", value: anime.episodes ? `${anime.episodes}` : "Por confirmar" },
            ...(anime.duration != null ? [{ label: "Duración", value: `${anime.duration} min por episodio` }] : []),
            { label: "Emisión", value: animeAiringLabel(anime.season, anime.year) },
            { label: "Estado", value: anime.status ? STATUS_LABELS[anime.status] || anime.status : "Sin estado" }
        ];
    }, [anime]);

    if (isLoading) {
        return <Loading />;
    }

    if (error || !anime) {
        return (
            <main className="anime-detail-page">
                <section className="anime-detail-shell anime-detail-error">
                    <span className="detail-eyebrow">Ficha del anime</span>
                    <h1>No pudimos cargar esta ficha.</h1>
                    <p>{error || "Este anime no esta disponible ahora mismo."}</p>
                </section>
            </main>
        );
    }

    return (
        <main className="anime-detail-page">
            <section className="anime-detail-shell">
                <ScrollReveal as="div" className="detail-hero" style={{ "--detail-backdrop": `url(${JSON.stringify(anime.image)})` } as React.CSSProperties}>
                    <div className="detail-poster-column">
                        <div className="detail-poster-frame">
                            {anime.image && !imageFailed ? <img src={anime.image} alt={`Portada de ${anime.title}`} className="detail-poster" style={{ viewTransitionName: `anime-cover-${anime.id}` }} onError={() => setImageFailed(true)} /> : <span className="detail-poster-fallback">Portada no disponible</span>}
                        </div>
                    </div>

                    <div className="detail-copy-column">
                        <span className="detail-eyebrow">Ficha del anime</span>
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

                        <div className="detail-library-action-row">
                            <WorkLibraryActions
                                work={{ externalIds: [{ provider: ANIME_PROVIDER_ID, contentType: "ANIME", value: String(anime.id) }], type: "ANIME", title: anime.title, coverImage: anime.image || null, synopsis: anime.synopsis, anime: { episodes: anime.episodes ?? null } }}
                                externalId={{ provider: ANIME_PROVIDER_ID, contentType: "ANIME", value: String(anime.id) }}
                            />
                            <Link to={`/recommendations?anime=${anime.id}`} className="detail-chip detail-chip-link" viewTransition>
                                Ver recomendaciones de esta serie
                            </Link>
                        </div>
                        <WorkReviewSection
                            externalId={{ provider: ANIME_PROVIDER_ID, contentType: "ANIME", value: String(anime.id) }}
                            fixture={process.env.NODE_ENV === "development" && process.env.REACT_APP_CATALOG_PREVIEW === "fixture"}
                        />
                    </div>
                </ScrollReveal>

                <ScrollReveal as="section" className="detail-content-grid">
                    <article className="detail-panel">
                        <span className="detail-section-label">Sinopsis</span>
                        <h2>Lo que define a esta serie</h2>
                        <p>{anime.synopsis || "Sin sinopsis disponible."}</p>
                    </article>

                    <aside className="detail-sidebar">
                        <article className="detail-panel">
                            <span className="detail-section-label">Producción</span>
                            <ul className="detail-list">
                                <li>
                                    <span>Estudio</span>
                                    <strong>{anime.studios && anime.studios.length > 0 ? anime.studios.join(", ") : "No disponible"}</strong>
                                </li>
                                <li>
                                    <span>Clasificación</span>
                                    <strong>{anime.rating || "No disponible"}</strong>
                                </li>
                                <li>
                                    <span>Estreno</span>
                                    <strong>{animeAiringLabel(anime.season, anime.year)}</strong>
                                </li>
                            </ul>
                        </article>

                        <article className="detail-panel">
                            <span className="detail-section-label">Géneros</span>
                            <div className="detail-tag-grid">
                                {(anime.genres && anime.genres.length > 0) ? (
                                    anime.genres.map((genre) => (
                                        <span key={genre} className="detail-tag">{genre}</span>
                                    ))
                                ) : (
                                    <p className="detail-empty-copy">No hay géneros disponibles.</p>
                                )}
                            </div>
                        </article>
                    </aside>
                </ScrollReveal>

                {!isRelationsLoading && relations.length > 0 ? <RelatedWorks sourceType="ANIME" provider={relationsProvider} supportedTypes={relatedSupportedTypes} relations={relations} title="Historias conectadas" /> : null}
            </section>

        </main>
    );
}

export default AnimeDetail;
