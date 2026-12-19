import React, { CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import AnimeCarousel from "../components/AnimeCarousel";
import {Anime} from "../types/anime";
import { fetchJsonCached } from "../utils/apiCache";
import { useScrollParallax } from "../hooks/useScrollParallax";
import { prepareAnimeCoverTransition } from "../utils/animeTransitions";
import API_BASE_URL from "../utils/apiBaseUrl";
import { getCatalogPreviewHomeSections, isCatalogPreviewEnabled, MANGA_PREVIEW_PROVIDER } from "../fixtures/catalogPreview";
import "../styles/Home.css";

function Home(){
    const featuredPanelRef = useScrollParallax<HTMLDivElement>(0.1);
    const previewEnabled = isCatalogPreviewEnabled();
    const previewSections = useMemo(() => previewEnabled ? getCatalogPreviewHomeSections() : null, [previewEnabled]);
    const hasFetched = useRef(false);
    const [popular, setPopular] = useState<Anime[]>([]);
    const [season, setSeason] = useState<Anime[]>([]);
    const [upcoming, setUpcoming] = useState<Anime[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");
    const [featuredImageFailed, setFeaturedImageFailed] = useState(false);
    
    useEffect(() => {
        if (hasFetched.current) return;
        hasFetched.current = true;
        
        const fetchAnimeData = async () => {
            try {
                setIsLoading(true);
                setError("");

                const [popularRes, seasonRes, upcomingRes] = await Promise.allSettled([
                    fetchJsonCached<Anime[]>(`${API_BASE_URL}/popular`, 'popular-v2', 5 * 60 * 1000),
                    fetchJsonCached<Anime[]>(`${API_BASE_URL}/season`, 'season-v2', 5 * 60 * 1000),
                    fetchJsonCached<Anime[]>(`${API_BASE_URL}/upcoming`, 'upcoming-v2', 5 * 60 * 1000)
                ]);

                const responses = [popularRes, seasonRes, upcomingRes];
                const hasAnySuccess = responses.some(
                    (result) => result.status === "fulfilled"
                );

                if (!hasAnySuccess) {
                    throw new Error("No se pudo cargar el catalogo.");
                }

                const [popularData, seasonData, upcomingData] = await Promise.all([
                    popularRes.status === "fulfilled" ? Promise.resolve(popularRes.value) : Promise.resolve([]),
                    seasonRes.status === "fulfilled" ? Promise.resolve(seasonRes.value) : Promise.resolve([]),
                    upcomingRes.status === "fulfilled" ? Promise.resolve(upcomingRes.value) : Promise.resolve([])
                ]);

                setPopular(popularData);
                setSeason(seasonData);
                setUpcoming(upcomingData);

                const failedSections = [
                    popularRes.status !== "fulfilled" ? "popular" : null,
                    seasonRes.status !== "fulfilled" ? "season" : null,
                    upcomingRes.status !== "fulfilled" ? "upcoming" : null
                ].filter(Boolean);

                if (failedSections.length > 0) {
                    setError(`Algunas secciones no cargaron a tiempo: ${failedSections.join(", ")}.`);
                }
            } catch (err) {
                console.error('Error fetching anime: ', err);
                setError("No pudimos cargar el catalogo en este momento.");
            } finally {
                setIsLoading(false);
            }
        };

        fetchAnimeData();
    }, []);

    const featuredAnime = useMemo(() => popular[0] || season[0] || upcoming[0], [popular, season, upcoming]);
    const featuredCount = popular.length + season.length + upcoming.length;
    const popularWithoutFeature = popular.length > 1 && featuredAnime?.id === popular[0]?.id ? popular.slice(1) : popular;
    const heroPanelStyle = featuredAnime?.image && !featuredImageFailed
        ? { "--hero-backdrop": `url("${featuredAnime.image.replace(/["\\]/g, "")}")` } as CSSProperties
        : undefined;

    useEffect(() => setFeaturedImageFailed(false), [featuredAnime?.id]);

    if (isLoading) {
        return (
            <main className="home-page">
                <section className="home-hero home-hero-skeleton">
                    <div className="hero-copy">
                        <div className="skeleton-line skeleton-pill"></div>
                        <div className="skeleton-line skeleton-title"></div>
                        <div className="skeleton-line skeleton-title short"></div>
                        <div className="skeleton-line skeleton-text"></div>
                        <div className="skeleton-line skeleton-text short"></div>
                    </div>
                    <div className="hero-panel-skeleton"></div>
                </section>
                <section className="home-section-shell">
                    <div className="carousel-skeleton-grid">
                        {Array.from({ length: 6 }).map((_, index) => (
                            <div key={index} className="carousel-skeleton-card"></div>
                        ))}
                    </div>
                </section>
            </main>
        );
    }

    if (error && featuredCount === 0 && !previewEnabled) {
        return (
            <main className="home-page">
                <section className="home-hero compact">
                    <div className="hero-copy">
                        <span className="hero-eyebrow">Catálogo no disponible</span>
                        <h1>No pudimos cargar los animes.</h1>
                        <p>{error}</p>
                    </div>
                    <div className="status-card error">
                        <span className="status-label">Error de carga</span>
                        <strong>Inténtalo de nuevo en unos momentos.</strong>
                    </div>
                </section>
            </main>
        );
    }

    return (
        <main className="home-page">
            <section className="home-hero">
                <div className="hero-copy">
                    <span className="hero-eyebrow">Catálogo de anime</span>
                    <h1>Descubre tu próximo anime favorito.</h1>
                    <p>
                        Explora los títulos más populares, los estrenos de temporada y nuevas historias.
                    </p>
                    <div className="hero-actions">
                        {featuredAnime ? <Link to={`/anime/${featuredAnime.id}`} className="hero-primary-action" viewTransition onClick={() => prepareAnimeCoverTransition(document.querySelector(".hero-artwork"), featuredAnime.id)}>Ver ficha destacada</Link> : null}
                        <Link to="/anime" className="hero-secondary-action" viewTransition>Catálogo de anime</Link>
                        <Link to="/manga" className="hero-secondary-action" viewTransition>Catálogo de manga</Link>
                    </div>
                    <div className="hero-stats">
                        <div className="status-card">
                            <span className="status-label">En estas selecciones</span>
                            <strong>{featuredCount} títulos</strong>
                        </div>
                        <div className="status-card muted">
                            <span className="status-label">Anime destacado</span>
                            <strong>{featuredAnime?.title || "Catálogo"}</strong>
                        </div>
                    </div>
                    {error ? (
                        <div className="status-card warning">
                            <span className="status-label">Carga parcial</span>
                            <strong>{error}</strong>
                        </div>
                    ) : null}
                </div>
                <div className="hero-panel" ref={featuredPanelRef} style={heroPanelStyle}>
                    {featuredAnime ? (
                        <>
                            {!featuredImageFailed && featuredAnime.image ? <img src={featuredAnime.image} alt={featuredAnime.title} className="hero-artwork" onError={() => setFeaturedImageFailed(true)} /> : <div className="hero-artwork-fallback" aria-label={`Portada no disponible para ${featuredAnime.title}`} role="img"><span>AnimeRep</span></div>}
                            <div className="hero-panel-overlay"></div>
                            <div className="hero-feature-card">
                                <span className="feature-kicker">Obra destacada</span>
                                <h2>{featuredAnime.title}</h2>
                                <p>
                                    {featuredAnime.synopsis?.slice(0, 180) || "Consulta su ficha para conocer más detalles."}
                                </p>
                            </div>
                        </>
                    ) : (
                        <div className="hero-feature-card fallback">
                            <span className="feature-kicker">Catálogo vacío</span>
                            <h2>Aún no hay títulos disponibles.</h2>
                            <p>Vuelve pronto para descubrir nuevos animes.</p>
                        </div>
                    )}
                </div>
            </section>

            <section className="home-section-shell">
                {previewEnabled ? (
                    <div className="home-preview-notice" role="status">
                        <span className="preview-dot" aria-hidden="true" />
                        <div><strong>Previsualización de desarrollo</strong><p>Las obras y relaciones de lectura son datos de muestra locales; no vienen del proveedor activo ni son información real.</p></div>
                    </div>
                ) : null}
                <AnimeCarousel
                    title="Más populares"
                    description="Títulos con mayor popularidad en el catálogo."
                    animeList={popularWithoutFeature}
                />
                <AnimeCarousel
                    title="Anime de temporada"
                    description="Series que se emiten durante la temporada actual."
                    animeList={season}
                />
                <AnimeCarousel
                    title="Próximos estrenos"
                    description="Animes que llegarán próximamente."
                    animeList={upcoming}
                />
                {previewSections ? (
                    <>
                        <AnimeCarousel title="Muestras de manga" description="Obras de muestra para revisar la presentación de lectura." workList={previewSections.manga} provider={MANGA_PREVIEW_PROVIDER} />
                        <AnimeCarousel title="Muestras de manhwa" description="Formato identificado por los datos de la muestra local." workList={previewSections.manhwa} provider={MANGA_PREVIEW_PROVIDER} />
                        <AnimeCarousel title="Muestras de manhua" description="Formato identificado por los datos de la muestra local." workList={previewSections.manhua} provider={MANGA_PREVIEW_PROVIDER} />
                        <AnimeCarousel title="Muestras de novelas ligeras" description="Otros formatos de lectura incluidos en el fixture." workList={previewSections.novels} provider={MANGA_PREVIEW_PROVIDER} />
                        <AnimeCarousel title="Descubre su obra original" description="Relación de ejemplo SOURCE, solo para previsualización local." workList={previewSections.originals} provider={MANGA_PREVIEW_PROVIDER} />
                        <AnimeCarousel title="Del manga al anime" description="Adaptaciones de ejemplo; no representan relaciones verificadas." workList={previewSections.mangaWithAnimeAdaptation} provider={MANGA_PREVIEW_PROVIDER} />
                    </>
                ) : null}
            </section>
        </main>
    )
}

export default Home;
