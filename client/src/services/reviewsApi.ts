import { ExternalId } from '../types/work';
import { WorkReview } from '../types/review';
import { getStoredAuthUser } from '../utils/authStorage';

const API_BASE_URL = process.env.REACT_APP_API_URL?.replace(/\/$/, '') || 'http://localhost:5000/api';
const fixtureReviews = new Map<string, WorkReview>();
const identityKey = (externalId: ExternalId) => `${externalId.provider}:${externalId.contentType}:${externalId.value}`;

export class ReviewApiError extends Error {
    constructor(message: string, readonly status?: number) { super(message); this.name = 'ReviewApiError'; }
}

function fixtureFailure() {
    if (process.env.REACT_APP_REVIEW_FIXTURE_ERROR === 'true') throw new ReviewApiError('Error simulado al guardar la reseña.');
}

async function request(externalId: ExternalId, method: 'GET' | 'PUT' | 'DELETE', payload?: unknown): Promise<WorkReview | null> {
    const user = getStoredAuthUser();
    if (!user?.accessToken) throw new ReviewApiError('Inicia sesión para gestionar tus reseñas.', 401);
    const path = [externalId.provider, externalId.contentType.toLowerCase(), externalId.value].map(encodeURIComponent).join('/');
    const response = await fetch(`${API_BASE_URL}/reviews/${path}`, {
        method,
        headers: { Authorization: `Bearer ${user.accessToken}`, ...(payload ? { 'Content-Type': 'application/json' } : {}) },
        ...(payload ? { body: JSON.stringify(payload) } : {})
    });
    if (response.status === 204) return null;
    const result = await response.json().catch(() => ({})) as { review?: WorkReview | null; error?: string };
    if (!response.ok) throw new ReviewApiError(result.error || 'No pudimos completar la operación de reseña.', response.status);
    return result.review ?? null;
}

export function getWorkReview(externalId: ExternalId, fixture: boolean): Promise<WorkReview | null> {
    if (fixture) return Promise.resolve().then(() => { fixtureFailure(); return fixtureReviews.get(identityKey(externalId)) ?? null; });
    return request(externalId, 'GET');
}

export function saveWorkReview(externalId: ExternalId, body: string, containsSpoilers: boolean, fixture: boolean): Promise<WorkReview> {
    if (!fixture) return request(externalId, 'PUT', { body, containsSpoilers }) as Promise<WorkReview>;
    return Promise.resolve().then(() => {
        fixtureFailure();
        const key = identityKey(externalId);
        const previous = fixtureReviews.get(key);
        const now = new Date().toISOString();
        const review: WorkReview = { id: previous?.id || `fixture-review-${encodeURIComponent(key)}`, externalId, body, containsSpoilers, createdAt: previous?.createdAt || now, updatedAt: now };
        fixtureReviews.set(key, review);
        return review;
    });
}

export async function deleteWorkReview(externalId: ExternalId, fixture: boolean): Promise<void> {
    if (!fixture) { await request(externalId, 'DELETE'); return; }
    await Promise.resolve().then(() => { fixtureFailure(); fixtureReviews.delete(identityKey(externalId)); });
}

export function clearFixtureReviews() { fixtureReviews.clear(); }
