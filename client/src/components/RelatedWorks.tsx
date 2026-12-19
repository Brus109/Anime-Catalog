import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import ScrollReveal from "./ScrollReveal";
import { prepareAnimeCoverTransition } from "../utils/animeTransitions";
import { prepareWorkCoverTransition } from "../utils/workTransitions";
import { Work, WorkRelation, WorkType } from "../types/work";
import { workFormatLabel } from "../utils/workFormatLabels";
import "../styles/RelatedWorks.css";

type RelationCategory =
    | "original" | "animeAdaptations" | "mangaAdaptations" | "otherAdaptations"
    | "sequels" | "prequels" | "spinOffs" | "alternatives" | "sideStories"
    | "remakes" | "summaries" | "other";

type Group = { key: RelationCategory; title: string; priority: number; items: Array<{ relation: WorkRelation; index: number }> };

const CATEGORY_META: Record<RelationCategory, { title: string; priority: number }> = {
    original: { title: "Obra original", priority: 0 },
    animeAdaptations: { title: "Adaptaciones al anime", priority: 1 },
    mangaAdaptations: { title: "Adaptaciones a manga", priority: 2 },
    otherAdaptations: { title: "Adaptaciones a otros formatos", priority: 3 },
    sequels: { title: "Secuelas", priority: 4 },
    prequels: { title: "Precuelas", priority: 5 },
    spinOffs: { title: "Spin-offs", priority: 6 },
    alternatives: { title: "Historias alternativas", priority: 7 },
    sideStories: { title: "Historias secundarias", priority: 8 },
    remakes: { title: "Remakes", priority: 9 },
    summaries: { title: "Resúmenes", priority: 10 },
    other: { title: "Otras obras relacionadas", priority: 11 }
};

const STATUS_LABELS: Record<string, string> = {
    FINISHED: "Finalizado", FINISHED_PUBLISHING: "Finalizado", RELEASING: "En emisión",
    CURRENTLY_PUBLISHING: "En publicación", NOT_YET_RELEASED: "Próximo", NOT_YET_PUBLISHED: "Próximo",
    HIATUS: "En pausa", ON_HIATUS: "En pausa", CANCELLED: "Cancelado"
};

const MANGA_STATUS_LABELS: Record<string, string> = {
    FINISHED: "Finalizado", FINISHED_PUBLISHING: "Finalizado", RELEASING: "En publicación",
    CURRENTLY_PUBLISHING: "En publicación", NOT_YET_PUBLISHED: "Próximo", HIATUS: "En pausa",
    ON_HIATUS: "En pausa", CANCELLED: "Cancelado"
};

export function classifyWorkRelation(relationType: string, sourceType: WorkType, related: Work): RelationCategory {
    const kind = relationType.toUpperCase();
    const targetFormat = related.format?.toUpperCase();
    if (sourceType === "UNKNOWN" || related.type === "UNKNOWN") return "other";
    const adaptationCategory = (): RelationCategory => {
        if (related.type === "ANIME") return "animeAdaptations";
        if (related.type === "MANGA" && (!targetFormat || targetFormat === "MANGA" || targetFormat === "ONE_SHOT")) return "mangaAdaptations";
        if (related.type === "MANGA") return "otherAdaptations";
        return "other";
    };

    // Relation types describe the target relative to the source work.
    if (kind === "SOURCE" || kind === "PARENT") return "original";
    if (kind === "ADAPTATION") return adaptationCategory();
    if (kind === "SEQUEL") return "sequels";
    if (kind === "PREQUEL") return "prequels";
    if (kind === "SPIN_OFF") return "spinOffs";
    if (kind === "ALTERNATIVE") return "alternatives";
    if (kind === "SIDE_STORY") return "sideStories";
    if (kind === "REMAKE") return "remakes";
    if (kind === "SUMMARY") return "summaries";
    if (kind === "OTHER" || kind === "UNKNOWN" || kind === "CHARACTER" || kind === "COMPILATION" || kind === "CONTAINS") return "other";
    // Keep future/ambiguous contract values visible, but do not infer a relation from titles.
    return "other";
}

function formatFor(work: Work): string | null {
    if (work.type === "ANIME") return workFormatLabel(work.format, work.origin?.countryCode) || "Anime";
    if (work.type === "MANGA") return workFormatLabel(work.format, work.origin?.countryCode) || "Lectura";
    return workFormatLabel(work.format);
}

function identity(work: Work, provider?: string): string | null {
    const id = work.externalIds.find((candidate) => candidate.provider === provider && candidate.contentType === work.type)
        || work.externalIds.find((candidate) => candidate.contentType === work.type)
        || work.externalIds[0];
    return id ? `${id.provider}:${id.contentType}:${id.value}` : null;
}

