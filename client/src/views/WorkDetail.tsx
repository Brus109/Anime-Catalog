import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import ScrollReveal from "../components/ScrollReveal";
import RelatedWorks from "../components/RelatedWorks";
import WorkLibraryActions from "../components/WorkLibraryActions";
import WorkReviewSection from "../components/WorkReviewSection";
import { fetchJsonCached } from "../utils/apiCache";
import { prepareWorkCoverTransition, workCoverTransitionName } from "../utils/workTransitions";
import { Work, WorkRecommendationsResponse, WorkRelation, WorkRelationsResponse, WorkType } from "../types/work";
import { workFormatLabel } from "../utils/workFormatLabels";
import { getCatalogPreviewRelations, getCatalogPreviewWork, isCatalogPreviewEnabled, MANGA_PREVIEW_PROVIDER } from "../fixtures/catalogPreview";
import "../styles/AnimeDetail.css";
import "../styles/WorkDetail.css";

const API_BASE_URL = process.env.REACT_APP_API_URL?.replace(/\/$/, "") || "http://localhost:5000/api";

const STATUS_LABELS: Record<string, string> = {
    FINISHED: "Finalizado", FINISHED_PUBLISHING: "Publicación finalizada", RELEASING: "En publicación",
    CURRENTLY_PUBLISHING: "En publicación", NOT_YET_RELEASED: "Próximo", NOT_YET_PUBLISHED: "Próximo",
    HIATUS: "En pausa", ON_HIATUS: "En pausa", CANCELLED: "Cancelado"
};

const SEASON_LABELS: Record<string, string> = { SPRING: "Primavera", SUMMER: "Verano", FALL: "Otoño", WINTER: "Invierno" };

function animeSeasonLabel(season?: string | null, year?: number | null): string {
    const translatedSeason = season ? SEASON_LABELS[season.toUpperCase()] || season : null;
    return [translatedSeason, year].filter(Boolean).join(" ");
}

function formatDate(value?: string | null): string | null {
    if (!value) return null;
    const match = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?/.exec(value);
    if (!match) return value;
    if (!match[2]) return match[1];
    return `${match[3] ? `${match[3]}/` : ""}${match[2]}/${match[1]}`;
}

function typeLabel(type: WorkType): string {
    if (type === "ANIME") return "Anime";
    if (type === "MANGA") return "Lectura";
    return "Obra";
}

function WorkDetailSkeleton() {
    return (
        <main className="anime-detail-page work-detail-page" aria-label="Cargando detalles" aria-busy="true">
            <div className="anime-detail-shell">
                <div className="work-detail-skeleton-hero"><div /><section><i /><i /><i /><i /></section></div>
                <div className="work-detail-skeleton-panels"><i /><i /></div>
            </div>
        </main>
    );
}

function WorkLinkCard({ work, provider, eyebrow, index }: { work: Work; provider: string; eyebrow: string; index: number }) {
    const externalId = work.externalIds.find((candidate) => candidate.provider === provider && candidate.contentType === work.type)
        || work.externalIds[0];
    const href = externalId
        ? `/works/${encodeURIComponent(externalId.provider)}/${externalId.contentType.toLowerCase()}/${encodeURIComponent(externalId.value)}`
        : null;
    const [imageFailed, setImageFailed] = useState(false);
    const cover = work.coverImage && !imageFailed;
    const card = (
        <article className="work-detail-related-card" style={{ "--relation-index": index } as React.CSSProperties}>
            {cover ? <img src={work.coverImage!} alt={`Portada de ${work.title}`} loading="lazy" onError={() => setImageFailed(true)} /> : <div className="work-detail-related-fallback" aria-hidden="true">AR</div>}
            <div className="work-detail-related-copy">
                <span>{eyebrow}</span>
                <small>{work.type === "MANGA" ? workFormatLabel(work.format, work.origin?.countryCode) || "Lectura" : typeLabel(work.type)}</small>
                <h3>{work.title}</h3>
            </div>
            {href ? <Link className="work-detail-card-link" to={href} aria-label={`Ver detalles de ${work.title}`} viewTransition onClick={(event) => prepareWorkCoverTransition(event.currentTarget.closest(".work-detail-related-card")?.querySelector("img") || null, externalId!.provider, externalId!.contentType, externalId!.value)} /> : null}
        </article>
    );
    return card;
}

