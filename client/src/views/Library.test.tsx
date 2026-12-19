import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Library from './Library';
import { useLibrary } from '../hooks/useLibrary';
import { libraryPreviewEntries } from '../fixtures/libraryPreview';

jest.mock('../hooks/useLibrary', () => ({ useLibrary: jest.fn() }));
const mockedUseLibrary = useLibrary as jest.Mock;

function renderLibrary() {
    return render(<MemoryRouter><Library /></MemoryRouter>);
}

beforeEach(() => {
    localStorage.clear();
    mockedUseLibrary.mockReset();
});

test('renders library summary, multiple formats, favorites and unresolved historical entries', () => {
    mockedUseLibrary.mockReturnValue({
        entries: libraryPreviewEntries, isLoading: false, error: null, apiMode: 'unified', previewMode: 'fixture', retry: jest.fn(),
        busyEntryIds: new Set(), setFavorite: jest.fn().mockResolvedValue(undefined), resetDemo: jest.fn()
    });
    renderLibrary();

    expect(screen.getByRole('heading', { name: 'Mi biblioteca' })).toBeInTheDocument();
    expect(screen.getByText(/Todos los títulos son datos de muestra/)).toBeInTheDocument();
    expect(screen.getByText('Muestra: La ciudad de papel')).toBeInTheDocument();
    expect(screen.getByText('Manhwa', { selector: '.library-format-tag' })).toBeInTheDocument();
    expect(screen.getByText('Manhua', { selector: '.library-format-tag' })).toBeInTheDocument();
    expect(screen.getByText('Novela', { selector: '.library-format-tag' })).toBeInTheDocument();
    expect(screen.getAllByText('Identidad pendiente de verificar')).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: /Quitar .* de favoritos/ })).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Abrir detalles de Muestra: El jardín de tinta' }))
        .toHaveAttribute('href', '/works/animerep-library-preview/manga/demo-m1');
    const titleLink = screen.getByRole('heading', { name: 'Muestra: El jardín de tinta' }).querySelector('a');
    expect(titleLink).toHaveAttribute('href', '/works/animerep-library-preview/manga/demo-m1');
    expect(screen.queryByText('Ver detalles')).not.toBeInTheDocument();
    expect(document.querySelector('.library-status-tag')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Abrir detalles de Registro histórico de ejemplo' })).not.toBeInTheDocument();
});

test('filters by manga formats and switches between grid and list with saved preference', () => {
    mockedUseLibrary.mockReturnValue({
        entries: libraryPreviewEntries, isLoading: false, error: null, apiMode: 'unified', previewMode: 'fixture', retry: jest.fn(),
        busyEntryIds: new Set(), setFavorite: jest.fn().mockResolvedValue(undefined), resetDemo: jest.fn()
    });
    renderLibrary();

    fireEvent.click(screen.getByRole('tab', { name: /Manhwa/ }));
    expect(screen.getByText('Muestra: Después de la lluvia')).toBeInTheDocument();
    expect(screen.queryByText('Muestra: Las montañas rojas')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Vista de lista' }));
    expect(screen.getByRole('button', { name: 'Vista de lista' })).toHaveAttribute('aria-pressed', 'true');
    expect(localStorage.getItem('animerep.library.view')).toBe('list');
    expect(document.querySelector('.library-collection-list')).toBeInTheDocument();
});

test('search combines with content, format, status and favorite filters and can be cleared or reset', () => {
    mockedUseLibrary.mockReturnValue({
        entries: libraryPreviewEntries, isLoading: false, error: null, apiMode: 'unified', previewMode: 'fixture', retry: jest.fn(),
        busyEntryIds: new Set(), setFavorite: jest.fn().mockResolvedValue(undefined), resetDemo: jest.fn()
    });
    renderLibrary();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar en tu biblioteca' }), { target: { value: '  DESPUÉS   DE LA lluvia ' } });
    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'MANGA' } });
    fireEvent.change(screen.getByLabelText('Formato'), { target: { value: 'MANHWA' } });
    fireEvent.change(screen.getByLabelText('Seguimiento'), { target: { value: 'watched' } });
    expect(screen.getByText('Muestra: Después de la lluvia')).toBeInTheDocument();
    expect(screen.getByText('1 obra · 9 en tu biblioteca')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Favoritos'), { target: { value: 'favorites' } });
    expect(screen.getByText('No encontramos obras con esos filtros.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Restablecer filtros' }));
    expect(screen.getByText('Muestra: La ciudad de papel')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar en tu biblioteca' }), { target: { value: 'espacio que no existe' } });
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar búsqueda' }));
    expect(screen.getByText('Muestra: La ciudad de papel')).toBeInTheDocument();
});