function RelatedWorkCard({ relation, provider, supportedTypes, index }: { relation: WorkRelation; provider: string; supportedTypes?: WorkType[]; index: number }) {
    const [imageFailed, setImageFailed] = useState(false);
    const work = relation.work;
    const externalId = work.externalIds.find((candidate) => candidate.provider === provider && candidate.contentType === work.type)
        || work.externalIds[0];
    const legacyAnime = externalId?.provider === "anilist" && externalId.contentType === "ANIME";
    const typeCanOpen = !supportedTypes || supportedTypes.includes(work.type);
    const href = externalId && typeCanOpen && (externalId.contentType === "ANIME" || externalId.contentType === "MANGA")
        ? legacyAnime
            ? `/anime/${encodeURIComponent(externalId.value)}`
            : `/works/${encodeURIComponent(externalId.provider)}/${externalId.contentType.toLowerCase()}/${encodeURIComponent(externalId.value)}`
        : null;
    const year = work.anime?.year || work.manga?.publishingStart?.match(/\d{4}/)?.[0] || null;
    const statusLabels = work.type === "MANGA" ? MANGA_STATUS_LABELS : STATUS_LABELS;
    const status = work.status ? statusLabels[work.status.toUpperCase()] || work.status.replace(/_/g, " ").toLowerCase() : null;
    const format = formatFor(work);
    const image = work.coverImage && !imageFailed
        ? <img src={work.coverImage} alt={`Portada de ${work.title}`} loading="lazy" className="related-work-cover" onError={() => setImageFailed(true)} />
        : <div className="related-work-cover is-placeholder" aria-label="Portada no disponible"><span>AR</span></div>;
    const onClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
        const cover = event.currentTarget.querySelector("img");
        if (legacyAnime && Number.isSafeInteger(Number(externalId?.value))) {
            prepareAnimeCoverTransition(cover, Number(externalId?.value));
        } else if (externalId) {
            prepareWorkCoverTransition(cover, externalId.provider, externalId.contentType, externalId.value);
        }
    };

    return (
        <article className={`related-work-card${href ? " is-interactive" : ""}`} style={{ "--relation-index": index } as React.CSSProperties}>
            {href ? <Link className="related-work-link" to={href} viewTransition onClick={onClick} aria-label={`Ver ${work.title}`}>{image}</Link> : image}
            <div className="related-work-copy">
                <div className="related-work-badges">
                    {format ? <span className="relation-format">{format}</span> : null}
                </div>
                {href ? <Link className="related-work-title" to={href} viewTransition onClick={onClick}>{work.title}</Link> : <h3 className="related-work-title">{work.title}</h3>}
                <div className="related-work-meta">
                    {work.score != null ? <span>{work.score.toFixed(1)} / 10</span> : null}
                    {status ? <span>{status}</span> : null}
                    {year ? <span>{year}</span> : null}
                </div>
                {!href && externalId && !typeCanOpen ? <small className="related-work-unavailable">Relación verificada; esta fuente no ofrece ficha para este formato</small> : null}
            </div>
        </article>
    );
}

function RelatedWorks({ sourceType, provider, supportedTypes, relations, title = "Obras relacionadas" }: { sourceType: WorkType; provider: string; supportedTypes?: WorkType[]; relations: WorkRelation[]; title?: string }) {
    const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
    const [showAll, setShowAll] = useState<Record<string, boolean>>({});
    const groups = useMemo(() => {
        const seen = new Set<string>();
        const grouped = new Map<RelationCategory, Group>();

        relations.forEach((relation, index) => {
            const key = identity(relation.work, provider);
            if (key && seen.has(key)) return;
            if (key) seen.add(key);
            const category = classifyWorkRelation(relation.relationType, sourceType, relation.work);
            const meta = CATEGORY_META[category];
            const group = grouped.get(category) || { key: category, ...meta, items: [] };
            group.items.push({ relation, index });
            grouped.set(category, group);
        });

        return Array.from(grouped.values()).sort((left, right) => left.priority - right.priority);
    }, [provider, relations, sourceType]);

    if (!groups.length) return null;

    return (
        <ScrollReveal as="section" className="related-works-section">
            <div className="related-works-heading">
                <div><span className="detail-section-label">Universo conectado</span><h2>{title}</h2></div>
                <span>{groups.reduce((count, group) => count + group.items.length, 0)} {groups.reduce((count, group) => count + group.items.length, 0) === 1 ? "relación" : "relaciones"}</span>
            </div>
            <div className="related-works-groups">
                {groups.map((group) => {
                    const expanded = expandedGroups[group.key] !== false;
                    const items = showAll[group.key] ? group.items : group.items.slice(0, 6);
                    const contentId = `related-group-${group.key}`;
                    return (
                        <div className={`relation-group${group.priority <= 3 ? " is-primary" : ""}`} key={group.key} role="group" aria-label={group.title}>
                            <button type="button" className="relation-group-trigger" aria-expanded={expanded} aria-controls={contentId} onClick={() => setExpandedGroups((current) => ({ ...current, [group.key]: !expanded }))}>
                                <h3>{group.title}</h3><small>{group.items.length}</small><span aria-hidden="true" className="relation-group-icon">+</span>
                            </button>
                            {expanded ? <div className="relation-group-content" id={contentId}>
                                <div className="relation-group-grid">
                                    {items.map(({ relation, index }) => <RelatedWorkCard key={identity(relation.work, provider) || `${group.key}-${index}`} relation={relation} provider={provider} supportedTypes={supportedTypes} index={Math.min(index, 8)} />)}
                                </div>
                                {group.items.length > 6 ? <button type="button" className="relation-group-toggle" onClick={() => setShowAll((current) => ({ ...current, [group.key]: !current[group.key] }))}>{showAll[group.key] ? "Mostrar menos" : `Ver ${group.items.length - 6} más`}</button> : null}
                            </div> : null}
                        </div>
                    );
                })}
            </div>
        </ScrollReveal>
    );
}

export default RelatedWorks;
