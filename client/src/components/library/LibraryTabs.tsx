import { LibraryEntry } from '../../types/library';

export type LibraryCategory = 'all' | 'anime' | 'manga' | 'manhwa' | 'manhua' | 'novel' | 'pending';

const CATEGORIES: Array<{ key: LibraryCategory; label: string }> = [
    { key: 'all', label: 'Todo' },
    { key: 'anime', label: 'Anime' },
    { key: 'manga', label: 'Manga' },
    { key: 'manhwa', label: 'Manhwa' },
    { key: 'manhua', label: 'Manhua' },
    { key: 'novel', label: 'Novelas' },
    { key: 'pending', label: 'Por verificar' }
];

export function filterLibraryEntries(entries: LibraryEntry[], category: LibraryCategory): LibraryEntry[] {
    switch (category) {
        case 'anime': return entries.filter((entry) => entry.type === 'ANIME');
        case 'manga': return entries.filter((entry) => entry.type === 'MANGA' && ['MANGA', 'ONE_SHOT', 'DOUJINSHI'].includes((entry.format || 'MANGA').toUpperCase()));
        case 'manhwa': return entries.filter((entry) => entry.type === 'MANGA' && entry.format?.toUpperCase() === 'MANHWA');
        case 'manhua': return entries.filter((entry) => entry.type === 'MANGA' && entry.format?.toUpperCase() === 'MANHUA');
        case 'novel': return entries.filter((entry) => entry.type === 'MANGA' && ['NOVEL', 'LIGHT_NOVEL'].includes((entry.format || '').toUpperCase()));
        case 'pending': return entries.filter((entry) => entry.resolutionStatus === 'pending_resolution');
        default: return entries;
    }
}

function LibraryTabs({
    value,
    entries,
    onChange
}: {
    value: LibraryCategory;
    entries: LibraryEntry[];
    onChange: (category: LibraryCategory) => void;
}) {
    return (
        <div className="library-tabs-wrap">
            <div className="library-tabs" role="tablist" aria-label="Filtrar por formato">
                {CATEGORIES.map((category) => {
                    const count = filterLibraryEntries(entries, category.key).length;
                    return (
                        <button
                            type="button"
                            role="tab"
                            aria-selected={value === category.key}
                            aria-controls="library-content"
                            id={`library-tab-${category.key}`}
                            className={value === category.key ? 'library-tab is-active' : 'library-tab'}
                            key={category.key}
                            onClick={() => onChange(category.key)}
                        >
                            {category.label}<span>{count}</span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

export default LibraryTabs;
