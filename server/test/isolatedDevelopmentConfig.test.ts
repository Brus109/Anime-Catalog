import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'node:test';
import { assertDevelopmentCredentialsAreSeparate, getIsolatedDevelopmentConfig } from '../src/db/isolatedDevelopmentConfig';

const normalEnv = {
    NODE_ENV: 'development',
    ANIMEREP_ISOLATED_DEV: 'true',
    ANIMEREP_DEV_CATALOG_PROVIDER: 'fixture',
    PORT: '5001',
    MYSQL_HOST: '127.0.0.1',
    MYSQL_PORT: '3306',
    MYSQL_USER: 'anime_catalog_dev_user',
    MYSQL_PASSWORD: 'unique-local-dev-password-value',
    MYSQL_DATABASE: 'anime_catalog_dev',
    LIBRARY_WORK_IDENTITY_ENABLED: 'true',
    JWT_SECRET: 'a-valid-random-development-jwt-secret-value',
    MYSQL_SERVER_PUBLIC_KEY_PATH: ''
};

function withRsaKey(callback: (keyPath: string) => void) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'animerep-dev-key-'));
    const keyPath = path.join(directory, 'mysql-public.pem');
    const { publicKey } = generateKeyPairSync('rsa', {
        modulusLength: 2048,
        publicKeyEncoding: { type: 'spki', format: 'pem' },
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
    });
    fs.writeFileSync(keyPath, publicKey, 'utf8');
    try { callback(keyPath); } finally { fs.rmSync(directory, { recursive: true, force: true }); }
}

test('isolated dev config requires the dedicated local database, account, ports, feature flag, and RSA pin', () => {
    withRsaKey((keyPath) => {
        const config = getIsolatedDevelopmentConfig({ ...normalEnv, MYSQL_SERVER_PUBLIC_KEY_PATH: keyPath });
        assert.equal(config.database, 'anime_catalog_dev');
        assert.equal(config.catalogProvider, 'fixture');
        assert.equal(config.user, 'anime_catalog_dev_user');
        assert.equal(config.appPort, 5001);
        assert.equal(config.serverPublicKey.asymmetricKeyType, 'rsa');
    });
});

test('isolated dev config allows explicit AniList only with read-format support enabled', () => {
    withRsaKey((keyPath) => {
        const env = {
            ...normalEnv, ANIMEREP_DEV_CATALOG_PROVIDER: 'anilist', ANILIST_READING_ENABLED: 'true',
            MYSQL_SERVER_PUBLIC_KEY_PATH: keyPath
        };
        const config = getIsolatedDevelopmentConfig(env);
        assert.equal(config.catalogProvider, 'anilist');
        assert.throws(() => getIsolatedDevelopmentConfig({ ...env, ANILIST_READING_ENABLED: 'false' }), /ANILIST_READING_ENABLED/);
        assert.throws(() => getIsolatedDevelopmentConfig({ ...env, ANIMEREP_DEV_CATALOG_PROVIDER: undefined }), /explicitly to fixture or anilist/);
    });
});

test('isolated dev config refuses production, usual/test schemas, remote hosts and the normal application user', () => {
    withRsaKey((keyPath) => {
        const base = { ...normalEnv, MYSQL_SERVER_PUBLIC_KEY_PATH: keyPath };
        for (const unsafe of [
            { ...base, NODE_ENV: 'production' },
            { ...base, MYSQL_DATABASE: 'anime_catalog' },
            { ...base, MYSQL_DATABASE: 'anime_catalog_test' },
            { ...base, MYSQL_DATABASE: 'other_db' },
            { ...base, MYSQL_HOST: 'mysql.example.net' },
            { ...base, MYSQL_USER: 'root' },
            { ...base, PORT: '5000' },
            { ...base, LIBRARY_WORK_IDENTITY_ENABLED: 'false' },
            { ...base, ANIMEREP_ISOLATED_DEV: undefined },
            { ...base, MYSQL_SERVER_PUBLIC_KEY_PATH: undefined }
        ]) assert.throws(() => getIsolatedDevelopmentConfig(unsafe));
    });
});

test('isolated dev credentials must differ from both base .env and inherited shell credentials', () => {
    assert.throws(() => assertDevelopmentCredentialsAreSeparate(
        { user: 'anime_catalog_dev_user', password: 'same-password', jwtSecret: 'dev-secret' },
        { MYSQL_USER: 'anime_catalog_dev_user' }
    ), /account must differ/);
    assert.throws(() => assertDevelopmentCredentialsAreSeparate(
        { user: 'anime_catalog_dev_user', password: 'same-password', jwtSecret: 'dev-secret' },
        { MYSQL_PASSWORD: 'same-password' }
    ), /password must differ/);
    assert.doesNotThrow(() => assertDevelopmentCredentialsAreSeparate(
        { user: 'anime_catalog_dev_user', password: 'new-unique-password', jwtSecret: 'new-jwt-secret' },
        { MYSQL_USER: 'root', MYSQL_PASSWORD: 'habitual-secret' }
    ));
    assert.throws(() => assertDevelopmentCredentialsAreSeparate(
        { user: 'anime_catalog_dev_user', password: 'new-unique-password', jwtSecret: 'same-jwt-secret' },
        { JWT_SECRET: 'same-jwt-secret' }
    ), /JWT_SECRET must differ/);
});
