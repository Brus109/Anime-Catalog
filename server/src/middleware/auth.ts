import { NextFunction, Request, Response } from "express";
import dotenv from "dotenv";
import jwt, { JwtPayload } from "jsonwebtoken";
import path from "path";

dotenv.config({ path: path.resolve(process.cwd(), ".env") });

export type AuthenticatedRequest = Request & {
    userId?: string;
};

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    const header = req.header("authorization");
    const token = header?.startsWith("Bearer ") ? header.slice(7) : "";
    const secret = process.env.JWT_SECRET;

    if (!token || !secret) {
        return res.status(401).json({ error: "Necesitas iniciar sesion." });
    }

    try {
        const payload = jwt.verify(token, secret) as JwtPayload;

        if (typeof payload.sub !== "string") {
            return res.status(401).json({ error: "Sesion no valida." });
        }

        req.userId = payload.sub;
        return next();
    } catch {
        return res.status(401).json({ error: "Sesion no valida o expirada." });
    }
}