function WorkDetail() {
    const { provider = "", type: rawType = "", id = "" } = useParams();
    const type = rawType.toUpperCase() as WorkType;
    const validIdentity = /^[A-Za-z0-9_-]{1,64}$/.test(provider) && (type === "ANIME" || type === "MANGA") && Boolean(id) && id.length <= 128;
    const previewEnabled = isCatalogPreviewEnabled();
    const [work, setWork] = useState<Work | null>(null);
    const [relations, setRelations] = useState<WorkRelation[]>([]);
    const [relatedSupportedTypes, setRelatedSupportedTypes] = useState<WorkType[] | undefined>();
    const [recommendations, setRecommendations] = useState<Work[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");
    const [coverFailed, setCoverFailed] = useState(false);
    const heroRef = useRef<HTMLElement | null>(null);

    useEffect(() => {
        const hero = heroRef.current?.querySelector<HTMLElement>(".work-detail-hero");
        if (!hero || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        let frame = 0;
        const updateParallax = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => {
                const offset = Math.max(-18, Math.min(18, hero.getBoundingClientRect().top * -0.025));
                hero.style.setProperty("--work-parallax-y", `${offset}px`);
            });
        };
        updateParallax();
        window.addEventListener("scroll", updateParallax, { passive: true });
        return () => { cancelAnimationFrame(frame); window.removeEventListener("scroll", updateParallax); };
    }, [work?.externalIds]);

    useEffect(() => {
        const controller = new AbortController();
        let current = true;
        const identity = `${provider}:${type}:${id}`;

        if (!validIdentity) {
            setError("La identidad de esta obra no es válida.");
            setIsLoading(false);
            return () => controller.abort();
        }

        const base = `${API_BASE_URL}/works/${encodeURIComponent(provider)}/${type.toLowerCase()}/${encodeURIComponent(id)}`;
        setWork(null);
        setCoverFailed(false);
        setRelations([]);
        setRelatedSupportedTypes(undefined);
        setRecommendations([]);
        setError("");
        setIsLoading(true);

        if (previewEnabled && provider === MANGA_PREVIEW_PROVIDER) {
            const previewTimer = window.setTimeout(() => {
                if (!current) return;
                const fixture = getCatalogPreviewWork(type, id);
                if (!fixture) {
                    setError("Esta obra no existe en el catálogo de muestra.");
                } else {
                    setWork(fixture);
                    const related = getCatalogPreviewRelations(type, id);
                    setRelations(related.relations);
                    setRelatedSupportedTypes(related.supportedTypes);
                }
                setIsLoading(false);
            }, 180);
            return () => { current = false; window.clearTimeout(previewTimer); controller.abort(); };
        }

        Promise.allSettled([
            fetchJsonCached<Work>(base, `work-detail-${identity}`, 10 * 60 * 1000, controller.signal),
            fetchJsonCached<WorkRelationsResponse>(`${base}/relations`, `work-relations-${identity}`, 10 * 60 * 1000, controller.signal),
            fetchJsonCached<WorkRecommendationsResponse>(`${base}/recommendations`, `work-recommendations-${identity}`, 10 * 60 * 1000, controller.signal)
        ]).then(([detailResult, relationsResult, recommendationsResult]) => {
            if (!current) return;
            if (detailResult.status === "rejected") {
                setError(detailResult.reason instanceof Error ? detailResult.reason.message : "No pudimos cargar esta obra.");
            } else {
                setWork(detailResult.value);
            }
            if (relationsResult.status === "fulfilled" && Array.isArray(relationsResult.value.relations)) {
                setRelations(relationsResult.value.relations);
                setRelatedSupportedTypes(relationsResult.value.supportedTypes);
            }
            if (recommendationsResult.status === "fulfilled" && Array.isArray(recommendationsResult.value.recommendations)) {
                setRecommendations(recommendationsResult.value.recommendations);
            }
            setIsLoading(false);
        });

        return () => { current = false; controller.abort(); };
    }, [id, previewEnabled, provider, type, validIdentity]);

    const externalId = useMemo(() => work?.externalIds.find((item) => item.provider === provider && item.contentType === type), [provider, type, work]);
    const format = workFormatLabel(work?.format, work?.origin?.countryCode);
    const status = work?.status ? STATUS_LABELS[work.status.toUpperCase()] || work.status.replace(/_/g, " ").toLowerCase() : null;
    const manga = work?.manga;
    const anime = work?.anime;
    const facts = work ? [
        ...(work.score != null ? [{ label: "Puntuación externa", value: work.score.toFixed(2) }] : []),
        ...(work.popularity != null ? [{ label: "Popularidad", value: work.popularity.toLocaleString("es-MX") }] : []),
        ...(status ? [{ label: "Estado", value: status }] : []),
        ...(manga?.chapters != null ? [{ label: "Capítulos", value: manga.chapters.toLocaleString("es-MX") }] : []),
        ...(manga?.volumes != null ? [{ label: "Volúmenes", value: manga.volumes.toLocaleString("es-MX") }] : []),
        ...(anime?.episodes != null ? [{ label: "Episodios", value: anime.episodes.toLocaleString("es-MX") }] : []),
        ...(anime?.durationMinutes != null ? [{ label: "Duración", value: `${anime.durationMinutes} min por episodio` }] : []),
        ...(anime?.season || anime?.year ? [{ label: "Emisión", value: animeSeasonLabel(anime.season, anime.year) }] : []),
        ...(format ? [{ label: "Formato", value: format }] : [])
    ] : [];

    if (isLoading) return <WorkDetailSkeleton />;

    if (error || !work) {
        const unavailable = /provider|support|not available|no disponible|no soporta/i.test(error);
        return (
            <main className="anime-detail-page work-detail-page">
                <section className="anime-detail-shell anime-detail-error" role="alert">
                    <span className="detail-eyebrow">{unavailable ? "Fuente no disponible" : "Ficha de la obra"}</span>
                    <h1>{unavailable ? "Esta obra no está disponible en la fuente activa." : "No pudimos cargar esta ficha."}</h1>
                    <p>{unavailable ? "El proveedor seleccionado todavía no ofrece este formato. No se consultaron fuentes alternativas." : error || "Inténtalo de nuevo más tarde."}</p>
                    <Link className="work-detail-back" to="/search">Volver al catálogo</Link>
                </section>
            </main>
        );
    }

    const transitionName = externalId ? workCoverTransitionName(externalId.provider, externalId.contentType, externalId.value) : undefined;
    const heroImage = work.bannerImage || (!coverFailed ? work.coverImage : null) || "";
    const dateStart = formatDate(work.type === "MANGA" ? manga?.publishingStart : anime?.airingStart);
    const dateEnd = formatDate(work.type === "MANGA" ? manga?.publishingEnd : anime?.airingEnd);
    const authors = Array.from(new Set(manga?.authors || []));
    const illustrators = Array.from(new Set(manga?.illustrators || []));

    return (
        <main ref={heroRef} className="anime-detail-page work-detail-page">
            <div className="anime-detail-shell">
                {previewEnabled && provider === MANGA_PREVIEW_PROVIDER ? <div className="catalog-preview-notice work-preview-notice" role="status"><span className="preview-dot" /><div><strong>Vista de desarrollo · proveedor simulado</strong><p>Esta ficha y sus relaciones son fixtures locales; no representan información real.</p></div></div> : null}
                <ScrollReveal as="section" className="detail-hero work-detail-hero" style={{ "--detail-backdrop": heroImage ? `url(${JSON.stringify(heroImage)})` : "none" } as React.CSSProperties}>
                    <div className="detail-poster-column">
                        <div className={`detail-poster-frame work-detail-poster-frame${work.coverImage && !coverFailed ? "" : " is-empty"}`}>
                            {work.coverImage && !coverFailed ? <img src={work.coverImage} alt={`Portada de ${work.title}`} className="detail-poster work-detail-poster" style={transitionName ? { viewTransitionName: transitionName } : undefined} onError={() => setCoverFailed(true)} /> : <span>Portada no disponible</span>}
                        </div>
                    </div>
                    <div className="detail-copy-column work-detail-copy">
                <span className="detail-eyebrow">{typeLabel(work.type)}{work.origin?.label ? ` · ${work.origin.label}` : ""}</span>
                        <h1 className="detail-title">{work.title}</h1>
                        {format ? <p className="detail-subtitle">{format}</p> : null}
                        {work.alternativeTitles?.length ? <p className="work-detail-alternatives"><span>También conocida como</span> {work.alternativeTitles.join(" · ")}</p> : null}
                        {work.genres?.length || work.tags?.length ? <div className="detail-chip-row">{[...(work.genres || []), ...(work.tags || [])].filter((value, index, all) => all.indexOf(value) === index).map((tag) => <span key={tag} className="detail-chip">{tag}</span>)}</div> : null}
                        {facts.length ? <div className="detail-fact-grid work-detail-facts">{facts.map((fact) => <article key={fact.label} className="detail-fact-card"><span>{fact.label}</span><strong>{fact.value}</strong></article>)}</div> : null}
                        <WorkLibraryActions work={work} externalId={externalId} />
                        <WorkReviewSection externalId={externalId} fixture={previewEnabled && provider === MANGA_PREVIEW_PROVIDER} />
                    </div>
                </ScrollReveal>

                <div className="detail-content-grid work-detail-content">
                    {work.synopsis ? <ScrollReveal as="section" className="detail-panel"><span className="detail-section-label">Sinopsis</span><h2>Sobre la obra</h2><p>{work.synopsis}</p></ScrollReveal> : null}
                    <ScrollReveal as="aside" className="detail-sidebar work-detail-sidebar">
                        {authors.length || illustrators.length || manga?.publisher || manga?.magazine || anime?.studios?.length || dateStart || dateEnd ? <article className="detail-panel"><span className="detail-section-label">{work.type === "ANIME" ? "Producción y emisión" : "Publicación"}</span><ul className="detail-list">
                            {authors.length ? <li><span>Autor</span><strong>{authors.join(", ")}</strong></li> : null}
                            {illustrators.length ? <li><span>Ilustrador</span><strong>{illustrators.join(", ")}</strong></li> : null}
                            {manga?.publisher ? <li><span>Editorial</span><strong>{manga.publisher}</strong></li> : null}
                            {manga?.magazine ? <li><span>Revista</span><strong>{manga.magazine}</strong></li> : null}
                            {anime?.studios?.length ? <li><span>Estudios</span><strong>{anime.studios.join(", ")}</strong></li> : null}
                            {dateStart || dateEnd ? <li><span>{work.type === "ANIME" ? "Emisión" : "Publicación"}</span><strong>{[dateStart, dateEnd].filter(Boolean).join(" – ")}</strong></li> : null}
                        </ul></article> : null}
                        {work.genres?.length || work.tags?.length ? <article className="detail-panel"><span className="detail-section-label">Géneros y temas</span><div className="detail-tag-grid">{[...(work.genres || []), ...(work.tags || [])].filter((value, index, all) => all.indexOf(value) === index).map((tag) => <span key={tag} className="detail-tag">{tag}</span>)}</div></article> : null}
                    </ScrollReveal>
                </div>

                {relations.length ? <RelatedWorks sourceType={work.type} provider={provider} supportedTypes={relatedSupportedTypes} relations={relations} /> : null}

                {recommendations.length ? <ScrollReveal as="section" className="related-anime-section work-detail-related-section"><div className="related-anime-heading"><div><span className="detail-section-label">Para descubrir</span><h2>Recomendaciones</h2></div><p>Se muestran aparte de las relaciones entre obras.</p></div><div className="work-detail-related-grid">{recommendations.map((item, index) => <WorkLinkCard key={item.externalIds.map((external) => `${external.provider}:${external.contentType}:${external.value}`).join("|")} work={item} provider={provider} eyebrow="Recomendación" index={index} />)}</div></ScrollReveal> : null}
            </div>
        </main>
    );
}

export default WorkDetail;
