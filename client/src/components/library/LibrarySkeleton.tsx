function LibrarySkeleton() {
    return (
        <main className="library-page" aria-busy="true" aria-label="Cargando tu biblioteca">
            <div className="library-shell">
                <div className="library-header library-header-skeleton"><div><i /><i /><i /></div><i /></div>
                <div className="library-stats" aria-hidden="true">{Array.from({ length: 5 }, (_, index) => <i className="library-stat-skeleton" key={index} />)}</div>
                <div className="library-skeleton-grid" aria-hidden="true">
                    {Array.from({ length: 6 }, (_, index) => <i className="library-card-skeleton" key={index} />)}
                </div>
            </div>
        </main>
    );
}

export default LibrarySkeleton;
