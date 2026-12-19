import type { LibraryApiMode } from './libraryApi';

export const DEVELOPMENT_FIXTURE_PROVIDER_ID = 'animerep-dev-fixture';

type ProviderPolicyEnvironment = {
    nodeEnv?: string;
    configuredProviderId?: string;
};

export function isLibraryProviderAllowed(
    providerId: string | undefined,
    apiMode: LibraryApiMode,
    environment: ProviderPolicyEnvironment = {
        nodeEnv: process.env.NODE_ENV,
        configuredProviderId: process.env.REACT_APP_CATALOG_PROVIDER_ID
    }
): boolean {
    if (providerId === 'anilist') return true;
    return providerId === DEVELOPMENT_FIXTURE_PROVIDER_ID
        && apiMode === 'unified'
        && environment.nodeEnv === 'development'
        && environment.configuredProviderId === DEVELOPMENT_FIXTURE_PROVIDER_ID;
}
