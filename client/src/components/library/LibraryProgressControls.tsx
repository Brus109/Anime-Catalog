import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { WorkType } from '../../types/work';
import '../../styles/LibraryProgressControls.css';

const MAX_PROGRESS = 4_294_967_295;

function validTotal(value?: number | null): number | null {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

type Props = {
    title: string;
    type: WorkType;
    progressCount?: number;
    volumesRead?: number | null;
    total?: number | null;
    totalVolumes?: number | null;
    disabled?: boolean;
    onSave: (progressCount?: number, volumesRead?: number | null) => Promise<unknown>;
};

export default function LibraryProgressControls({
    title, type, progressCount = 0, volumesRead = null, total, totalVolumes, disabled = false, onSave
}: Props) {
    const reading = type === 'MANGA';
    const unit = reading ? 'capítulos leídos' : 'episodios vistos';
    const validProgress = Number.isSafeInteger(progressCount) && progressCount >= 0 && progressCount <= MAX_PROGRESS ? progressCount : 0;
    const progressTotal = validTotal(total);
    const volumeTotal = validTotal(totalVolumes);
    const percentage = progressTotal ? Math.min(100, Math.round(validProgress / progressTotal * 100)) : null;
    const [progressDraft, setProgressDraft] = useState(String(validProgress));
    const [volumesDraft, setVolumesDraft] = useState(volumesRead == null ? '' : String(volumesRead));
    const [editingProgress, setEditingProgress] = useState(false);
    const [editingVolumes, setEditingVolumes] = useState(false);
    const [savingField, setSavingField] = useState<'progress' | 'volumes' | null>(null);
    const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
    const [popoverPosition, setPopoverPosition] = useState<{ top: number; left: number; width: number } | null>(null);
    const progressEditingRef = useRef(false);
    const savingRef = useRef(false);
    const progressInputRef = useRef<HTMLInputElement>(null);
    const volumesInputRef = useRef<HTMLInputElement>(null);
    const volumesEditButtonRef = useRef<HTMLButtonElement>(null);
    const volumesPopoverRef = useRef<HTMLFormElement>(null);
    const wasEditingVolumesRef = useRef(false);

    useEffect(() => {
        if (!progressEditingRef.current) setProgressDraft(String(validProgress));
    }, [validProgress]);
    useEffect(() => setVolumesDraft(volumesRead == null ? '' : String(volumesRead)), [volumesRead]);
    useEffect(() => {
        if (feedback?.kind !== 'success') return;
        const timeout = window.setTimeout(() => setFeedback(null), 1800);
        return () => window.clearTimeout(timeout);
    }, [feedback]);
    useEffect(() => {
        if (editingProgress) {
            progressInputRef.current?.focus();
            progressInputRef.current?.select();
        }
    }, [editingProgress]);
    useEffect(() => {
        if (editingVolumes) {
            volumesInputRef.current?.focus();
            volumesInputRef.current?.select();
        }
    }, [editingVolumes]);
    useEffect(() => {
        if (!editingVolumes && wasEditingVolumesRef.current) volumesEditButtonRef.current?.focus();
        wasEditingVolumesRef.current = editingVolumes;
    }, [editingVolumes]);
    useEffect(() => {
        if (!editingVolumes) {
            setPopoverPosition(null);
            return;
        }
        const updatePosition = () => {
            const anchor = volumesEditButtonRef.current?.getBoundingClientRect();
            const popover = volumesPopoverRef.current;
            if (!anchor || !popover) return;
            const margin = 12;
            const width = Math.min(280, window.innerWidth - margin * 2);
            const height = popover.getBoundingClientRect().height;
            const left = Math.max(margin, Math.min(anchor.right - width, window.innerWidth - width - margin));
            const above = anchor.top - height - 8;
            const top = above >= margin ? above : Math.min(anchor.bottom + 8, window.innerHeight - height - margin);
            setPopoverPosition({ top, left, width });
        };
        updatePosition();
        window.addEventListener('resize', updatePosition);
        window.addEventListener('scroll', updatePosition, true);
        return () => {
            window.removeEventListener('resize', updatePosition);
            window.removeEventListener('scroll', updatePosition, true);
        };
    }, [editingVolumes]);

    const parseDraft = (value: string): number | null => {
        if (!/^\d+$/.test(value)) return null;
        const parsed = Number(value);
        return Number.isSafeInteger(parsed) && parsed <= MAX_PROGRESS ? parsed : null;
    };

    const save = async (count: number | undefined, volumes: number | null | undefined, field: 'progress' | 'volumes') => {
        if (disabled || savingRef.current) return false;
        savingRef.current = true;
        setSavingField(field);
        setFeedback(null);
        try {
            await onSave(count, volumes);
            setFeedback({ kind: 'success', text: field === 'volumes' ? 'Volúmenes guardados.' : 'Progreso guardado.' });
            return true;
        } catch {
            setFeedback({ kind: 'error', text: 'No se pudo guardar. Se conservó el progreso anterior.' });
            return false;
        } finally {
            savingRef.current = false;
            setSavingField(null);
        }
    };

    const finishProgressEdit = () => {
        if (!progressEditingRef.current) return;
        progressEditingRef.current = false;
        setEditingProgress(false);
        const next = parseDraft(progressDraft);
        if (next === null) {
            setProgressDraft(String(validProgress));
            setFeedback({ kind: 'error', text: 'Escribe un entero válido antes de confirmar.' });
            return;
        }
        setProgressDraft(String(next));
        if (next !== validProgress) void save(next, undefined, 'progress');
    };

    const handleProgressKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            finishProgressEdit();
        } else if (event.key === 'Escape') {
            event.preventDefault();
            progressEditingRef.current = false;
            setEditingProgress(false);
            setProgressDraft(String(validProgress));
            setFeedback(null);
        }
    };

    const changeBy = (amount: number) => {
        if (progressEditingRef.current || savingRef.current) return;
        const next = Math.max(0, Math.min(MAX_PROGRESS, validProgress + amount));
        setProgressDraft(String(next));
        if (next !== validProgress) void save(next, undefined, 'progress');
    };

    const submitVolumes = (event: FormEvent) => {
        event.preventDefault();
        const next = volumesDraft === '' ? null : parseDraft(volumesDraft);
        if (next === null && volumesDraft !== '') {
            setFeedback({ kind: 'error', text: 'Escribe un entero válido para los volúmenes.' });
            return;
        }
        void save(undefined, next, 'volumes').then((saved) => {
            if (saved) {
                setEditingVolumes(false);
            }
        });
    };

    const clearVolumes = () => {
        setVolumesDraft('');
        void save(undefined, null, 'volumes').then((saved) => {
            if (saved) {
                setEditingVolumes(false);
            }
        });
    };

    const cancelVolumes = () => {
        setEditingVolumes(false);
        setVolumesDraft(volumesRead == null ? '' : String(volumesRead));
        setFeedback(null);
    };

    return (
        <section className="library-progress" aria-label={`Progreso de ${title}`}>
            <div className="library-progress-heading">
                <span>{reading ? 'Capítulos leídos' : 'Episodios vistos'}</span>
                {progressTotal ? <strong>{validProgress} / {progressTotal} · {percentage}%</strong> : null}
            </div>
            {progressTotal ? (
                <div className="library-progress-track" role="progressbar" aria-label={`Progreso de ${title}`} aria-valuemin={0}
                    aria-valuemax={progressTotal} aria-valuenow={Math.min(validProgress, progressTotal)} aria-valuetext={`${validProgress} de ${progressTotal} ${unit}`}>
                    <span style={{ width: `${percentage}%` }} />
                </div>
            ) : null}
            <div className="library-progress-row" aria-busy={savingField === 'progress'}>
                <button type="button" aria-label={`Disminuir ${unit} de ${title}`}
                    disabled={disabled || savingField !== null || editingProgress || validProgress === 0}
                    onClick={() => changeBy(-1)}>−</button>
                {editingProgress ? (
                    <input ref={progressInputRef} className="library-progress-value-input" type="number" min="0" max={MAX_PROGRESS} step="1"
                        inputMode="numeric" aria-label={`Cantidad de ${unit} para ${title}`} value={progressDraft} disabled={disabled || savingField !== null}
                        onChange={(event) => setProgressDraft(event.target.value)} onKeyDown={handleProgressKeyDown} onBlur={finishProgressEdit} />
                ) : (
                    <button key={validProgress} className="library-progress-value" type="button"
                        aria-label={`Editar ${unit} de ${title}: ${validProgress}`} disabled={disabled || savingField !== null}
                        onClick={() => { setFeedback(null); setProgressDraft(String(validProgress)); progressEditingRef.current = true; setEditingProgress(true); }}>
                        {validProgress}
                    </button>
                )}
                <button type="button" aria-label={`Aumentar ${unit} de ${title}`}
                    disabled={disabled || savingField !== null || editingProgress || validProgress >= MAX_PROGRESS}
                    onClick={() => changeBy(1)}>+</button>
            </div>
            {reading ? (
                <div className="library-volumes">
                    <div className="library-volumes-summary">
                        <span>Volúmenes leídos: <strong>{volumesRead == null ? 'Sin registrar' : volumesRead}</strong>
                            {volumeTotal ? <small> / {volumeTotal}</small> : null}</span>
                        <button ref={volumesEditButtonRef} type="button" aria-label={`Editar volúmenes leídos de ${title}`} disabled={disabled || savingField !== null || editingVolumes}
                            onClick={() => { setFeedback(null); setVolumesDraft(volumesRead == null ? '' : String(volumesRead)); setEditingVolumes(true); }}>
                            <span aria-hidden="true">✎</span><span className="library-progress-sr-only">Editar</span>
                        </button>
                    </div>
                </div>
            ) : null}
            <span className={`library-progress-feedback${feedback ? ` is-${feedback.kind}` : ''}`} role="status" aria-live="polite">
                {savingField ? 'Guardando…' : feedback?.text ?? ''}
            </span>
            {editingVolumes ? createPortal(
                <form ref={volumesPopoverRef} className={`library-volumes-editor${popoverPosition ? ' is-positioned' : ''}`} style={popoverPosition ? { top: popoverPosition.top, left: popoverPosition.left, width: popoverPosition.width } : undefined} onSubmit={submitVolumes}>
                    <label>
                        <span>Volúmenes leídos</span>
                        <input ref={volumesInputRef} type="number" min="0" max={MAX_PROGRESS} step="1" inputMode="numeric"
                            aria-label={`Volúmenes leídos de ${title}`} placeholder="Sin registrar" value={volumesDraft}
                            disabled={disabled || savingField !== null} onChange={(event) => setVolumesDraft(event.target.value)}
                            onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); cancelVolumes(); } }} />
                    </label>
                    <div className="library-volumes-actions">
                        <button type="submit" disabled={disabled || savingField !== null}>{savingField === 'volumes' ? 'Guardando…' : 'Guardar'}</button>
                        <button type="button" disabled={disabled || savingField !== null} onClick={clearVolumes}>Limpiar</button>
                        <button type="button" disabled={savingField !== null} onClick={cancelVolumes}>Cancelar</button>
                    </div>
                </form>, document.body
            ) : null}
        </section>
    );
}
