import { LibraryEntry, LibraryStatus } from '../types/library';

const PREVIEW_PROVIDER = 'animerep-library-preview';

function cover(title: string, color: string, accent: string) {
    const safeTitle = title.replace(/[<>&]/g, '').slice(0, 30);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600"><defs><linearGradient id="g" x2="0.8" y2="1"><stop stop-color="${color}"/><stop offset="1" stop-color="#111724"/></linearGradient><radialGradient id="r"><stop stop-color="${accent}" stop-opacity=".85"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient></defs><path fill="url(#g)" d="M0 0h400v600H0z"/><circle cx="280" cy="170" r="230" fill="url(#r)"/><path d="M0 450 400 260v340H0" fill="#080b12" fill-opacity=".58"/><text x="30" y="510" fill="#f3f4ef" font-family="sans-serif" font-size="25" font-weight="700">${safeTitle}</text><text x="30" y="550" fill="#ffb29c" font-family="sans-serif" font-size="12" letter-spacing="4">ANIMEREP · MUESTRA</text></svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function fixture(
    id: string,
    type: 'ANIME' | 'MANGA' | 'UNKNOWN',
    format: string | null,
    title: string,
    status: LibraryStatus,
    options: { favorite?: boolean; pending?: boolean; image?: string | null; year?: number } = {}
): LibraryEntry {
    const pending = options.pending ?? false;
    return {
        id: `demo-entry-${id}`,
        workId: pending ? null : `demo-work-${id}`,
        animeId: type === 'ANIME' || type === 'UNKNOWN' ? Number(id.replace(/\D/g, '')) || null : null,
        type,
        format,
        externalIds: pending || type === 'UNKNOWN' ? [] : [{ provider: PREVIEW_PROVIDER, contentType: type, value: `demo-${id}` }],
        resolutionStatus: pending || type === 'UNKNOWN' ? 'pending_resolution' : 'resolved',
        title,
        image: options.image === undefined ? cover(title, '#432c44', '#f2775c') : options.image,
        status,
        favorite: options.favorite ?? false,
        createdAt: '2026-12-01T12:00:00.000Z',
        updatedAt: '2026-12-10T12:00:00.000Z',
        source: 'preview'
    };
}

export const libraryPreviewEntries: LibraryEntry[] = [
    fixture('a1', 'ANIME', 'TV', 'Muestra: La ciudad de papel', 'want_to_watch', { favorite: true }),
    fixture('a2', 'ANIME', 'MOVIE', 'Muestra: Un verano en órbita', 'watched', { year: 2025 }),
    fixture('a3', 'ANIME', 'TV', 'Muestra: Ecos del norte', 'watching', { image: null }),
    fixture('m1', 'MANGA', 'MANGA', 'Muestra: El jardín de tinta', 'watching', { favorite: true }),
    fixture('h1', 'MANGA', 'MANHWA', 'Muestra: Después de la lluvia', 'watched'),
    fixture('c1', 'MANGA', 'MANHUA', 'Muestra: Las montañas rojas', 'dropped'),
    fixture('n1', 'MANGA', 'NOVEL', 'Muestra: La biblioteca sumergida', 'want_to_watch'),
    fixture('old1', 'UNKNOWN', null, 'Registro histórico de ejemplo', 'watched', { pending: true }),
    fixture('old2', 'ANIME', null, 'Otra entrada sin identidad verificada', 'watching', { pending: true, image: null })
];

export const emptyLibraryPreviewEntries: LibraryEntry[] = [];
