import { LibraryStatus } from '../types/library';
import { WorkType } from '../types/work';

export type LibraryStatusContext = WorkType | 'READING' | 'NEUTRAL';

const LABELS: Record<LibraryStatusContext, Record<LibraryStatus, string>> = {
    ANIME: {
        want_to_watch: 'Pendiente de ver', watching: 'Viendo', watched: 'Visto', dropped: 'Abandonado'
    },
    MANGA: {
        want_to_watch: 'Pendiente de leer', watching: 'Leyendo', watched: 'Leído', dropped: 'Abandonado'
    },
    READING: {
        want_to_watch: 'Pendiente de leer', watching: 'Leyendo', watched: 'Leído', dropped: 'Abandonado'
    },
    UNKNOWN: {
        want_to_watch: 'Pendiente', watching: 'En progreso', watched: 'Completado', dropped: 'Abandonado'
    },
    NEUTRAL: {
        want_to_watch: 'Pendiente', watching: 'En progreso', watched: 'Completado', dropped: 'Abandonado'
    }
};

export function libraryStatusContext(type: WorkType): LibraryStatusContext {
    return type === 'ANIME' ? 'ANIME' : type === 'MANGA' ? 'READING' : 'NEUTRAL';
}

export function libraryStatusLabel(status: LibraryStatus, context: LibraryStatusContext = 'NEUTRAL'): string {
    return LABELS[context][status];
}
