import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import WorkLibraryActions from './WorkLibraryActions';
import { LibraryProvider, useLibrary } from '../hooks/useLibrary';
import * as libraryApi from '../services/libraryApi';
import { Work } from '../types/work';
import * as providerPolicy from '../services/libraryProviderPolicy';
import { setStoredAuthUser } from '../utils/authStorage';

const work: Work = {
    externalIds: [{ provider: 'anilist', contentType: 'ANIME', value: 'demo-sync-01' }],
    type: 'ANIME', title: 'Anime de prueba compartido', coverImage: null, anime: { episodes: 12 }
};

function LibrarySide() {
    const library = useLibrary();
    const entry = library.findEntry(work.externalIds[0]);
    return (
        <aside aria-label="Vista biblioteca de prueba">
            <output data-testid="shared-entry">{entry ? `${entry.status}:${entry.favorite}` : 'sin entrada'}</output>
            <output data-testid="shared-progress">{entry ? `${entry.progressCount ?? 0}:${entry.volumesRead ?? 'none'}` : 'sin entrada'}</output>
            <output data-testid="shared-rating">{entry?.personalScore ?? 'unrated'}</output>
            {entry ? <button type="button" onClick={() => void library.updateStatus(entry, 'watching')}>Cambiar desde biblioteca</button> : null}
            <output data-testid="shared-count">{library.entries.length}</output>
            <button type="button" onClick={library.resetDemo}>Restaurar fixtures</button>
        </aside>
    );
}

function renderFlow() {
    return render(
        <MemoryRouter initialEntries={['/works/anilist/anime/demo-sync-01']}>
            <LibraryProvider>
                <WorkLibraryActions work={work} externalId={work.externalIds[0]} />
                <LibrarySide />
            </LibraryProvider>
        </MemoryRouter>
    );
}

beforeEach(() => {
    jest.spyOn(libraryApi, 'getLibraryPreviewMode').mockReturnValue('fixture');
});

afterEach(() => jest.restoreAllMocks());

