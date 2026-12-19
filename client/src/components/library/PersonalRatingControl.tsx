import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import '../../styles/PersonalRatingControl.css';

const SCORES = [
    [10, 'Obra maestra'], [9, 'Excelente'], [8, 'Muy buena'], [7, 'Buena'], [6, 'Decente'],
    [5, 'Regular'], [4, 'Deficiente'], [3, 'Mala'], [2, 'Muy mala'], [1, 'Terrible']
] as const;

export function personalScoreLabel(score: number | null | undefined): string {
    return SCORES.find(([value]) => value === score)?.[1] ?? 'Sin valorar';
}

export default function PersonalRatingControl({
    title, value, onChange, disabled = false, detail = false
}: {
    title: string;
    value: number | null | undefined;
    onChange: (score: number | null) => Promise<unknown>;
    disabled?: boolean;
    detail?: boolean;
}) {
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [position, setPosition] = useState({ top: 0, left: 0 });
    const triggerRef = useRef<HTMLButtonElement>(null);
    const current = value ?? null;

    useEffect(() => {
        if (!open) return;
        const place = () => {
            const rect = triggerRef.current?.getBoundingClientRect();
            if (!rect) return;
            setPosition({
                top: Math.max(8, Math.min(rect.bottom + 8, window.innerHeight - 390)),
                left: Math.max(8, Math.min(rect.left, window.innerWidth - 238))
            });
        };
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') { setOpen(false); triggerRef.current?.focus(); }
        };
        place();
        window.addEventListener('resize', place);
        window.addEventListener('scroll', place, true);
        window.addEventListener('keydown', closeOnEscape);
        return () => {
            window.removeEventListener('resize', place);
            window.removeEventListener('scroll', place, true);
            window.removeEventListener('keydown', closeOnEscape);
        };
    }, [open]);

    const choose = async (score: number | null) => {
        if (busy || score === current) { setOpen(false); return; }
        setBusy(true);
        setError('');
        try { await onChange(score); setOpen(false); }
        catch { setError('No se pudo guardar la puntuación. Inténtalo de nuevo.'); }
        finally { setBusy(false); }
    };

    return (
        <span className={`personal-rating${detail ? ' personal-rating-detail' : ''}`}>
            {detail ? <span className="personal-rating-caption">Mi puntuación</span> : null}
            <button ref={triggerRef} type="button" className="personal-rating-trigger" disabled={disabled || busy}
                aria-label={`Mi puntuación para ${title}: ${current === null ? 'sin valorar' : `${current} de 10, ${personalScoreLabel(current)}`}`}
                title={current === null ? 'Sin valorar' : `${current}/10 · ${personalScoreLabel(current)}`}
                aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((shown) => !shown)}>
                <span aria-hidden="true">{current === null ? '☆' : '★'}</span>
                {current === null ? '—/10' : `${current}/10`}
            </button>
            {open ? createPortal(
                <div className="personal-rating-popover" role="dialog" aria-label={`Puntuar ${title}`}
                    style={{ top: position.top, left: position.left }}>
                    <strong>Tu puntuación</strong>
                    <div className="personal-rating-options">
                        {SCORES.map(([score, label]) => (
                            <button key={score} type="button" disabled={busy} aria-pressed={current === score}
                                onClick={() => void choose(score)}><span>{score}</span><span>{label}</span></button>
                        ))}
                    </div>
                    <button type="button" className="personal-rating-clear" disabled={busy || current === null} onClick={() => void choose(null)}>Sin valorar</button>
                    {error ? <span className="personal-rating-error" role="alert">{error}</span> : null}
                </div>, document.body
            ) : null}
        </span>
    );
}
