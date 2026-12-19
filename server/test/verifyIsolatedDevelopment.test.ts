import assert from 'node:assert/strict';
import test from 'node:test';
import {
    assertIsolatedConnectionIdentity,
    ISOLATED_CONNECTION_IDENTITY_QUERY
} from '../src/db/verifyIsolatedDevelopment';

test('identity query uses a non-reserved authenticated_user alias and maps the MySQL result', () => {
    assert.match(ISOLATED_CONNECTION_IDENTITY_QUERY, /CURRENT_USER\(\) AS authenticated_user/);
    assert.doesNotMatch(ISOLATED_CONNECTION_IDENTITY_QUERY, /AS\s+current_user\b/i);

    assert.doesNotThrow(() => assertIsolatedConnectionIdentity({
        database_name: 'anime_catalog_dev',
        server_host: 'localhost',
        authenticated_user: 'anime_catalog_dev_user@127.0.0.1'
    }, 'anime_catalog_dev', 'anime_catalog_dev_user'));
});

test('connection identity verification still rejects another database, account, or non-loopback grant', () => {
    const identity = {
        database_name: 'anime_catalog_dev',
        server_host: 'localhost',
        authenticated_user: 'anime_catalog_dev_user@127.0.0.1'
    };
    assert.throws(() => assertIsolatedConnectionIdentity({ ...identity, database_name: 'anime_catalog' }, 'anime_catalog_dev', 'anime_catalog_dev_user'), /database/);
    assert.throws(() => assertIsolatedConnectionIdentity({ ...identity, authenticated_user: 'app_user@127.0.0.1' }, 'anime_catalog_dev', 'anime_catalog_dev_user'), /dedicated development user/);
    assert.throws(() => assertIsolatedConnectionIdentity({ ...identity, authenticated_user: 'anime_catalog_dev_user@%' }, 'anime_catalog_dev', 'anime_catalog_dev_user'), /loopback host/);
    assert.throws(() => assertIsolatedConnectionIdentity(undefined, 'anime_catalog_dev', 'anime_catalog_dev_user'), /database/);
});
