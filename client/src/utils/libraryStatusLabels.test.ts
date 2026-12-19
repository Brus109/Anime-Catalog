import { libraryStatusContext, libraryStatusLabel } from './libraryStatusLabels';

test.each([
    ['ANIME', 'want_to_watch', 'Pendiente de ver'],
    ['ANIME', 'watching', 'Viendo'],
    ['ANIME', 'watched', 'Visto'],
    ['ANIME', 'dropped', 'Abandonado'],
    ['READING', 'want_to_watch', 'Pendiente de leer'],
    ['READING', 'watching', 'Leyendo'],
    ['READING', 'watched', 'Leído'],
    ['READING', 'dropped', 'Abandonado'],
    ['NEUTRAL', 'want_to_watch', 'Pendiente'],
    ['NEUTRAL', 'watching', 'En progreso'],
    ['NEUTRAL', 'watched', 'Completado'],
    ['NEUTRAL', 'dropped', 'Abandonado']
] as const)('maps %s %s to the official label', (context, status, expected) => {
    expect(libraryStatusLabel(status, context)).toBe(expected);
});

test('unknown works use neutral status labels instead of anime or reading wording', () => {
    expect(libraryStatusContext('UNKNOWN')).toBe('NEUTRAL');
    expect(libraryStatusLabel('watching', libraryStatusContext('UNKNOWN'))).toBe('En progreso');
});