test('detail actions and library consumers share demo add, status, favorite, and removal state', async () => {
    renderFlow();

    fireEvent.click(screen.getByRole('button', { name: 'Añadir a mi biblioteca' }));
    await waitFor(() => expect(screen.getByTestId('shared-entry')).toHaveTextContent('want_to_watch:false'));
    expect(screen.getByRole('combobox', { name: 'Estado de Anime de prueba compartido' })).toHaveValue('want_to_watch');

    fireEvent.change(screen.getByRole('combobox', { name: 'Estado de Anime de prueba compartido' }), { target: { value: 'watched' } });
    await waitFor(() => expect(screen.getByTestId('shared-entry')).toHaveTextContent('watched:false'));

    expect(screen.getByRole('progressbar', { name: 'Progreso de Anime de prueba compartido' })).toHaveAttribute('aria-valuemax', '12');
    fireEvent.click(screen.getByRole('button', { name: 'Aumentar episodios vistos de Anime de prueba compartido' }));
    await waitFor(() => expect(screen.getByTestId('shared-progress')).toHaveTextContent('1:none'));

    fireEvent.click(screen.getByRole('button', { name: 'Marcar como favorito' }));
    await waitFor(() => expect(screen.getByTestId('shared-entry')).toHaveTextContent('watched:true'));

    fireEvent.click(screen.getByRole('button', { name: 'Cambiar desde biblioteca' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Estado de Anime de prueba compartido' })).toHaveValue('watching'));
    expect(screen.getByRole('button', { name: 'Quitar de favoritos' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Quitar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sí, quitar' }));
    await waitFor(() => expect(screen.getByTestId('shared-entry')).toHaveTextContent('sin entrada'));
    expect(screen.getByRole('button', { name: 'Añadir a mi biblioteca' })).toBeInTheDocument();
});

test('a score selected in the work detail is reflected immediately in shared library state', async () => {
    renderFlow();
    fireEvent.click(screen.getByRole('button', { name: 'Añadir a mi biblioteca' }));
    await waitFor(() => expect(screen.getByTestId('shared-entry')).toHaveTextContent('want_to_watch:false'));
    fireEvent.click(screen.getByRole('button', { name: 'Mi puntuación para Anime de prueba compartido: sin valorar' }));
    fireEvent.click(screen.getByRole('button', { name: '9 Excelente' }));
    await waitFor(() => expect(screen.getByTestId('shared-rating')).toHaveTextContent('9'));
});

test('demo action does not issue network library requests and reset restores shared fixtures', async () => {
    const getEntries = jest.spyOn(libraryApi, 'getLibraryEntries');
    renderFlow();
    const initialCount = Number(screen.getByTestId('shared-count').textContent);
    fireEvent.click(screen.getByRole('button', { name: 'Añadir a mi biblioteca' }));
    await waitFor(() => expect(screen.getByTestId('shared-entry')).toHaveTextContent('want_to_watch:false'));
    expect(getEntries).not.toHaveBeenCalled();
    expect(Number(screen.getByTestId('shared-count').textContent)).toBe(initialCount + 1);
    fireEvent.click(screen.getByRole('button', { name: 'Restaurar fixtures' }));
    await waitFor(() => expect(screen.getByTestId('shared-entry')).toHaveTextContent('sin entrada'));
    expect(Number(screen.getByTestId('shared-count').textContent)).toBe(initialCount);
});

test.each([
    { type: 'ANIME' as const, id: '4200000001', format: 'TV', label: 'obra de anime' },
    { type: 'MANGA' as const, id: 'dev-manga-001', format: 'MANGA', label: 'manga' },
    { type: 'MANGA' as const, id: 'dev-manhwa-001', format: 'MANHWA', label: 'manhwa' },
    { type: 'MANGA' as const, id: 'dev-manhua-001', format: 'MANHUA', label: 'manhua' },
    { type: 'MANGA' as const, id: 'dev-novel-001', format: 'NOVEL', label: 'novela' },
    { type: 'MANGA' as const, id: 'dev-oneshot-001', format: 'ONE_SHOT', label: 'one-shot' }
])('renders and sends unified API actions for fixture $label', async ({ type, id, format }) => {
    jest.spyOn(libraryApi, 'getLibraryPreviewMode').mockReturnValue(null);
    jest.spyOn(libraryApi, 'getLibraryApiMode').mockReturnValue('unified');
    jest.spyOn(providerPolicy, 'isLibraryProviderAllowed').mockReturnValue(true);
    setStoredAuthUser({ id: 'user-1', email: 'user@example.test', accessToken: 'test-token' });

    const fixtureWork: Work = {
        type, title: `Fixture ${type}`, coverImage: 'https://fixture.test/cover.jpg',
        format,
        ...(type === 'ANIME' ? { anime: { episodes: 12 } } : { manga: { chapters: 40, volumes: 9 } }),
        externalIds: [{ provider: 'animerep-dev-fixture', contentType: type, value: id }]
    };
    let saved: Record<string, unknown> | null = null;
    global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url.endsWith('/library/works') && method === 'GET') {
            return { ok: true, status: 200, json: async () => saved ? [saved] : [] } as Response;
        }
        if (url.endsWith('/library/works') && method === 'POST') {
            const body = JSON.parse(String(init?.body));
            saved = {
                id: '71', workId: '91', animeId: null, type: body.externalId.contentType,
                format: body.format, externalIds: [body.externalId], resolutionStatus: 'resolved',
                title: body.title, image: body.image, status: body.status, favorite: false,
                progressCount: 0, volumesRead: null,
                createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z'
            };
            return { ok: true, status: 201, json: async () => saved } as Response;
        }
        if (url.endsWith('/library/works/71') && method === 'PATCH') {
            saved = { ...saved, status: JSON.parse(String(init?.body)).status };
            return { ok: true, status: 200, json: async () => saved } as Response;
        }
        if (url.endsWith('/library/works/71/progress') && method === 'PATCH') {
            saved = { ...saved, ...JSON.parse(String(init?.body)) };
            return { ok: true, status: 200, json: async () => saved } as Response;
        }
        if (url.endsWith('/library/works/71/favorite') && method === 'PUT') {
            saved = { ...saved, favorite: true };
            return { ok: true, status: 200, json: async () => saved } as Response;
        }
        if (url.endsWith('/library/works/71') && method === 'DELETE') {
            saved = null;
            return { ok: true, status: 204, json: async () => null } as Response;
        }
        throw new Error(`Unexpected library request: ${method} ${url}`);
    });

    const renderLibrary = () => render(
        <MemoryRouter initialEntries={[`/works/animerep-dev-fixture/${type.toLowerCase()}/${id}`]}>
            <LibraryProvider>
                <WorkLibraryActions work={fixtureWork} externalId={fixtureWork.externalIds[0]} />
                <LibrarySide />
            </LibraryProvider>
        </MemoryRouter>
    );
    let rendered = renderLibrary();

    expect(await screen.findByRole('button', { name: type === 'MANGA' ? 'Añadir a mi biblioteca de lectura' : 'Añadir a mi biblioteca' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: type === 'MANGA' ? 'Añadir a mi biblioteca de lectura' : 'Añadir a mi biblioteca' }));
    await waitFor(() => expect(screen.getByText('En tu biblioteca')).toBeInTheDocument());
    expect(screen.getByRole('option', { name: type === 'MANGA' ? 'Pendiente de leer' : 'Pendiente de ver' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: type === 'MANGA' ? 'Leyendo' : 'Viendo' })).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuemax', type === 'MANGA' ? '40' : '12');
    expect(global.fetch).toHaveBeenCalledWith('http://localhost:5000/api/library/works', expect.objectContaining({
        method: 'POST', body: expect.stringContaining('animerep-dev-fixture')
    }));

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'watching' } });
    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith('http://localhost:5000/api/library/works/71', expect.objectContaining({ method: 'PATCH' })));
    const progressButtonName = type === 'MANGA' ? 'Aumentar capítulos leídos de Fixture MANGA' : 'Aumentar episodios vistos de Fixture ANIME';
    await waitFor(() => expect(screen.getByRole('button', { name: progressButtonName })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: progressButtonName }));
    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith('http://localhost:5000/api/library/works/71/progress', expect.objectContaining({
        method: 'PATCH', body: JSON.stringify({ progressCount: 1 })
    })));
    if (type === 'MANGA') {
        await waitFor(() => expect(screen.getByRole('button', { name: 'Editar volúmenes leídos de Fixture MANGA' })).toBeEnabled());
        fireEvent.click(screen.getByRole('button', { name: 'Editar volúmenes leídos de Fixture MANGA' }));
        fireEvent.change(screen.getByLabelText('Volúmenes leídos de Fixture MANGA'), { target: { value: '3' } });
        fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
        await waitFor(() => expect(global.fetch).toHaveBeenCalledWith('http://localhost:5000/api/library/works/71/progress', expect.objectContaining({
            method: 'PATCH', body: JSON.stringify({ volumesRead: 3 })
        })));
    }
    await waitFor(() => expect(screen.getByRole('button', { name: 'Marcar como favorito' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Marcar como favorito' }));
    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith('http://localhost:5000/api/library/works/71/favorite', expect.objectContaining({ method: 'PUT' })));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Quitar' })).toBeEnabled());

    rendered.unmount();
    rendered = renderLibrary();
    expect(await screen.findByText('En tu biblioteca')).toBeInTheDocument();
    expect(screen.getByRole('combobox')).toHaveValue('watching');
    expect(screen.getByRole('button', { name: 'Quitar de favoritos' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: type === 'MANGA' ? 'Editar capítulos leídos de Fixture MANGA: 1' : 'Editar episodios vistos de Fixture ANIME: 1' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Quitar' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sí, quitar' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Sí, quitar' }));
    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith('http://localhost:5000/api/library/works/71', expect.objectContaining({ method: 'DELETE' })));

    const requests = (global.fetch as jest.Mock).mock.calls;
    const postBody = JSON.parse(String(requests.find(([, init]) => init?.method === 'POST')?.[1].body));
    expect(postBody.externalId).toEqual(fixtureWork.externalIds[0]);
    expect(postBody.format).toBe(format);
    expect(requests.every(([, init]) => init?.method !== 'POST' || !String(init.body).includes('anilist'))).toBe(true);
});
