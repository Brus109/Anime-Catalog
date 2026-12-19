import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { assertDevelopmentCredentialsAreSeparate, getIsolatedDevelopmentConfig } from './db/isolatedDevelopmentConfig';

function safeErrorMessage(error: unknown, secrets: string[]): string {
    const message = error instanceof Error ? error.message : 'unknown error';
    return secrets.filter(Boolean).reduce((safe, secret) => safe.split(secret).join('[redacted]'), message);
}

function startIsolatedDevelopment() {
    const envFile = process.env.ANIMEREP_DEV_ENV_FILE || path.resolve(process.cwd(), '.env.dev.local');
    if (!path.isAbsolute(envFile) || !fs.existsSync(envFile)) {
        throw new Error('Set ANIMEREP_DEV_ENV_FILE to an existing absolute path, or create server/.env.dev.local first.');
    }

    const inherited = { ...process.env };
    if (inherited.NODE_ENV === 'production') throw new Error('The isolated development launcher refuses a production process environment.');
    const baseEnvPath = path.resolve(process.cwd(), '.env');
    const habitual = fs.existsSync(baseEnvPath) ? dotenv.parse(fs.readFileSync(baseEnvPath)) : {};
    const loaded = dotenv.config({ path: envFile, override: true, quiet: true });
    if (loaded.error) throw new Error('Could not load the isolated development environment file.');

    const config = getIsolatedDevelopmentConfig(process.env);
    assertDevelopmentCredentialsAreSeparate(config, habitual);
    assertDevelopmentCredentialsAreSeparate(config, inherited);

    if (process.argv[2] === 'migrate') {
        const migrationRunner = require('./db/migrate') as { main: () => Promise<void> };
        void migrationRunner.main().catch((error: unknown) => {
            console.error(`Isolated development migration failed: ${safeErrorMessage(error, [config.password, config.jwtSecret])}`);
            process.exitCode = 1;
        });
        return;
    }
    if (process.argv[2] === 'verify') {
        const verifier = require('./db/verifyIsolatedDevelopment') as { verifyIsolatedDevelopmentSchema: () => Promise<void> };
        void verifier.verifyIsolatedDevelopmentSchema().catch((error: unknown) => {
            console.error(`Isolated development schema verification failed: ${safeErrorMessage(error, [config.password, config.jwtSecret])}`);
            process.exitCode = 1;
        });
        return;
    }

    require('./index');
}

if (require.main === module) {
    try {
        startIsolatedDevelopment();
    } catch (error) {
        console.error(error instanceof Error ? error.message : 'Could not start isolated development.');
        process.exitCode = 1;
    }
}
