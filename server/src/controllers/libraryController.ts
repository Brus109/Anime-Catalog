import { Response } from "express";
import { AuthenticatedRequest } from "../middleware/auth";
import { LIBRARY_STATUSES, LibraryStatus, LegacyLibraryTypeConflictError, addToLibrary, listLibrary, removeFromLibrary, updateLibraryStatus } from "../services/libraryService";
import { LibraryWorkError } from "../services/libraryWorkService";

function isLibraryStatus(value: unknown): value is LibraryStatus {
    return typeof value === "string" && LIBRARY_STATUSES.includes(value as LibraryStatus);
}

function getAnimeId(value: unknown) {
    const animeId = Number(value);
    return Number.isInteger(animeId) && animeId > 0 && animeId <= 4294967295 ? animeId : null;
}

export async function getLibrary(req: AuthenticatedRequest, res: Response) {
    try {
        return res.json(await listLibrary(req.userId as string));
    } catch (error) {
        console.error("Library list error:", error);
        return res.status(500).json({ error: "No pudimos cargar tu biblioteca." });
    }
}

export async function createLibraryEntry(req: AuthenticatedRequest, res: Response) {
    const animeId = getAnimeId(req.body?.animeId);
    const { title, image, status } = req.body ?? {};

    if (!animeId || typeof title !== "string" || !title.trim() || typeof image !== "string" || !image.trim() || !isLibraryStatus(status)) {
        return res.status(400).json({ error: "Los datos del anime o su seccion no son validos." });
    }

    try {
        const entry = await addToLibrary(req.userId as string, {
            animeId,
            title: title.trim(),
            image: image.trim(),
            status
        });
        return res.status(201).json(entry);
    } catch (error) {
        if (error instanceof LegacyLibraryTypeConflictError) {
            return res.status(409).json({ error: error.message, code: error.code });
        }
        if (error instanceof LibraryWorkError) {
            return res.status(error.statusCode).json({ error: error.message, code: error.code });
        }
        console.error("Library create error:", error);
        return res.status(500).json({ error: "No pudimos agregar el anime a tu biblioteca." });
    }
}

export async function updateEntry(req: AuthenticatedRequest, res: Response) {
    const animeId = getAnimeId(req.params.animeId);
    const { status } = req.body ?? {};

    if (!animeId || !isLibraryStatus(status)) {
        return res.status(400).json({ error: "La seccion seleccionada no es valida." });
    }

    try {
        const entry = await updateLibraryStatus(req.userId as string, animeId, status);
        return entry ? res.json(entry) : res.status(404).json({ error: "Ese anime no esta en tu biblioteca." });
    } catch (error) {
        console.error("Library update error:", error);
        return res.status(500).json({ error: "No pudimos actualizar tu biblioteca." });
    }
}

export async function deleteEntry(req: AuthenticatedRequest, res: Response) {
    const animeId = getAnimeId(req.params.animeId);

    if (!animeId) {
        return res.status(400).json({ error: "El anime solicitado no es valido." });
    }

    try {
        const removed = await removeFromLibrary(req.userId as string, animeId);
        return removed ? res.status(204).send() : res.status(404).json({ error: "Ese anime no esta en tu biblioteca." });
    } catch (error) {
        console.error("Library delete error:", error);
        return res.status(500).json({ error: "No pudimos quitar el anime de tu biblioteca." });
    }
}
