import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import WorkReviewSection from './WorkReviewSection';
import { clearFixtureReviews } from '../services/reviewsApi';

const externalId = { provider: 'catalog-preview', contentType: 'MANGA' as const, value: 'demo-001' };

beforeEach(() => {
    clearFixtureReviews();
    localStorage.clear();
    delete (process.env as Record<string, string | undefined>).REACT_APP_REVIEW_FIXTURE_ERROR;
    global.fetch = jest.fn();
});

function renderReview() {
    return render(<MemoryRouter><WorkReviewSection externalId={externalId} fixture /></MemoryRouter>);
}

test('fixture supports private review create, safe text display, edit cancel and delete without HTTP', async () => {
    renderReview();
    expect(await screen.findByText('Aún no has escrito una reseña para esta obra.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Escribir reseña' }));
    fireEvent.change(screen.getByLabelText('Tu reseña'), { target: { value: '<script>no-html</script>\nUna segunda línea' } });
    fireEvent.click(screen.getByLabelText('Contiene spoilers'));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar reseña' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Mostrar reseña con spoilers' }));
    await waitFor(() => expect(document.querySelector('.work-review-body')?.textContent).toBe('<script>no-html</script>\nUna segunda línea'));
    expect(document.querySelector('script')).toBeNull();
    expect(screen.getByText('Contiene spoilers')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    fireEvent.change(screen.getByLabelText('Tu reseña'), { target: { value: 'Edición cancelada' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(document.querySelector('.work-review-body')?.textContent).toBe('<script>no-html</script>\nUna segunda línea'));

    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sí, eliminar' }));
    expect(await screen.findByText('Aún no has escrito una reseña para esta obra.')).toBeInTheDocument();
    expect(global.fetch).not.toHaveBeenCalled();
});

test('fixture can surface simulated storage failures accessibly', async () => {
    (process.env as Record<string, string | undefined>).REACT_APP_REVIEW_FIXTURE_ERROR = 'true';
    renderReview();
    expect(await screen.findByRole('alert')).toHaveTextContent('Error simulado');
    await waitFor(() => expect(global.fetch).not.toHaveBeenCalled());
});
