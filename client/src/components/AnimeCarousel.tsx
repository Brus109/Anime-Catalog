import { Swiper, SwiperSlide } from 'swiper/react';
import { Link } from 'react-router-dom';
import { Autoplay, Navigation } from 'swiper/modules';
import 'swiper/css';
import 'swiper/css/navigation';
import '../styles/AnimeCarousel.css';
import {Anime} from "../types/anime";
import { Work } from "../types/work";
import ScrollReveal from "./ScrollReveal";
import { CSSProperties } from "react";
import { useEffect, useState } from "react";
import { prepareAnimeCoverTransition } from "../utils/animeTransitions";
import { prepareWorkCoverTransition } from "../utils/workTransitions";
import { workFormatLabel } from "../utils/workFormatLabels";

type Props = {
  title: string;
  description?: string;
  animeList?: Anime[];
  workList?: Work[];
  provider?: string;
};

type CarouselEntry =
    | { kind: "anime"; key: string; anime: Anime; index: number }
    | { kind: "work"; key: string; work: Work; provider: string; index: number };

function AnimeSlideCard({ anime, index }: { anime: Anime; index: number }) {
    const [imageFailed, setImageFailed] = useState(false);
    const hasImage = Boolean(anime.image) && !imageFailed;
    const statusLabels: Record<string, string> = {
        FINISHED: "Finalizado", RELEASING: "En emisión", NOT_YET_RELEASED: "Próximo", CANCELLED: "Cancelado", HIATUS: "En pausa"
    };
    const status = anime.status ? statusLabels[anime.status] : null;

    return (
        <Link to={`/anime/${anime.id}`} className='slideCard scroll-card' viewTransition onClick={(event) => prepareAnimeCoverTransition(event.currentTarget.querySelector("img"), anime.id)}>
            <div className="imageWrapper">
                {hasImage ? <img src={anime.image} alt={`Portada de ${anime.title}`} loading={index === 0 ? "eager" : "lazy"} onError={() => setImageFailed(true)} /> : <div className="carousel-image-fallback" role="img" aria-label={`Portada no disponible para ${anime.title}`}><span>AnimeRep</span></div>}
                <div className="gradientOverlay"></div>
                <div className="cardMeta">
                    <span className="cardTag">Anime</span>
                    <h3>{anime.title}</h3>
                    <div className="poster-card-facts">
                        {anime.score != null ? <span className="poster-card-score" aria-label={`Puntuación ${anime.score.toFixed(1)}`}>★ {anime.score.toFixed(1)}</span> : null}
                        {anime.year ? <span>{anime.year}</span> : null}
                        {anime.episodes != null ? <span>{anime.episodes} ep.</span> : null}
                        {status ? <span>{status}</span> : null}
                    </div>
                </div>
            </div>
        </Link>
    );
}

