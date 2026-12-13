import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import AnimeCarousel from "../components/AnimeCarousel";
import {Anime} from "../types/anime";
import { fetchJsonCached } from "../utils/apiCache";
import { useScrollParallax } from "../hooks/useScrollParallax";
import { prepareAnimeCoverTransition } from "../utils/animeTransitions";
import "../styles/Home.css";

function Home(){
    const featuredPanelRef = useScrollParallax<HTMLDivElement>(0.1);
    const hasFetched = useRef(false);
    const [popular, setPopular] = useState<Anime[]>([]);
    const [season, setSeason] = useState<Anime[]>([]);
    const [upcoming, setUpcoming] = useState<Anime[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");
    
    useEffect(() => {
        if (hasFetched.current) return;
        hasFetched.current = true;
        
        const fetchAnimeData = async () => {
            try {
                setIsLoading(true);
                setError("");

                const [popularRes, seasonRes, upcomingRes] = await Promise.allSettled([
                    fetchJsonCached<Anime[]>('http://localhost:5000/api/popular', 'popular-v2', 5 * 60 * 1000),
                    fetchJsonCached<Anime[]>('http://localhost:5000/api/season', 'season-v2', 5 * 60 * 1000),
                    fetchJsonCached<Anime[]>('http://localhost:5000/api/upcoming', 'upcoming-v2', 5 * 60 * 1000)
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
                        {Array.from({ length: 5 }).map((_, index) => (
                            <div key={index} className="carousel-skeleton-card"></div>
                        ))}
                    </div>
                </section>
            </main>
        );
    }

    if (error && featuredCount === 0) {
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
                        <Link to="/search" className="hero-secondary-action" viewTransition>Explorar catálogo</Link>
                    </div>
                    <div className="hero-stats">
                        <div className="status-card">
                            <span className="status-label">Disponible ahora</span>
                            <strong>{featuredCount} títulos disponibles</strong>
                        </div>
                        <div className="status-card muted">
                            <span className="status-label">Seccion destacada</span>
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
                <div className="hero-panel" ref={featuredPanelRef}>
                    {featuredAnime ? (
                        <>
                            <img src={featuredAnime.image} alt={featuredAnime.title} className="hero-artwork" />
                            <div className="hero-panel-overlay"></div>
                            <div className="hero-feature-card">
                                <span className="feature-kicker">Destacado ahora</span>
                                <h2>{featuredAnime.title}</h2>
                                <p>
                                    {featuredAnime.synopsis?.slice(0, 180) || "Una seleccion destacada para empezar tu siguiente maraton."}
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
                <AnimeCarousel
                    title="Popular ahora"
                    description="Los animes que más están viendo los fans."
                    animeList={popular}
                />
                <AnimeCarousel
                    title="Temporada en curso"
                    description="Nuevos episodios y estrenos de esta temporada."
                    animeList={season}
                />
                <AnimeCarousel
                    title="Próximamente"
                    description="Animes que llegarán próximamente."
                    animeList={upcoming}
                />
            </section>
        </main>
    )
}

export default Home;
