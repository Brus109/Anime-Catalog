import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import PersonalRatingControl from './PersonalRatingControl';

test('offers the ten personal scores and the unrated option in a floating editor', async () => {
    const onChange = jest.fn().mockResolvedValue(undefined);
    render(<PersonalRatingControl title="Test work" value={null} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Mi puntuación para Test work: sin valorar' }));
    expect(screen.getByRole('dialog', { name: 'Puntuar Test work' })).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(12);
    fireEvent.click(screen.getByRole('button', { name: '9 Excelente' }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(9));
});

test('can clear a score and reports failed persistence accessibly', async () => {
    const onChange = jest.fn().mockRejectedValueOnce(new Error('private detail')).mockResolvedValueOnce(undefined);
    render(<PersonalRatingControl title="Test work" value={8} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /8 de 10/ }));
    fireEvent.click(screen.getByRole('button', { name: /Sin valorar/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo guardar la puntuación. Inténtalo de nuevo.');
    fireEvent.click(screen.getByRole('button', { name: /^Sin valorar$/ }));
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(null));
});
