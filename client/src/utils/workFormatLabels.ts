export const WORK_FORMAT_LABELS: Record<string, string> = {
    TV: 'Serie', TV_SHORT: 'Serie corta', MOVIE: 'Película', SPECIAL: 'Especial', OVA: 'OVA', ONA: 'ONA', MUSIC: 'Musical',
    MANGA: 'Manga', MANHWA: 'Manhwa', MANHUA: 'Manhua', NOVEL: 'Novela', LIGHT_NOVEL: 'Novela ligera',
    ONE_SHOT: 'One-shot', DOUJINSHI: 'Doujinshi', UNKNOWN: 'Formato no especificado'
};

export function workFormatLabel(format?: string | null, countryOfOrigin?: string | null): string | null {
    if (!format || format === 'UNKNOWN') return null;
    const normalized = format.toUpperCase();
    if (normalized === 'MANGA') {
        const country = countryOfOrigin?.toUpperCase();
        if (country === 'KR') return 'Manhwa';
        if (country === 'CN') return 'Manhua';
        if (country === 'JP') return 'Manga';
        return 'Manga';
    }
    return WORK_FORMAT_LABELS[normalized] || format.replace(/_/g, ' ').toLowerCase();
}