test('unified and demo entries expose favorite controls while retaining state controls', () => {
    const setFavorite = jest.fn().mockResolvedValue(undefined);
    mockedUseLibrary.mockReturnValue({
        entries: libraryPreviewEntries, isLoading: false, error: null, apiMode: 'unified', previewMode: 'fixture', retry: jest.fn(),
        busyEntryIds: new Set(), setFavorite, resetDemo: jest.fn(), updateStatus: jest.fn().mockResolvedValue(undefined), removeEntry: jest.fn().mockResolvedValue(undefined)
    });
    renderLibrary();
    const target = libraryPreviewEntries[0]!;
    fireEvent.click(screen.getByRole('button', { name: `Quitar ${target.title} de favoritos` }));
    expect(setFavorite).toHaveBeenCalledWith(target, false);
    expect(screen.getByRole('combobox', { name: `Estado de ${target.title}` })).toBeInTheDocument();
});

test('progress controls appear in grid and list for resolved fixture works and update through shared state', async () => {
    const updateProgress = jest.fn().mockResolvedValue(undefined);
    mockedUseLibrary.mockReturnValue({
        entries: libraryPreviewEntries, isLoading: false, error: null, apiMode: 'unified', previewMode: 'fixture', retry: jest.fn(),
        busyEntryIds: new Set(), updateProgress, updateStatus: jest.fn().mockResolvedValue(undefined),
        setFavorite: jest.fn().mockResolvedValue(undefined), removeEntry: jest.fn().mockResolvedValue(undefined), resetDemo: jest.fn()
    });
    renderLibrary();
    const target = libraryPreviewEntries.find((entry) => entry.type === 'ANIME' && entry.resolutionStatus === 'resolved')!;
    expect(screen.getByLabelText(`Progreso de ${target.title}`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: `Aumentar episodios vistos de ${target.title}` }));
    await waitFor(() => expect(updateProgress).toHaveBeenCalledWith(target, 1, undefined));

    fireEvent.click(screen.getByRole('button', { name: 'Vista de lista' }));
    expect(screen.getByLabelText(`Progreso de ${target.title}`)).toBeInTheDocument();
});

test('shows separate loading, empty-category, and empty-library states', () => {
    mockedUseLibrary.mockReturnValue({ entries: [], isLoading: true, error: null, apiMode: 'legacy', previewMode: null, retry: jest.fn(), busyEntryIds: new Set() });
    const { rerender } = renderLibrary();
    expect(screen.getByRole('main', { name: 'Cargando tu biblioteca' })).toHaveAttribute('aria-busy', 'true');

    mockedUseLibrary.mockReturnValue({ entries: libraryPreviewEntries.filter((entry) => entry.type === 'ANIME'), isLoading: false, error: null, apiMode: 'legacy', previewMode: null, retry: jest.fn(), busyEntryIds: new Set() });
    rerender(<MemoryRouter><Library /></MemoryRouter>);
    fireEvent.click(screen.getByRole('tab', { name: /Manhwa/ }));
    expect(screen.getByText('Todavía no hay manhwa en esta sección.')).toBeInTheDocument();

    mockedUseLibrary.mockReturnValue({ entries: [], isLoading: false, error: null, apiMode: 'legacy', previewMode: null, retry: jest.fn(), busyEntryIds: new Set() });
    rerender(<MemoryRouter><Library /></MemoryRouter>);
    fireEvent.click(screen.getByRole('tab', { name: /Todo/ }));
    expect(screen.getByText('Tu próxima historia empieza aquí.')).toBeInTheDocument();
});

