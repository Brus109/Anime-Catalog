import { LibraryEntry } from '../../types/library';
import { libraryStatusLabel } from '../../utils/libraryStatusLabels';

type Props = { entries: LibraryEntry[]; sourceLabel: string };

function LibraryHeader({ entries, sourceLabel }: Props) {
    const favoriteCount = entries.filter((entry) => entry.favorite).length;
    const inProgressCount = entries.filter((entry) => entry.status === 'watching').length;

    return (
        <header className="library-header">
            <div className="library-header-copy">
                <span className="library-kicker">Tu espacio personal <i aria-hidden="true" /></span>
                <h1>Mi biblioteca</h1>
                <p>Todo lo que quieres descubrir, estás viendo o ya terminaste.</p>
                <span className="library-source-note">{sourceLabel}</span>
            </div>
            <div className="library-header-summary" aria-label="Resumen de actividad">
                <span><strong>{entries.length}</strong> {entries.length === 1 ? 'obra' : 'obras'}</span>
                <span><strong>{inProgressCount}</strong> {libraryStatusLabel('watching').toLowerCase()}</span>
                <span><strong>{favoriteCount}</strong> favoritas</span>
            </div>
        </header>
    );
}

export default LibraryHeader;
