import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import jwt from "jsonwebtoken";
import path from "path";
import { randomUUID } from "crypto";
import { createPool, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { getMysqlServerAuthOptions } from "../db/mysqlServerAuthOptions";
import { getIsolatedDevelopmentConfig } from "../db/isolatedDevelopmentConfig";

dotenv.config({ path: path.resolve(process.cwd(), ".env") });

const jwtSecret = process.env.JWT_SECRET;

if (process.env.ANIMEREP_ISOLATED_DEV === 'true') getIsolatedDevelopmentConfig(process.env);

if (!jwtSecret) {
    throw new Error("JWT_SECRET debe estar definido en el entorno.");
}

export const dbPool = createPool({
    host: process.env.MYSQL_HOST || "localhost",
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || "root",
    password: process.env.MYSQL_PASSWORD || "",
    database: process.env.MYSQL_DATABASE || "anime_catalog",
    ...getMysqlServerAuthOptions(process.env),
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

type UserRow = RowDataPacket & {
    id: string;
    email: string;
    password_hash: string;
};

function createSession(user: Pick<UserRow, "id" | "email">) {
    const accessToken = jwt.sign(
        { sub: user.id, email: user.email },
        jwtSecret as string,
        { expiresIn: "7d" }
    );

    return {
        access_token: accessToken,
        token_type: "Bearer",
        expires_in: 60 * 60 * 24 * 7
    };
}

export async function signup(email: string, password: string) {
    const normalizedEmail = email.toLowerCase();
    const passwordHash = await bcrypt.hash(password, 12);
    const userId = randomUUID();

    try {
        await dbPool.execute<ResultSetHeader>(
            "INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)",
            [userId, normalizedEmail, passwordHash]
        );

        const user = { id: userId, email: normalizedEmail };
        return {
            data: { user, session: createSession(user) },
            error: null
        };
    } catch (error: any) {
        if (error?.code === "ER_DUP_ENTRY") {
            return { data: null, error: new Error("Ya existe una cuenta con ese correo.") };
        }

        throw error;
    }
}

export async function login(email: string, password: string) {
    const [rows] = await dbPool.execute<UserRow[]>(
        "SELECT id, email, password_hash FROM users WHERE email = ? LIMIT 1",
        [email.toLowerCase()]
    );
    const user = rows[0];

    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
        return { data: null, error: new Error("Correo o password incorrectos.") };
    }

    return {
        data: {
            user: { id: user.id, email: user.email },
            session: createSession(user)
        },
        error: null
    };
}
