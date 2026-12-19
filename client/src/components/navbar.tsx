import { useEffect, useRef, useState } from 'react';
import '../styles/navbar.css';
import logo from '../assets/logo.png';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faBookmark, faBookOpen, faCircleUser, faMagnifyingGlass, faRightFromBracket, faSliders, faStar, faTv } from '@fortawesome/free-solid-svg-icons';
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Work, WorkSearchResponse } from '../types/work';
import { fetchJsonCached } from '../utils/apiCache';
import { clearStoredAuthUser, getStoredAuthUser, StoredAuthUser, subscribeToAuthChanges } from '../utils/authStorage';
import { prepareAnimeCoverTransition } from '../utils/animeTransitions';
import { prepareWorkCoverTransition } from '../utils/workTransitions';
import { workFormatLabel } from '../utils/workFormatLabels';
import API_BASE_URL from '../utils/apiBaseUrl';

const Navbar = () => {
    const navigate = useNavigate();
    const location = useLocation();
    const [query, setQuery] = useState('');
    const [results, setResults] = useState<Work[]>([]);
    const [searchProvider, setSearchProvider] = useState('anilist');
    const [isLoading, setIsLoading] = useState(false);
    const [isOpen, setIsOpen] = useState(false);
    const [error, setError] = useState('');
    const [authUser, setAuthUser] = useState<StoredAuthUser | null>(() => getStoredAuthUser());
    const [isScrolled, setIsScrolled] = useState(() => window.scrollY > 18);
    const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
    const searchRef = useRef<HTMLDivElement | null>(null);
    const accountMenuRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        let frame = 0;
        const onScroll = () => {
            if (frame) return;
            frame = window.requestAnimationFrame(() => {
                setIsScrolled(window.scrollY > 18);
                frame = 0;
            });
        };
        window.addEventListener("scroll", onScroll, { passive: true });
        return () => {
            window.removeEventListener("scroll", onScroll);
            if (frame) window.cancelAnimationFrame(frame);
        };
    }, []);

    useEffect(() => {
        if (!query.trim()) {
            setResults([]);
            setIsOpen(false);
            setError('');
            return;
        }

        const controller = new AbortController();
        const timeoutId = window.setTimeout(async () => {
            try {
                setIsLoading(true);
                setError('');

                const data = await fetchJsonCached<WorkSearchResponse>(
                    `${API_BASE_URL}/works/search?type=ALL&q=${encodeURIComponent(query.trim())}&perPage=8`,
                    `navbar-work-search-${query.trim().toLowerCase()}`,
                    30 * 1000,
                    controller.signal
                );

                setSearchProvider(data.provider);
                setResults(Array.isArray(data.works) ? data.works : []);
                setIsOpen(true);
            } catch (err) {
                if ((err as Error).name === 'AbortError') {
                    return;
                }

                setResults([]);
                setIsOpen(true);
                setError(err instanceof Error ? err.message : 'No pudimos buscar obras.');
            } finally {
                setIsLoading(false);
            }
        }, 260);

        return () => {
            controller.abort();
            window.clearTimeout(timeoutId);
        };
    }, [query]);

    useEffect(() => {
        const handleOutsideClick = (event: MouseEvent) => {
            if (!searchRef.current?.contains(event.target as Node)) {
                setIsOpen(false);
            }

            if (!accountMenuRef.current?.contains(event.target as Node)) {
                setIsAccountMenuOpen(false);
            }
        };

        document.addEventListener('mousedown', handleOutsideClick);
        return () => document.removeEventListener('mousedown', handleOutsideClick);
    }, []);

    useEffect(() => {
        return subscribeToAuthChanges(() => {
            setAuthUser(getStoredAuthUser());
        });
    }, []);

    const handleSelectWork = (work: Work, image: HTMLImageElement | null) => {
        const externalId = work.externalIds.find((candidate) => candidate.provider === searchProvider && candidate.contentType === work.type)
            || work.externalIds.find((candidate) => candidate.contentType === work.type);
        if (!externalId) return;
        const isLegacyAnime = work.type === 'ANIME' && externalId.provider === 'anilist' && /^\d+$/.test(externalId.value) && Number.isSafeInteger(Number(externalId.value));
        if (isLegacyAnime) {
            prepareAnimeCoverTransition(image, Number(externalId.value));
        } else {
            prepareWorkCoverTransition(image, externalId.provider, externalId.contentType, externalId.value);
        }
        setQuery('');
        setResults([]);
        setIsOpen(false);
        navigate(isLegacyAnime ? `/anime/${encodeURIComponent(externalId.value)}` : `/works/${encodeURIComponent(externalId.provider)}/${externalId.contentType.toLowerCase()}/${encodeURIComponent(externalId.value)}`, { viewTransition: true });
    };

    const handleLogout = () => {
        clearStoredAuthUser();
        setIsAccountMenuOpen(false);
        navigate("/");
    };

    const userLabel = authUser?.email?.split("@")[0] || "Cuenta";

    return (
        <nav className={`navbar${isScrolled ? " is-scrolled" : ""}`}>
            <div className='navbar-left'>
                <Link to="/" className="logo" viewTransition>
                    <img src={logo} alt="AnimeRep" />
                    <div className="logo-block">
                        <span className="logo-text">AnimeRep</span>
                        <span className="logo-subtitle">Descubre tu próximo anime</span>
                    </div>
                </Link>
            </div>
            <div className='navbar-right'>
                <ul className='nav-links'>
                    <li>
                        <div className='search-shell' ref={searchRef}>
                        <div className='search-container'>
                            <FontAwesomeIcon icon={faMagnifyingGlass} className="search-icon" />
                            <input
                                type="search"
                                aria-label="Buscar anime o manga"
                                placeholder='Buscar anime o manga'
                                className='search-input'
                                value={query}
                                onChange={(event) => setQuery(event.target.value)}
                                onKeyDown={(event) => {
                                    if (event.key === 'Escape') setIsOpen(false);
                                    if (event.key === 'Enter' && query.trim()) {
                                        setIsOpen(false);
                                        navigate(`/search?q=${encodeURIComponent(query.trim())}&type=ALL`, { viewTransition: true });
                                    }
                                }}
                                onFocus={() => {
                                    if (query.trim()) {
                                        setIsOpen(true);
                                    }
                                }}
                            />
                        </div>
                        {isOpen ? (
                            <div className="search-dropdown">
                                {isLoading ? <div className="search-state">Buscando...</div> : null}
                                {!isLoading && error ? <div className="search-state error">{error}</div> : null}
                                {!isLoading && !error && results.length === 0 ? (
                                    <div className="search-state">No encontramos obras.</div>
                                ) : null}
                                {!isLoading && !error && results.length > 0 ? (
                                    <ul className="search-results">
                                        {results.map((work) => (
                                            <li key={work.externalIds.map((item) => `${item.provider}:${item.contentType}:${item.value}`).join('|')}>
                                                <button
                                                    type="button"
                                                    className="search-result"
                                                    onClick={(event) => handleSelectWork(work, event.currentTarget.querySelector("img"))}
                                                >
                                                    <img src={work.coverImage || ''} alt={work.title} className="search-result-image" />
                                                    <span className="search-result-copy">
                                                        <strong>{work.title}</strong>
                                                        <small>{workFormatLabel(work.format, work.origin?.countryCode) || (work.type === 'ANIME' ? 'Anime' : 'Lectura')}</small>
                                                    </span>
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                ) : null}
                                {query.trim() && !isLoading && !error ? <Link className="search-all-results" to={`/search?q=${encodeURIComponent(query.trim())}&type=ALL`} viewTransition onClick={() => setIsOpen(false)}>Ver resultados y filtros avanzados</Link> : null}
                            </div>
                        ) : null}
                        </div>
                    </li>
                    <li>
                        <Link to="/anime" viewTransition aria-current={location.pathname === "/anime" || location.pathname.startsWith("/anime/") ? "page" : undefined} className={`nav-item nav-link${location.pathname === "/anime" || location.pathname.startsWith("/anime/") ? " active" : " muted"}`}>
                            <FontAwesomeIcon icon={faTv} />
                            <span>Anime</span>
                        </Link>
                    </li>
                    <li>
                        <Link to="/manga" viewTransition aria-current={location.pathname === "/manga" ? "page" : undefined} className={`nav-item nav-link${location.pathname === "/manga" ? " active" : " muted"}`}>
                            <FontAwesomeIcon icon={faBookOpen} />
                            <span>Manga</span>
                        </Link>
                    </li>
                    {authUser ? (
                        <li>
                            <Link
                                to="/library"
                                viewTransition
                                className={location.pathname === "/library" ? "nav-item nav-link active" : "nav-item nav-link muted"}
                            >
                                <FontAwesomeIcon icon={faBookmark}/>
                                <span>Biblioteca</span>
                            </Link>
                        </li>
                    ) : null}
                    <li>
                        <Link
                            to="/search"
                            viewTransition
                            className={location.pathname === "/search" ? "nav-item nav-link active" : "nav-item nav-link muted"}
                        >
                            <FontAwesomeIcon icon={faSliders} />
                            <span>Búsqueda avanzada</span>
                        </Link>
                    </li>
                    <li>
                        <Link
                            to="/recommendations"
                            viewTransition
                            className={location.pathname === "/recommendations" ? "nav-item nav-link active" : "nav-item nav-link muted"}
                        >
                            <FontAwesomeIcon icon={faStar} />
                            <span>Recomendaciones</span>
                        </Link>
                    </li>
                    <li>
                        {authUser ? (
                            <div className="account-shell" ref={accountMenuRef}>
                                <button
                                    type="button"
                                    className="account-trigger"
                                    onClick={() => setIsAccountMenuOpen((current) => !current)}
                                >
                                    <FontAwesomeIcon icon={faCircleUser} />
                                    <span>{userLabel}</span>
                                </button>
                                {isAccountMenuOpen ? (
                                    <div className="account-menu">
                                        <div className="account-summary">
                                            <strong>{userLabel}</strong>
                                            <span>{authUser.email}</span>
                                        </div>
                                        <button type="button" className="account-action" onClick={handleLogout}>
                                            <FontAwesomeIcon icon={faRightFromBracket} />
                                            <span>Cerrar sesion</span>
                                        </button>
                                    </div>
                                ) : null}
                            </div>
                        ) : (
                            <Link to="/auth/signin" className="SignIn" viewTransition>Iniciar sesión</Link>
                        )}
                    </li>
                </ul>
                
            </div>
        </nav>
    );
};

export default Navbar;
