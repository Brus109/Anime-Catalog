import { useEffect, useRef, useState } from 'react';
import '../styles/navbar.css';
import logo from '../assets/logo.png';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faBookmark, faCircleUser, faMagnifyingGlass, faRightFromBracket, faSliders, faStar } from '@fortawesome/free-solid-svg-icons';
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Anime } from '../types/anime';
import { fetchJsonCached } from '../utils/apiCache';
import { clearStoredAuthUser, getStoredAuthUser, StoredAuthUser, subscribeToAuthChanges } from '../utils/authStorage';
import { prepareAnimeCoverTransition } from '../utils/animeTransitions';

const Navbar = () => {
    const navigate = useNavigate();
    const location = useLocation();
    const [query, setQuery] = useState('');
    const [results, setResults] = useState<Anime[]>([]);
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

                const data = await fetchJsonCached<Anime[]>(
                    `http://localhost:5000/api/search?q=${encodeURIComponent(query)}`,
                    `navbar-search-${query.trim().toLowerCase()}`,
                    30 * 1000,
                    controller.signal
                );

                setResults(Array.isArray(data) ? data : []);
                setIsOpen(true);
            } catch (err) {
                if ((err as Error).name === 'AbortError') {
                    return;
                }

                setResults([]);
                setIsOpen(true);
                setError(err instanceof Error ? err.message : 'No pudimos buscar animes.');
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

    const handleSelectAnime = (animeId: number, image: HTMLImageElement | null) => {
        prepareAnimeCoverTransition(image, animeId);
        setQuery('');
        setResults([]);
        setIsOpen(false);
        navigate(`/anime/${animeId}`, { viewTransition: true });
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
                                type="text"
                                placeholder='Buscar anime por título'
                                className='search-input'
                                value={query}
                                onChange={(event) => setQuery(event.target.value)}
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
                                    <div className="search-state">No encontramos resultados.</div>
                                ) : null}
                                {!isLoading && !error && results.length > 0 ? (
                                    <ul className="search-results">
                                        {results.map((anime) => (
                                            <li key={anime.id}>
                                                <button
                                                    type="button"
                                                    className="search-result"
                                                    onClick={(event) => handleSelectAnime(anime.id, event.currentTarget.querySelector("img"))}
                                                >
                                                    <img src={anime.image} alt={anime.title} className="search-result-image" />
                                                    <span className="search-result-copy">
                                                        <strong>{anime.title}</strong>
                                                    </span>
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                ) : null}
                            </div>
                        ) : null}
                        </div>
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
