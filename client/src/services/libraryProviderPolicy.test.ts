import { isLibraryProviderAllowed, DEVELOPMENT_FIXTURE_PROVIDER_ID } from './libraryProviderPolicy';

const isolatedDevelopment = {
    nodeEnv: 'development',
    configuredProviderId: DEVELOPMENT_FIXTURE_PROVIDER_ID
};

test('allows the configured synthetic provider only through unified development API', () => {
    expect(isLibraryProviderAllowed(DEVELOPMENT_FIXTURE_PROVIDER_ID, 'unified', isolatedDevelopment)).toBe(true);
});

test('keeps AniList behavior and rejects synthetic providers in legacy mode', () => {
    expect(isLibraryProviderAllowed('anilist', 'legacy', { nodeEnv: 'production' })).toBe(true);
    expect(isLibraryProviderAllowed(DEVELOPMENT_FIXTURE_PROVIDER_ID, 'legacy', isolatedDevelopment)).toBe(false);
});

test.each([
    ['production', DEVELOPMENT_FIXTURE_PROVIDER_ID],
    ['development', 'anilist'],
    ['development', undefined]
])('rejects synthetic provider when environment is %s and configured provider is %s', (nodeEnv, configuredProviderId) => {
    expect(isLibraryProviderAllowed(DEVELOPMENT_FIXTURE_PROVIDER_ID, 'unified', { nodeEnv, configuredProviderId })).toBe(false);
});

test('does not allow a different provider merely because it is configured', () => {
    expect(isLibraryProviderAllowed('untrusted-provider', 'unified', {
        nodeEnv: 'development', configuredProviderId: 'untrusted-provider'
    })).toBe(false);
});
