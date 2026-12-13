import { Request, Response } from "express";
import * as authService from "../services/authService";

function getCredentials(req: Request) {
    const { email, password } = req.body ?? {};
    return {
        email: typeof email === "string" ? email.trim() : "",
        password: typeof password === "string" ? password : "",
    };
}

export async function signup(req: Request, res: Response) {
    const { email, password } = getCredentials(req);

    if (!email || !password) {
        return res.status(400).json({ error: "Email y password son obligatorios." });
    }

    try {
        const { data, error } = await authService.signup(email, password);

        if (error) {
            return res.status(400).json({ error: error.message });
        }

        return res.status(201).json(data);
    } catch (error) {
        console.error("Signup database error:", error);
        return res.status(500).json({ error: "No pudimos crear la cuenta." });
    }
}

export async function login(req: Request, res: Response) {
    const { email, password } = getCredentials(req);

    if (!email || !password) {
        return res.status(400).json({ error: "Email y password son obligatorios." });
    }

    try {
        const { data, error } = await authService.login(email, password);

        if (error) {
            return res.status(401).json({ error: error.message });
        }

        return res.json(data);
    } catch (error) {
        console.error("Login database error:", error);
        return res.status(500).json({ error: "No pudimos iniciar sesion." });
    }
}
