import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import LibraryProgressControls from './LibraryProgressControls';

test('anime counter auto-saves steps, supports inline editing and caps known-total progress', async () => {
    const onSave = jest.fn().mockResolvedValue(undefined);
    const { rerender } = render(<LibraryProgressControls title="Anime de prueba" type="ANIME" progressCount={12} total={10} onSave={onSave} />);

    expect(screen.getByRole('progressbar', { name: 'Progreso de Anime de prueba' })).toHaveAttribute('aria-valuenow', '10');
    expect(document.querySelector('.library-progress-heading strong')).toHaveTextContent('12 / 10 · 100%');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '12 de 10 episodios vistos');
    expect(screen.queryByText(/Volúmenes leídos/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Disminuir episodios vistos de Anime de prueba' }));
    await waitFor(() => expect(onSave).toHaveBeenNthCalledWith(1, 11, undefined));
    rerender(<LibraryProgressControls title="Anime de prueba" type="ANIME" progressCount={11} total={10} onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Aumentar episodios vistos de Anime de prueba' }));
    await waitFor(() => expect(onSave).toHaveBeenNthCalledWith(2, 12, undefined));

    fireEvent.click(screen.getByRole('button', { name: 'Editar episodios vistos de Anime de prueba: 11' }));
    const input = screen.getByRole('spinbutton', { name: 'Cantidad de episodios vistos para Anime de prueba' });
    fireEvent.change(input, { target: { value: '0' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(onSave).toHaveBeenNthCalledWith(3, 0, undefined));
});

test('unknown totals stay unknown and reading works can edit and clear volumes', async () => {
    const onSave = jest.fn().mockResolvedValue(undefined);
    const { rerender } = render(<LibraryProgressControls title="Manhwa de prueba" type="MANGA" progressCount={8} volumesRead={1} onSave={onSave} />);
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Editar capítulos leídos de Manhwa de prueba: 8' })).toHaveTextContent('8');
    expect(document.querySelector('.library-volumes-summary')).toHaveTextContent('Volúmenes leídos: 1');
    expect(screen.getByText('1', { selector: 'strong' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Editar volúmenes leídos de Manhwa de prueba' }));
    await waitFor(() => expect(document.querySelector('.library-volumes-editor')).toHaveClass('is-positioned'));
    expect(document.querySelector<HTMLFormElement>('.library-volumes-editor')?.style.top).toMatch(/px$/);
    const input = screen.getByLabelText('Volúmenes leídos de Manhwa de prueba');
    fireEvent.change(input, { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(onSave).toHaveBeenNthCalledWith(1, undefined, 3));

    rerender(<LibraryProgressControls title="Manhwa de prueba" type="MANGA" progressCount={8} volumesRead={3} onSave={onSave} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Editar volúmenes leídos de Manhwa de prueba' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Editar volúmenes leídos de Manhwa de prueba' }));
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar' }));
    await waitFor(() => expect(onSave).toHaveBeenNthCalledWith(2, undefined, null));
});

test('volume editor cancels with Escape and its portal does not add content inside the progress card', async () => {
    const onSave = jest.fn().mockResolvedValue(undefined);
    render(<LibraryProgressControls title="Manhwa" type="MANGA" volumesRead={2} onSave={onSave} />);
    const trigger = screen.getByRole('button', { name: 'Editar volúmenes leídos de Manhwa' });
    fireEvent.click(trigger);
    const input = screen.getByLabelText('Volúmenes leídos de Manhwa');
    expect(input.closest('.library-volumes-editor')?.parentElement).toBe(document.body);
    fireEvent.change(input, { target: { value: '8' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByLabelText('Volúmenes leídos de Manhwa')).not.toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
    await waitFor(() => expect(trigger).toHaveFocus());

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByLabelText('Volúmenes leídos de Manhwa')).not.toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus());
});

test('manual editing cancels with Escape, commits on blur and rejects invalid values accessibly', async () => {
    const onSave = jest.fn().mockResolvedValue(undefined);
    render(<LibraryProgressControls title="Serie" type="ANIME" progressCount={4} onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Editar episodios vistos de Serie: 4' }));
    let input = screen.getByRole('spinbutton', { name: 'Cantidad de episodios vistos para Serie' });
    fireEvent.change(input, { target: { value: '9' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Editar episodios vistos de Serie: 4' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Editar episodios vistos de Serie: 4' }));
    input = screen.getByRole('spinbutton', { name: 'Cantidad de episodios vistos para Serie' });
    fireEvent.change(input, { target: { value: '1.5' } });
    fireEvent.blur(input);
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('Escribe un entero válido');

    fireEvent.click(screen.getByRole('button', { name: 'Editar episodios vistos de Serie: 4' }));
    input = screen.getByRole('spinbutton', { name: 'Cantidad de episodios vistos para Serie' });
    fireEvent.change(input, { target: { value: '6' } });
    fireEvent.blur(input);
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(6, undefined));
});

test('save failures are reported without exposing provider errors', async () => {
    const onSave = jest.fn().mockRejectedValue(new Error('private details'));
    render(<LibraryProgressControls title="Serie" type="ANIME" onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Aumentar episodios vistos de Serie' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('No se pudo guardar. Se conservó el progreso anterior.'));
    expect(screen.getByRole('status')).not.toHaveTextContent('private details');
});