test('explains disabled unified API without fallback and links expired sessions to sign in', () => {
    mockedUseLibrary.mockReturnValue({
        entries: [], isLoading: false, error: { kind: 'disabled' }, apiMode: 'unified', previewMode: null, retry: jest.fn()
    });
    const { rerender } = renderLibrary();
    expect(screen.getByRole('heading', { name: 'La nueva biblioteca todavía no está habilitada.' })).toBeInTheDocument();
    expect(screen.queryByText(/Biblioteca anime clásica/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Explorar el catálogo' })).toHaveAttribute('href', '/search');

    mockedUseLibrary.mockReturnValue({
        entries: [], isLoading: false, error: { kind: 'unauthenticated' }, apiMode: 'legacy', previewMode: null, retry: jest.fn()
    });
    rerender(<MemoryRouter><Library /></MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'Inicia sesión para ver tu biblioteca.' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Iniciar sesión' })).toHaveAttribute('href', '/auth/signin');
});

test('shows retry for connection failures without exposing internal server errors', () => {
    const retry = jest.fn();
    mockedUseLibrary.mockReturnValue({
        entries: [], isLoading: false, error: { kind: 'network', message: 'private socket trace' }, apiMode: 'legacy', previewMode: null, retry
    });
    renderLibrary();
    expect(screen.getByRole('heading', { name: 'No pudimos cargar tu biblioteca.' })).toBeInTheDocument();
    expect(screen.queryByText(/private socket trace/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(retry).toHaveBeenCalledTimes(1);
});

test('keeps legacy status and remove actions on the old API without inventing a detail link', async () => {
    const historical = {
        ...libraryPreviewEntries.find((entry) => entry.type === 'ANIME')!,
        id: 'legacy-42', animeId: 42, workId: null, externalIds: [], resolutionStatus: 'pending_resolution' as const, source: 'legacy' as const
    };
    const updateStatus = jest.fn().mockResolvedValue(undefined);
    const removeEntry = jest.fn().mockResolvedValue(undefined);
    mockedUseLibrary.mockReturnValue({
        entries: [historical], isLoading: false, error: null, actionError: null, apiMode: 'legacy', previewMode: null,
        updateStatus, removeEntry, retry: jest.fn(), busyEntryIds: new Set()
    });
    renderLibrary();

    expect(screen.queryByRole('link', { name: `Abrir detalles de ${historical.title}` })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(`Progreso de ${historical.title}`)).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: `Estado de ${historical.title}` }), { target: { value: 'watched' } });
    await waitFor(() => expect(updateStatus).toHaveBeenCalledWith(historical, 'watched'));
    const removeButton = screen.getByRole('button', { name: 'Quitar' });
    await waitFor(() => expect(removeButton).toBeEnabled());
    fireEvent.click(removeButton);
    fireEvent.click(screen.getByRole('button', { name: 'Sí, quitar' }));
    await waitFor(() => expect(removeEntry).toHaveBeenCalledWith(historical));
});

test('legacy removal requires accessible confirmation and cancellation performs no mutation', async () => {
    const historical = {
        ...libraryPreviewEntries[0]!, id: 'legacy-12', animeId: 12, workId: null, externalIds: [],
        resolutionStatus: 'pending_resolution' as const, source: 'legacy' as const
    };
    const removeEntry = jest.fn().mockResolvedValue(undefined);
    mockedUseLibrary.mockReturnValue({
        entries: [historical], isLoading: false, error: null, actionError: null, apiMode: 'legacy', previewMode: null,
        updateStatus: jest.fn().mockResolvedValue(undefined), removeEntry, retry: jest.fn(), busyEntryIds: new Set()
    });
    renderLibrary();
    fireEvent.click(screen.getByRole('button', { name: 'Quitar' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent(historical.title);
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(removeEntry).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Quitar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sí, quitar' }));
    await waitFor(() => expect(removeEntry).toHaveBeenCalledWith(historical));
});
