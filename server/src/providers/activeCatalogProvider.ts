import { anilistProvider } from './anilistProvider';
import { CatalogProvider } from './catalogProvider';
import { developmentFixtureProvider } from './developmentFixtureProvider';

export function selectCatalogProvider(env: Record<string, string | undefined>): CatalogProvider {
    const selectedProvider = env.ANIMEREP_DEV_CATALOG_PROVIDER;
    const isolated = env.ANIMEREP_ISOLATED_DEV === 'true';
    if (!isolated && !selectedProvider) return anilistProvider;
    const local = ['localhost', '127.0.0.1', '::1'].includes((env.MYSQL_HOST || '').toLowerCase());
    if (env.NODE_ENV === 'production' || !isolated
        || env.MYSQL_DATABASE !== 'anime_catalog_dev' || env.MYSQL_USER !== 'anime_catalog_dev_user'
        || !local || env.LIBRARY_WORK_IDENTITY_ENABLED !== 'true') {
        throw new Error('Development catalog providers are restricted to the isolated anime_catalog_dev environment.');
    }
    if (selectedProvider === 'fixture') return developmentFixtureProvider;
    if (selectedProvider === 'anilist') {
        if (env.ANILIST_READING_ENABLED !== 'true') {
            throw new Error('Set ANILIST_READING_ENABLED=true to use real AniList reading works in isolated development.');
        }
        if (env.ANILIST_USAGE_AUTHORIZED !== 'true') {
            throw new Error('Real AniList requests in this tracker require explicit authorization before activation.');
        }
        return anilistProvider;
    }
    throw new Error('Set ANIMEREP_DEV_CATALOG_PROVIDER explicitly to fixture or anilist in isolated development.');
}

export function isUnifiedLibraryEnabled(
    env: Record<string, string | undefined>,
    provider: CatalogProvider
): boolean {
    if (env.LIBRARY_WORK_IDENTITY_ENABLED !== 'true') return false;
    return provider.id !== 'anilist'
        || (env.ANILIST_USAGE_AUTHORIZED === 'true' && env.ANILIST_LIBRARY_STORAGE_AUTHORIZED === 'true');
}

// The fixture and AniList-backed library are selectable only through the guarded dev bootstrap.
export const activeCatalogProvider: CatalogProvider = selectCatalogProvider(process.env);
