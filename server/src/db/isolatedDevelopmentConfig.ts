import { getMysqlServerAuthOptions } from './mysqlServerAuthOptions';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

export type IsolatedDevelopmentConfig = {
    host: string;
    port: number;
    user: string;
    password: string;
    database: 'anime_catalog_dev';
    catalogProvider: 'fixture' | 'anilist';
    serverPublicKey: NonNullable<ReturnType<typeof getMysqlServerAuthOptions>['serverPublicKey']>;
    appPort: number;
    jwtSecret: string;
};

export function getIsolatedDevelopmentConfig(env: Record<string, string | undefined>): IsolatedDevelopmentConfig {
    if (env.NODE_ENV === 'production') throw new Error('The isolated development environment cannot run in production.');
    if (env.ANIMEREP_ISOLATED_DEV !== 'true') throw new Error('Set ANIMEREP_ISOLATED_DEV=true to enable isolated development.');
    if (env.MYSQL_DATABASE !== 'anime_catalog_dev') throw new Error('Isolated development requires MYSQL_DATABASE=anime_catalog_dev.');

    const host = env.MYSQL_HOST?.toLowerCase();
    if (!host || !LOCAL_HOSTS.has(host)) throw new Error('Isolated development requires an explicit loopback MYSQL_HOST.');
    if (env.MYSQL_USER !== 'anime_catalog_dev_user') throw new Error('Isolated development requires the dedicated anime_catalog_dev_user account.');
    if (!env.MYSQL_PASSWORD || env.MYSQL_PASSWORD.length < 20) throw new Error('Set a unique MYSQL_PASSWORD of at least 20 characters for the isolated development user.');

    const port = Number(env.MYSQL_PORT);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Set a valid MYSQL_PORT explicitly.');
    const appPort = Number(env.PORT);
    if (appPort !== 5001) throw new Error('Isolated development must use PORT=5001 to avoid the habitual backend port.');
    if (env.LIBRARY_WORK_IDENTITY_ENABLED !== 'true') throw new Error('Set LIBRARY_WORK_IDENTITY_ENABLED=true only in the isolated development environment.');
    if (env.ANIMEREP_DEV_CATALOG_PROVIDER !== 'fixture' && env.ANIMEREP_DEV_CATALOG_PROVIDER !== 'anilist') {
        throw new Error('Set ANIMEREP_DEV_CATALOG_PROVIDER explicitly to fixture or anilist.');
    }
    if (env.ANIMEREP_DEV_CATALOG_PROVIDER === 'anilist' && env.ANILIST_READING_ENABLED !== 'true') {
        throw new Error('Set ANILIST_READING_ENABLED=true when selecting AniList for real reading works.');
    }
    if (typeof env.JWT_SECRET !== 'string' || env.JWT_SECRET.length < 32 || /replace_with|changeme|your_|example/i.test(env.JWT_SECRET)) {
        throw new Error('Set a unique development JWT_SECRET of at least 32 characters.');
    }

    const auth = getMysqlServerAuthOptions(env);
    if (!auth.serverPublicKey) throw new Error('Set MYSQL_SERVER_PUBLIC_KEY_PATH to the trusted local MySQL RSA public key.');
    return {
        host, port, user: env.MYSQL_USER, password: env.MYSQL_PASSWORD,
        database: 'anime_catalog_dev', catalogProvider: env.ANIMEREP_DEV_CATALOG_PROVIDER, serverPublicKey: auth.serverPublicKey, appPort,
        jwtSecret: env.JWT_SECRET
    };
}

export function assertDevelopmentCredentialsAreSeparate(
    dev: Pick<IsolatedDevelopmentConfig, 'user' | 'password' | 'jwtSecret'>,
    habitual: Record<string, string | undefined>
): void {
    if ((habitual.MYSQL_USER && dev.user === habitual.MYSQL_USER)
        || (habitual.MYSQL_TEST_USER && dev.user === habitual.MYSQL_TEST_USER)) {
        throw new Error('The isolated development account must differ from habitual and test MySQL users.');
    }
    if ((habitual.MYSQL_PASSWORD && dev.password === habitual.MYSQL_PASSWORD)
        || (habitual.MYSQL_TEST_PASSWORD && dev.password === habitual.MYSQL_TEST_PASSWORD)) {
        throw new Error('The isolated development password must differ from habitual and test database passwords.');
    }
    if (habitual.JWT_SECRET && dev.jwtSecret === habitual.JWT_SECRET) throw new Error('The isolated development JWT_SECRET must differ from the habitual application secret.');
}
