import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import Loading from "../components/Loading";
import ScrollReveal from "../components/ScrollReveal";
import { prepareAnimeCoverTransition } from "../utils/animeTransitions";
import { getStoredAuthUser } from "../utils/authStorage";
import { LibraryEntry, LibraryStatus, LIBRARY_STATUSES, LIBRARY_STATUS_LABELS } from "../types/library";
import "../styles/Library.css";

const API_URL = "http://localhost:5000/api/library";

function Library() {
    const [entries, setEntries] = useState<LibraryEntry[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");

    const loadLibrary = async () => {
        const authUser = getStoredAuthUser();

        if (!authUser?.accessToken) {
            setIsLoading(false);
            setError("Inicia sesion para consultar tu biblioteca.");
            return;
        }

        try {
            setIsLoading(true);
            setError("");
            const response = await fetch(API_URL, {
                headers: { Authorization: `Bearer ${authUser.accessToken}` }
            });
            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.error || "No pudimos cargar tu biblioteca.");
            }

            setEntries(Array.isArray(data) ? data : []);
        } catch (err) {
            setError(err instanceof Error ? err.message : "No pudimos cargar tu biblioteca.");
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        loadLibrary();
    }, []);

    const groupedEntries = useMemo(() => (
        LIBRARY_STATUSES.map((status) => ({
            status,
            entries: entries.filter((entry) => entry.status === status)
        }))
    ), [entries]);

    const updateStatus = async (animeId: number, status: LibraryStatus) => {
        const authUser = getStoredAuthUser();
        if (!authUser?.accessToken) return;

        const response = await fetch(`${API_URL}/${animeId}`, {
            method: "PATCH",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${authUser.accessToken}`
            },
            body: JSON.stringify({ status })
        });

        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.error || "No pudimos actualizar la biblioteca.");
        }

        setEntries((current) => current.map((entry) => entry.animeId === animeId ? data : entry));
    };

    const removeEntry = async (animeId: number) => {
        const authUser = getStoredAuthUser();
        if (!authUser?.accessToken) return;

        const response = await fetch(`${API_URL}/${animeId}`, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${authUser.accessToken}` }
        });

        if (!response.ok) {
            const data = await response.json();
            throw new Error(data.error || "No pudimos quitar el anime.");
        }

        setEntries((current) => current.filter((entry) => entry.animeId !== animeId));
    };

    if (isLoading) return <Loading />;

    if (error) {
        return (
            <main className="library-page">
                <section className="library-shell library-empty-state">
                    <span className="library-kicker">Tu biblioteca</span>
                    <h1>Necesitas iniciar sesion para ver tus listas.</h1>
                    <p>{error}</p>
                    <Link to="/auth/signin" className="library-primary-link">Iniciar sesion</Link>
                </section>
            </main>
        );
    }

    return (
        <main className="library-page">
            <ScrollReveal as="section" className="library-shell">
                <header className="library-header">
                    <div>
                        <span className="library-kicker">Tu biblioteca</span>
                        <h1>Ordena lo que quieres ver, lo que ya viste y lo que dejaste.</h1>
                        <p>Una vista personal para mantener tu recorrido anime bajo control.</p>
                    </div>
                    <strong className="library-count">{entries.length} {entries.length === 1 ? "anime" : "animes"}</strong>
                </header>

                <div className="library-sections">
                    {groupedEntries.map(({ status, entries: sectionEntries }, index) => (
                        <ScrollReveal as="section" className="library-section" key={status} delay={index * 90}>
                            <div className="library-section-heading">
                                <div>
                                    <span>{LIBRARY_STATUS_LABELS[status]}</span>
                                    <h2>{sectionEntries.length} {sectionEntries.length === 1 ? "titulo" : "titulos"}</h2>
                                </div>
                            </div>

                            {sectionEntries.length === 0 ? (
                                <p className="library-section-empty">Todavia no agregas animes a esta seccion.</p>
                            ) : (
                                <div className="library-grid">
                                    {sectionEntries.map((entry) => (
                                        <article className="library-card" key={entry.animeId}>
                                            <Link to={`/anime/${entry.animeId}`} className="library-card-image-link" viewTransition onClick={(event) => prepareAnimeCoverTransition(event.currentTarget.querySelector("img"), entry.animeId)}>
                                                <img src={entry.image} alt={entry.title} className="library-card-image" />
                                            </Link>
                                            <div className="library-card-copy">
                                                <h3>{entry.title}</h3>
                                                <select
                                                    value={entry.status}
                                                    onChange={(event) => updateStatus(entry.animeId, event.target.value as LibraryStatus).catch((err) => setError(err.message))}
                                                >
                                                    {LIBRARY_STATUSES.map((option) => (
                                                        <option key={option} value={option}>{LIBRARY_STATUS_LABELS[option]}</option>
                                                    ))}
                                                </select>
                                                <button type="button" className="library-remove-button" onClick={() => removeEntry(entry.animeId).catch((err) => setError(err.message))}>
                                                    Quitar de biblioteca
                                                </button>
                                            </div>
                                        </article>
                                    ))}
                                </div>
                            )}
                        </ScrollReveal>
                    ))}
                </div>
            </ScrollReveal>
        </main>
    );
}

export default Library;
