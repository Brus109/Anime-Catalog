import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { anilistProvider } from '../src/providers/anilistProvider';
import { isUnifiedLibraryEnabled, selectCatalogProvider } from '../src/providers/activeCatalogProvider';
import { createDevelopmentFixtureProvider, DEVELOPMENT_FIXTURE_PROVIDER_ID } from '../src/providers/developmentFixtureProvider';
import { createAnimeRouter } from '../src/routes/anime';
import { createWorksRouter } from '../src/routes/works';

test('AniList remains the normal default; explicit provider overrides require isolated development', () => {
    assert.equal(selectCatalogProvider({}), anilistProvider);
    assert.throws(() => selectCatalogProvider({ ANIMEREP_DEV_CATALOG_PROVIDER: 'anilist' }), /restricted to the isolated/);
});

test('demo catalog cannot be selected in production or outside the isolated database and user', () => {
    const env = {
        NODE_ENV: 'development', ANIMEREP_ISOLATED_DEV: 'true', ANIMEREP_DEV_CATALOG_PROVIDER: 'fixture',
        MYSQL_DATABASE: 'anime_catalog_dev', MYSQL_USER: 'anime_catalog_dev_user', MYSQL_HOST: '127.0.0.1',
        LIBRARY_WORK_IDENTITY_ENABLED: 'true'
    };
    assert.equal(selectCatalogProvider(env).id, DEVELOPMENT_FIXTURE_PROVIDER_ID);
    for (const unsafe of [
        { ...env, NODE_ENV: 'production' },
        { ...env, MYSQL_DATABASE: 'anime_catalog' },
        { ...env, MYSQL_DATABASE: 'anime_catalog_test' },
        { ...env, MYSQL_HOST: 'remote.example' },
        { ...env, MYSQL_USER: 'root' },
        { ...env, LIBRARY_WORK_IDENTITY_ENABLED: 'false' },
        { ...env, ANIMEREP_ISOLATED_DEV: 'false' }
    ]) assert.throws(() => selectCatalogProvider(unsafe), /restricted to the isolated/);
});

test('real AniList selection is isolated and gated by usage and library-storage authorization', () => {
    const env = {
        NODE_ENV: 'development', ANIMEREP_ISOLATED_DEV: 'true', ANIMEREP_DEV_CATALOG_PROVIDER: 'anilist',
        MYSQL_DATABASE: 'anime_catalog_dev', MYSQL_USER: 'anime_catalog_dev_user', MYSQL_HOST: '127.0.0.1',
        LIBRARY_WORK_IDENTITY_ENABLED: 'true', ANILIST_READING_ENABLED: 'true', ANILIST_USAGE_AUTHORIZED: 'true'
    };
    assert.equal(selectCatalogProvider(env), anilistProvider);
    assert.equal(isUnifiedLibraryEnabled(env, anilistProvider), false);
    assert.equal(isUnifiedLibraryEnabled({ ...env, ANILIST_LIBRARY_STORAGE_AUTHORIZED: 'true' }, anilistProvider), true);
    assert.equal(isUnifiedLibraryEnabled({ ...env, LIBRARY_WORK_IDENTITY_ENABLED: 'false', ANILIST_LIBRARY_STORAGE_AUTHORIZED: 'true' }, anilistProvider), false);
    assert.equal(isUnifiedLibraryEnabled({ ...env, LIBRARY_WORK_IDENTITY_ENABLED: 'true' }, createDevelopmentFixtureProvider()), true);
    assert.throws(() => selectCatalogProvider({ ...env, ANILIST_USAGE_AUTHORIZED: 'false' }), /require explicit authorization/);
    assert.throws(() => selectCatalogProvider({ ...env, ANILIST_READING_ENABLED: 'false' }), /ANILIST_READING_ENABLED/);
    assert.throws(() => selectCatalogProvider({ ...env, MYSQL_DATABASE: 'anime_catalog' }), /restricted to the isolated/);
    assert.throws(() => selectCatalogProvider({ ...env, ANIMEREP_ISOLATED_DEV: 'false' }), /restricted to the isolated/);
});

