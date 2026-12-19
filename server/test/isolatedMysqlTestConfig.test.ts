import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'node:test';
import { getIsolatedMysqlTestConfig } from '../src/db/isolatedMysqlTestConfig';

const safeConfig = {
    MYSQL_TEST_DATABASE: 'anime_catalog_test_ci',
    MYSQL_TEST_HOST: '127.0.0.1',
    MYSQL_TEST_PORT: '3307',
    MYSQL_TEST_USER: 'catalog_test',
    MYSQL_TEST_PASSWORD: 'test-only'
};

test('integration database config ignores application DB values and accepts only explicit local test settings', () => {
    const config = getIsolatedMysqlTestConfig({
        ...safeConfig,
        MYSQL_DATABASE: 'anime_catalog',
        MYSQL_HOST: 'production.example',
        MYSQL_USER: 'application_user',
        MYSQL_PASSWORD: 'application_password'
    });
    assert.deepEqual(config, {
        database: 'anime_catalog_test_ci',
        host: '127.0.0.1',
        port: 3307,
        user: 'catalog_test',
        password: 'test-only'
    });
    assert.equal(config?.allowPublicKeyRetrieval, undefined);
    assert.equal(config?.serverPublicKey, undefined);
});

test('test config pins only an explicitly configured RSA public key path', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'animerep-mysql-key-'));
    const publicKeyPath = path.join(directory, 'mysql-public.pem');
    const { publicKey, privateKey } = generateKeyPairSync('rsa', {
        modulusLength: 2048,
        publicKeyEncoding: { type: 'spki', format: 'pem' },
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
    });
    try {
        fs.writeFileSync(publicKeyPath, publicKey, 'utf8');
        const config = getIsolatedMysqlTestConfig({
            ...safeConfig,
            MYSQL_TEST_SERVER_PUBLIC_KEY_PATH: publicKeyPath
        });
        assert.equal(config?.serverPublicKey?.type, 'public');
        assert.equal(config?.serverPublicKey?.asymmetricKeyType, 'rsa');
        assert.equal(config?.allowPublicKeyRetrieval, undefined);

        const privateKeyPath = path.join(directory, 'private.pem');
        fs.writeFileSync(privateKeyPath, privateKey, 'utf8');
        assert.throws(() => getIsolatedMysqlTestConfig({
            ...safeConfig,
            MYSQL_TEST_SERVER_PUBLIC_KEY_PATH: privateKeyPath
        }), /RSA public key/);
    } finally {
        fs.rmSync(directory, { recursive: true, force: true });
    }
});

test('untrusted public-key retrieval is an explicit isolated-test-only opt-in', () => {
    const config = getIsolatedMysqlTestConfig({
        ...safeConfig,
        MYSQL_TEST_ALLOW_PUBLIC_KEY_RETRIEVAL: 'true'
    });
    assert.equal(config?.allowPublicKeyRetrieval, true);
    assert.throws(() => getIsolatedMysqlTestConfig({
        ...safeConfig,
        MYSQL_TEST_ALLOW_PUBLIC_KEY_RETRIEVAL: 'yes'
    }), /exactly/);
    assert.throws(() => getIsolatedMysqlTestConfig({
        ...safeConfig,
        MYSQL_TEST_SERVER_PUBLIC_KEY_PATH: 'C:\\test\\key.pem',
        MYSQL_TEST_ALLOW_PUBLIC_KEY_RETRIEVAL: 'true'
    }), /not both/);
    assert.throws(() => getIsolatedMysqlTestConfig({
        ...safeConfig,
        MYSQL_TEST_HOST: 'mysql.remote.invalid',
        MYSQL_TEST_ALLOW_PUBLIC_KEY_RETRIEVAL: 'true'
    }), /loopback/);
    assert.throws(() => getIsolatedMysqlTestConfig({
        ...safeConfig,
        MYSQL_TEST_DATABASE: 'anime_catalog',
        MYSQL_TEST_ALLOW_PUBLIC_KEY_RETRIEVAL: 'true'
    }), /test prefix/);
});

test('integration tests refuse non-test databases, remote hosts, and inherited users', () => {
    assert.throws(() => getIsolatedMysqlTestConfig({ ...safeConfig, MYSQL_TEST_DATABASE: 'anime_catalog' }), /anime_catalog_test prefix/);
    assert.throws(() => getIsolatedMysqlTestConfig({ ...safeConfig, MYSQL_TEST_HOST: 'db.example.com' }), /loopback/);
    assert.throws(() => getIsolatedMysqlTestConfig({ ...safeConfig, MYSQL_TEST_USER: undefined, MYSQL_USER: 'root' }), /MYSQL_TEST_USER/);
    assert.equal(getIsolatedMysqlTestConfig({ MYSQL_HOST: 'localhost', MYSQL_DATABASE: 'anime_catalog' }), null);
});
