import { LibraryEntry } from '../../types/library';
import { libraryStatusLabel } from '../../utils/libraryStatusLabels';

const STAT_META = [
    { key: 'all', label: 'En tu colección', mark: '01' },
    { key: 'want_to_watch', label: libraryStatusLabel('want_to_watch'), mark: '02' },
    { key: 'watching', label: libraryStatusLabel('watching'), mark: '03' },
    { key: 'watched', label: libraryStatusLabel('watched'), mark: '04' },
    { key: 'dropped', label: libraryStatusLabel('dropped'), mark: '05' },
    { key: 'favorite', label: 'Favoritas', mark: '06' }
] as const;

function LibraryStats({ entries }: { entries: LibraryEntry[] }) {
    const countFor = (key: typeof STAT_META[number]['key']) => {
        if (key === 'all') return entries.length;
        if (key === 'favorite') return entries.filter((entry) => entry.favorite).length;
        return entries.filter((entry) => entry.status === key).length;
    };

    return (
        <section className="library-stats" aria-label="Estadísticas de la biblioteca">
            {STAT_META.map((item) => (
                <article className="library-stat" key={item.key}>
                    <span className="library-stat-mark">{item.mark}</span>
                    <strong>{countFor(item.key)}</strong>
                    <span>{item.label}</span>
                </article>
            ))}
        </section>
    );
}

export default LibraryStats;
