import { createPublicKey, KeyObject } from 'crypto';
import fs from 'fs';
import path from 'path';

export type IsolatedMysqlTestConfig = {
    database: string;
    host: string;
    port: number;
    user: string;
    password: string;
    serverPublicKey?: KeyObject;
    allowPublicKeyRetrieval?: true;
};

export function getIsolatedMysqlTestConfig(env: Record<string, string | undefined>): IsolatedMysqlTestConfig | null {
    const database = env.MYSQL_TEST_DATABASE;
    if (!database) return null;
    if (!/^anime_catalog_test(?:_[a-z0-9_]+)?$/i.test(database)) {
        throw new Error('MYSQL_TEST_DATABASE must use the anime_catalog_test prefix.');
    }

    const host = env.MYSQL_TEST_HOST;
    if (!host || !['localhost', '127.0.0.1', '::1'].includes(host.toLowerCase())) {
        throw new Error('MYSQL_TEST_HOST must explicitly target localhost or a loopback address.');
    }
    const user = env.MYSQL_TEST_USER;
    if (!user) throw new Error('MYSQL_TEST_USER must be explicitly configured; app credentials are never reused.');

    const port = Number(env.MYSQL_TEST_PORT || 3306);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error('MYSQL_TEST_PORT must be a valid TCP port.');
    }

    const keyPath = env.MYSQL_TEST_SERVER_PUBLIC_KEY_PATH;
    const allowKeyRetrieval = env.MYSQL_TEST_ALLOW_PUBLIC_KEY_RETRIEVAL;
    if (allowKeyRetrieval !== undefined && allowKeyRetrieval !== 'true' && allowKeyRetrieval !== 'false') {
        throw new Error('MYSQL_TEST_ALLOW_PUBLIC_KEY_RETRIEVAL must be exactly "true" or "false".');
    }
    if (keyPath && allowKeyRetrieval === 'true') {
        throw new Error('Use the pinned test RSA key or public-key retrieval, not both.');
    }

    let serverPublicKey: KeyObject | undefined;
    if (keyPath) {
        if (!path.isAbsolute(keyPath)) {
            throw new Error('MYSQL_TEST_SERVER_PUBLIC_KEY_PATH must be an absolute path.');
        }
        let keyPem: Buffer;
        try {
            keyPem = fs.readFileSync(keyPath);
        } catch {
            throw new Error('MYSQL_TEST_SERVER_PUBLIC_KEY_PATH must point to a readable PEM public key.');
        }
        const pemHeader = keyPem.toString('ascii').match(/-----BEGIN ([A-Z ]+)-----/)?.[1];
        if (pemHeader !== 'PUBLIC KEY' && pemHeader !== 'RSA PUBLIC KEY') {
            throw new Error('MYSQL_TEST_SERVER_PUBLIC_KEY_PATH must contain a PEM RSA public key, not a private key.');
        }
        try {
            serverPublicKey = createPublicKey(keyPem);
        } catch {
            throw new Error('MYSQL_TEST_SERVER_PUBLIC_KEY_PATH must point to a valid PEM RSA public key.');
        }
        if (serverPublicKey.type !== 'public' || serverPublicKey.asymmetricKeyType !== 'rsa') {
            throw new Error('The pinned MySQL test key must be an RSA public key, not a private key or another key type.');
        }
    }

    return {
        database,
        host,
        port,
        user,
        password: env.MYSQL_TEST_PASSWORD ?? '',
        ...(serverPublicKey ? { serverPublicKey } : {}),
        ...(allowKeyRetrieval === 'true' ? { allowPublicKeyRetrieval: true as const } : {})
    };
}