function WorkSlideCard({ work, provider, index }: { work: Work; provider: string; index: number }) {
    const [imageFailed, setImageFailed] = useState(false);
    const externalId = work.externalIds.find((item) => item.provider === provider && item.contentType === work.type);
    const detailPath = externalId
        ? work.type === "ANIME" && provider === "anilist"
            ? `/anime/${encodeURIComponent(externalId.value)}`
            : `/works/${encodeURIComponent(provider)}/${work.type.toLowerCase()}/${encodeURIComponent(externalId.value)}`
        : null;
    const statusLabels: Record<string, string> = {
        RELEASING: work.type === "MANGA" ? "En publicación" : "En emisión",
        CURRENTLY_PUBLISHING: "En publicación", CURRENTLY_AIRING: "En emisión",
        FINISHED: "Finalizado", FINISHED_PUBLISHING: "Finalizado", NOT_YET_PUBLISHED: "Próximo",
        NOT_YET_RELEASED: "Próximo", HIATUS: "En pausa", ON_HIATUS: "En pausa", CANCELLED: "Cancelado"
    };
    const format = workFormatLabel(work.format, work.origin?.countryCode);
    const status = work.status ? statusLabels[work.status.toUpperCase()] : null;

    const card = (
        <div className="imageWrapper">
            {work.coverImage && !imageFailed ? <img src={work.coverImage} alt={`Portada de ${work.title}`} loading={index === 0 ? "eager" : "lazy"} onError={() => setImageFailed(true)} /> : <div className="carousel-image-fallback" role="img" aria-label={`Portada no disponible para ${work.title}`}><span>AnimeRep</span></div>}
            <div className="gradientOverlay"></div>
            <div className="cardMeta">
                <span className="cardTag">{work.type === "MANGA" ? "Lectura" : "Anime"}</span>
                <h3>{work.title}</h3>
                <div className="poster-card-facts">
                    {format ? <span className="poster-card-format">{format}</span> : null}
                    {work.score != null ? <span className="poster-card-score" aria-label={`Puntuación ${work.score.toFixed(1)}`}>★ {work.score.toFixed(1)}</span> : null}
                    {work.manga?.chapters != null ? <span>{work.manga.chapters} cap.</span> : null}
                    {work.manga?.volumes != null ? <span>{work.manga.volumes} vol.</span> : null}
                    {work.anime?.episodes != null ? <span>{work.anime.episodes} ep.</span> : null}
                    {status ? <span>{status}</span> : null}
                </div>
            </div>
        </div>
    );

    return (
        detailPath && externalId
            ? <Link to={detailPath} className="slideCard scroll-card" viewTransition onClick={(event) => prepareWorkCoverTransition(event.currentTarget.querySelector("img"), externalId.provider, externalId.contentType, externalId.value)}>{card}</Link>
            : <div className="slideCard scroll-card">{card}</div>
    );
}

function AnimeCarousel({title, description, animeList = [], workList = [], provider}: Props){
    const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const entries: CarouselEntry[] = [
        ...animeList.map((anime, index) => ({ kind: "anime" as const, key: `anime:${anime.id}`, anime, index })),
        ...workList.map((work, index) => {
            const externalId = work.externalIds.find((item) => item.provider === provider && item.contentType === work.type) || work.externalIds[0];
            return {
                kind: "work" as const,
                key: externalId ? `${externalId.provider}:${externalId.contentType}:${externalId.value}` : `work:${work.type}:${work.title}`,
                work,
                provider: provider || externalId?.provider || "",
                index: index + animeList.length
            };
        })
    ];

    useEffect(() => {
        const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
        const updatePreference = () => setPrefersReducedMotion(preference.matches);
        preference.addEventListener("change", updatePreference);
        return () => preference.removeEventListener("change", updatePreference);
    }, []);

    if (!entries.length) return null;

    return (
        <ScrollReveal as="section" className='carousel-section'>
            <div className="carousel-header">
                <div>
                    <span className="carousel-kicker">Selección</span>
                    <h2>{title}</h2>
                </div>
                {description ? <p>{description}</p> : null}
            </div>

            {
                <Swiper 
                    modules={prefersReducedMotion ? [Navigation] : [Autoplay, Navigation]}
                    spaceBetween={14}
                    direction="horizontal"
                    slidesPerView="auto"
                    loop={entries.length > 5}
                    watchOverflow={true}
                    navigation={true}
                    autoplay={prefersReducedMotion ? false : {delay:2800,disableOnInteraction:false}}
                    breakpoints={{
                        640: { spaceBetween: 16 },
                        900: { spaceBetween: 16 },
                        1180: { spaceBetween: 18 },
                        1500: { spaceBetween: 20 }
                    }}
                >
                    {entries.map((entry) => (
                        <SwiperSlide key={entry.key} style={{ "--card-index": entry.index } as CSSProperties}>
                            {entry.kind === "anime"
                                ? <AnimeSlideCard anime={entry.anime} index={entry.index} />
                                : <WorkSlideCard work={entry.work} provider={entry.provider} index={entry.index} />}
                        </SwiperSlide>
                    ))}
                </Swiper>
            }
        </ScrollReveal>
    )

}

export default AnimeCarousel;