test('demo provider searches anime and reading formats, resolves only exact identities, and uses fixture relations', async () => {
    const provider = createDevelopmentFixtureProvider();
    const anime = await provider.search({ type: 'ANIME', query: 'luces de prueba' });
    assert.equal(anime.works.length, 1);
    assert.equal(anime.works[0]?.externalIds[0]?.provider, DEVELOPMENT_FIXTURE_PROVIDER_ID);
    assert.match(anime.works[0]?.coverImage || '', /^data:image\/svg\+xml,/);
    assert.ok((anime.works[0]?.coverImage || '').length < 1000, 'Synthetic local covers must fit the current library image column.');
    assert.equal((await provider.search({ type: 'MANGA', format: 'MANHWA' })).works[0]?.format, 'MANHWA');
    assert.equal((await provider.search({ type: 'MANGA', format: 'NOVEL' })).works[0]?.format, 'NOVEL');
    for (const format of ['MANGA', 'MANHWA', 'MANHUA', 'NOVEL', 'ONE_SHOT']) {
        const result = await provider.search({ type: 'MANGA', format });
        assert.ok(result.works.length > 0, `Expected fixture catalog results for ${format}`);
        assert.ok(result.works.every((item) => item.format === format));
    }
    assert.equal((await provider.getDetails({ provider: DEVELOPMENT_FIXTURE_PROVIDER_ID, contentType: 'ANIME', value: '4200000001' }))?.type, 'ANIME');
    assert.equal(await provider.getDetails({ provider: 'anilist', contentType: 'ANIME', value: 'dev-anime-001' }), null);
    const relations = await provider.getRelations!({ provider: DEVELOPMENT_FIXTURE_PROVIDER_ID, contentType: 'ANIME', value: '4200000001' });
    assert.deepEqual(relations.map((relation) => relation.relationType), ['SOURCE', 'SEQUEL']);
    assert.equal(relations[0]?.work.type, 'MANGA');
    assert.equal(relations[0]?.work.externalIds[0]?.provider, DEVELOPMENT_FIXTURE_PROVIDER_ID);
    assert.equal((await provider.getRecommendations!({ provider: DEVELOPMENT_FIXTURE_PROVIDER_ID, contentType: 'ANIME', value: '4200000001' })).length, 1);
});

test('demo fixture serves real local HTTP routes for home, anime detail, manga detail and cross-format relations', async () => {
    const provider = createDevelopmentFixtureProvider();
    const app = express();
    app.use('/api', createAnimeRouter(provider));
    app.use('/api/works', createWorksRouter(provider));
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected the local fixture HTTP server to bind an ephemeral port.');
    const baseUrl = `http://127.0.0.1:${address.port}/api`;
    try {
        const homeResponse = await fetch(`${baseUrl}/popular`);
        assert.equal(homeResponse.status, 200);
        assert.equal((await homeResponse.json() as Array<{ id: number }>)[0]?.id, 4200000001);

        const animeResponse = await fetch(`${baseUrl}/anime/4200000001`);
        assert.equal((await animeResponse.json() as { title: string }).title, '[DEMO] Las luces de prueba');

        const mangaResponse = await fetch(`${baseUrl}/works/${DEVELOPMENT_FIXTURE_PROVIDER_ID}/manga/dev-manhwa-001`);
        assert.equal((await mangaResponse.json() as { format: string }).format, 'MANHWA');

        const capabilities = await fetch(`${baseUrl}/works/capabilities`);
        const capabilityBody = await capabilities.json() as { provider: string; supportedTypes: string[]; searchFormats: Record<string, string[]> };
        assert.equal(capabilityBody.provider, DEVELOPMENT_FIXTURE_PROVIDER_ID);
        assert.deepEqual(capabilityBody.supportedTypes, ['ANIME', 'MANGA']);
        assert.deepEqual(capabilityBody.searchFormats.MANGA, ['MANGA', 'MANHWA', 'MANHUA', 'NOVEL', 'ONE_SHOT']);

        const popularReads = await fetch(`${baseUrl}/works/popular?type=MANGA&page=1`);
        const popularBody = await popularReads.json() as { provider: string; works: Array<{ format?: string }> };
        assert.equal(popularBody.provider, DEVELOPMENT_FIXTURE_PROVIDER_ID);
        assert.deepEqual([...new Set(popularBody.works.map((item) => item.format))], ['MANGA', 'MANHWA', 'MANHUA', 'NOVEL', 'ONE_SHOT']);

        const relationResponse = await fetch(`${baseUrl}/works/${DEVELOPMENT_FIXTURE_PROVIDER_ID}/anime/4200000001/relations`);
        const relationBody = await relationResponse.json() as { relations: Array<{ relationType: string; work: { type: string } }> };
        assert.equal(relationBody.relations[0]?.relationType, 'SOURCE');
        assert.equal(relationBody.relations[0]?.work.type, 'MANGA');
    } finally {
        await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
});
