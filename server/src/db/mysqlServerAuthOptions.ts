import { createPublicKey, KeyObject } from 'crypto';
import fs from 'fs';
import path from 'path';

export type MysqlServerAuthOptions = { serverPublicKey?: KeyObject };

export function getMysqlServerAuthOptions(env: Record<string, string | undefined>): MysqlServerAuthOptions {
    const keyPath = env.MYSQL_SERVER_PUBLIC_KEY_PATH;
    if (!keyPath) return {};
    if (!path.isAbsolute(keyPath)) throw new Error('MYSQL_SERVER_PUBLIC_KEY_PATH must be an absolute path.');

    let key: Buffer;
    try {
        key = fs.readFileSync(keyPath);
    } catch {
        throw new Error('MYSQL_SERVER_PUBLIC_KEY_PATH must reference a readable RSA public key.');
    }
    const header = key.toString('ascii').match(/-----BEGIN ([A-Z ]+)-----/)?.[1];
    if (header !== 'PUBLIC KEY' && header !== 'RSA PUBLIC KEY') {
        throw new Error('MYSQL_SERVER_PUBLIC_KEY_PATH must reference a public key, not a private key.');
    }
    let publicKey: KeyObject;
    try {
        publicKey = createPublicKey(key);
    } catch {
        throw new Error('MYSQL_SERVER_PUBLIC_KEY_PATH must reference a valid RSA public key.');
    }
    if (publicKey.asymmetricKeyType !== 'rsa') throw new Error('MYSQL_SERVER_PUBLIC_KEY_PATH must reference an RSA key.');
    return { serverPublicKey: publicKey };
}
