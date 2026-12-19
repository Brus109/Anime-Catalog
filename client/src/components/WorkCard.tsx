import { useState } from "react";
import { Link } from "react-router-dom";
import ScrollReveal from "./ScrollReveal";
import { Work } from "../types/work";
import { prepareAnimeCoverTransition } from "../utils/animeTransitions";
import { prepareWorkCoverTransition } from "../utils/workTransitions";
import { workFormatLabel } from "../utils/workFormatLabels";
import "../styles/WorkCard.css";

const STATUS_LABELS: Record<string, string> = {
    FINISHED: "Finalizado",
    FINISHED_AIRING: "Finalizado",
    FINISHED_PUBLISHING: "Finalizado",
    RELEASING: "En emisión",
    CURRENTLY_AIRING: "En emisión",
    CURRENTLY_PUBLISHING: "En publicación",
    NOT_YET_RELEASED: "Próximo",
    NOT_YET_AIRING: "Próximo",
    NOT_YET_PUBLISHED: "Próximo",
    HIATUS: "En pausa",
    ON_HIATUS: "En pausa",
    CANCELLED: "Cancelado"
};

const MANGA_STATUS_LABELS: Record<string, string> = {
    FINISHED: "Finalizado", FINISHED_PUBLISHING: "Finalizado", RELEASING: "En publicación",
    CURRENTLY_PUBLISHING: "En publicación", NOT_YET_PUBLISHED: "Próximo", HIATUS: "En pausa",
    ON_HIATUS: "En pausa", CANCELLED: "Cancelado"
};

type Props = {
    work: Work;
    provider: string;
    index: number;
    interactive?: boolean;
};

function WorkCard({ work, provider, index, interactive = true }: Props) {
    const [imageFailed, setImageFailed] = useState(false);
    const externalId = work.externalIds.find((item) => item.provider === provider && item.contentType === work.type);
    const canOpen = interactive && (work.type === "ANIME" || work.type === "MANGA") && Boolean(externalId);
    const isLegacyAnimeRoute = work.type === "ANIME" && provider === "anilist" && Boolean(externalId);
    const detailPath = externalId
        ? isLegacyAnimeRoute
            ? `/anime/${encodeURIComponent(externalId.value)}`
            : `/works/${encodeURIComponent(externalId.provider)}/${externalId.contentType.toLowerCase()}/${encodeURIComponent(externalId.value)}`
        : "";
    const formatLabel = workFormatLabel(work.format, work.origin?.countryCode);
    const statusLabels = work.type === "MANGA" ? MANGA_STATUS_LABELS : STATUS_LABELS;
    const status = work.status ? statusLabels[work.status.toUpperCase()] || null : null;
    const metadata = work.type === "ANIME"
        ? [work.anime?.episodes != null ? `${work.anime.episodes} episodios` : null, work.anime?.year ?? null]
        : [work.manga?.chapters != null ? `${work.manga.chapters} capítulos` : null, work.manga?.volumes != null ? `${work.manga.volumes} volúmenes` : null];
    const image = work.coverImage && !imageFailed;

    return (
        <ScrollReveal
            as="article"
            className="work-card-reveal"
            delay={Math.min(index, 7) * 42}
            style={{ "--work-index": index } as React.CSSProperties}
        >
            <div className="work-card">
                <div className="work-card-cover">
                    {image ? (
                        <img src={work.coverImage!} alt={`Portada de ${work.title}`} loading="lazy" onError={() => setImageFailed(true)} />
                    ) : (
                        <div className="work-card-cover-fallback" aria-label="Portada no disponible">
                            <span>{work.type === "MANGA" ? "Lectura" : "AnimeRep"}</span>
                        </div>
                    )}
                    <div className="work-card-cover-shade" />
                    <div className="work-card-tags">
                        <span className="work-type-tag">{work.type === "MANGA" ? "Lectura" : "Anime"}</span>
                        {formatLabel ? <span className="work-format-tag">{formatLabel}</span> : null}
                    </div>
                </div>
                <div className="work-card-copy">
                    <h2 title={work.title}>{work.title}</h2>
                    {metadata.some((item) => item !== null && item !== undefined) || status ? (
                        <div className="work-card-metadata">
                            {metadata.filter((item): item is string | number => item !== null && item !== undefined).map((item) => (
                                <span key={String(item)}>{item}</span>
                            ))}
                            {status ? <span>{status}</span> : null}
                        </div>
                    ) : null}
                    {work.genres?.length ? <p className="work-card-genres">{work.genres.slice(0, 3).join(" · ")}</p> : null}
                    {canOpen && externalId ? (
                        <Link
                            to={detailPath}
                            className="work-card-action"
                            viewTransition
                            onClick={(event) => {
                                const image = event.currentTarget.closest(".work-card")?.querySelector("img") || null;
                                if (isLegacyAnimeRoute) {
                                    const id = Number(externalId.value);
                                    if (Number.isSafeInteger(id)) prepareAnimeCoverTransition(image, id);
                                } else {
                                    prepareWorkCoverTransition(image, externalId.provider, externalId.contentType, externalId.value);
                                }
                            }}
                        >
                            Ver {work.type === "ANIME" ? "anime" : "obra"} <span aria-hidden="true">↗</span>
                        </Link>
                    ) : (
                        <span className="work-card-action work-card-action-muted">{interactive ? "Detalles próximamente" : "Vista previa"}</span>
                    )}
                </div>
            </div>
        </ScrollReveal>
    );
}

export default WorkCard;
