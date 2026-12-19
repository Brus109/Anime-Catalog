import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalId } from '../types/work';
import { WorkReview } from '../types/review';
import { deleteWorkReview, getWorkReview, ReviewApiError, saveWorkReview } from '../services/reviewsApi';
import { getStoredAuthUser, subscribeToAuthChanges } from '../utils/authStorage';
import '../styles/WorkReview.css';

const MAX_LENGTH = 5000;

export default function WorkReviewSection({ externalId, fixture = false }: { externalId?: ExternalId; fixture?: boolean }) {
    const provider = externalId?.provider;
    const contentType = externalId?.contentType;
    const externalValue = externalId?.value;
    const identity = useMemo(() => provider && contentType && externalValue
        ? { provider, contentType, value: externalValue }
        : undefined, [provider, contentType, externalValue]);
    const [authenticated, setAuthenticated] = useState(() => Boolean(getStoredAuthUser()?.accessToken));
    const [review, setReview] = useState<WorkReview | null>(null);
    const [body, setBody] = useState('');
    const [spoilers, setSpoilers] = useState(false);
    const [editing, setEditing] = useState(false);
    const [revealed, setRevealed] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [loading, setLoading] = useState(Boolean(externalId));
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [reload, setReload] = useState(0);

    useEffect(() => subscribeToAuthChanges(() => setAuthenticated(Boolean(getStoredAuthUser()?.accessToken))), []);
    useEffect(() => {
        let active = true;
        if (!identity || (!fixture && !authenticated)) {
            setReview(null);
            setLoading(false);
            return () => { active = false; };
        }
        setLoading(true);
        setError('');
        getWorkReview(identity, fixture)
            .then(result => { if (active) setReview(result); })
            .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'No pudimos cargar tu reseña.'); })
            .finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, [authenticated, identity, fixture, reload]);

    if (!identity) return null;

    const startEditing = () => {
        setBody(review?.body || '');
        setSpoilers(review?.containsSpoilers || false);
        setEditing(true);
        setError('');
    };
    const cancelEditing = () => { setEditing(false); setBody(review?.body || ''); setSpoilers(review?.containsSpoilers || false); setError(''); };
    const submit = async (event: FormEvent) => {
        event.preventDefault();
        const normalized = body.trim();
        if (!normalized || Array.from(normalized).length > MAX_LENGTH) {
            setError('Escribe una reseña de entre 1 y 5000 caracteres.');
            return;
        }
        if (saving) return;
        setSaving(true); setError('');
        try {
            const saved = await saveWorkReview(identity, normalized, spoilers, fixture);
            setReview(saved); setEditing(false); setRevealed(false);
        } catch (reason) {
            setError(reason instanceof ReviewApiError ? reason.message : 'No pudimos guardar tu reseña. Inténtalo de nuevo.');
        } finally { setSaving(false); }
    };
    const remove = async () => {
        if (saving) return;
        setSaving(true); setError('');
        try { await deleteWorkReview(identity, fixture); setReview(null); setConfirmDelete(false); setEditing(false); }
        catch (reason) { setError(reason instanceof Error ? reason.message : 'No pudimos eliminar tu reseña.'); }
        finally { setSaving(false); }
    };

    return (
        <section className="work-review-panel detail-panel" aria-labelledby="work-review-title" aria-busy={loading || saving}>
            <span className="detail-section-label">Tu espacio personal</span>
            <h2 id="work-review-title">Mi reseña</h2>
            <p className="work-review-note">Solo tú puedes verla. Puedes editarla o eliminarla cuando quieras.</p>
            {fixture ? <p className="work-review-note">Modo de muestra: los cambios se guardan solo en memoria local.</p> : null}
            {!fixture && !authenticated ? <div className="work-review-empty"><p>Inicia sesión para escribir y consultar tu reseña privada.</p><Link to="/auth/signin" className="work-review-button">Iniciar sesión</Link></div> : null}
            {loading ? <p role="status">Cargando reseña…</p> : null}
            {error ? <p className="work-review-error" role="alert">{error}</p> : null}
            {error && (authenticated || fixture) ? <button type="button" className="work-review-button secondary" onClick={() => setReload(value => value + 1)}>Reintentar</button> : null}
            {authenticated || fixture ? <>
                {!loading && !error && !review && !editing ? <div className="work-review-empty"><p>Aún no has escrito una reseña para esta obra.</p><button type="button" className="work-review-button" onClick={startEditing}>Escribir reseña</button></div> : null}
                {editing ? <form className="work-review-form" onSubmit={submit}>
                    <label htmlFor="work-review-body">Tu reseña</label>
                    <textarea id="work-review-body" value={body} onChange={event => setBody(event.target.value)} rows={7} aria-describedby="work-review-count" placeholder="Comparte lo que te pareció esta obra…" />
                    <div className="work-review-form-meta"><span id="work-review-count" aria-live="polite">{Array.from(body).length}/{MAX_LENGTH}</span><label className="work-review-spoilers"><input type="checkbox" checked={spoilers} onChange={event => setSpoilers(event.target.checked)} /> Contiene spoilers</label></div>
                    <div className="work-review-actions"><button className="work-review-button" type="submit" disabled={saving || !body.trim() || Array.from(body.trim()).length > MAX_LENGTH}>{saving ? 'Guardando…' : 'Guardar reseña'}</button><button className="work-review-button secondary" type="button" onClick={cancelEditing} disabled={saving}>Cancelar</button></div>
                </form> : null}
                {!loading && review && !editing ? <article className="work-review-entry">
                    <div className="work-review-entry-meta"><time dateTime={review.updatedAt}>Actualizada {new Date(review.updatedAt).toLocaleDateString('es-MX')}</time>{review.containsSpoilers ? <span className="work-review-spoiler-tag">Contiene spoilers</span> : null}</div>
                    {review.containsSpoilers && !revealed ? <button type="button" className="work-review-reveal" onClick={() => setRevealed(true)}>Mostrar reseña con spoilers</button> : <p className="work-review-body">{review.body}</p>}
                    <div className="work-review-actions"><button type="button" className="work-review-button secondary" onClick={startEditing}>Editar</button><button type="button" className="work-review-button danger" onClick={() => setConfirmDelete(true)}>Eliminar</button></div>
                    {confirmDelete ? <div className="work-review-confirm" role="group" aria-label="Confirmar eliminación"><span>¿Eliminar tu reseña?</span><button type="button" className="work-review-button danger" onClick={remove} disabled={saving}>{saving ? 'Eliminando…' : 'Sí, eliminar'}</button><button type="button" className="work-review-button secondary" onClick={() => setConfirmDelete(false)} disabled={saving}>Cancelar</button></div> : null}
                </article> : null}
            </> : null}
        </section>
    );
}
