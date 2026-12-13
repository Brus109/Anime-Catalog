import { Router } from "express";
import { requireAuth } from "../middleware/auth";
import { createLibraryEntry, deleteEntry, getLibrary, updateEntry } from "../controllers/libraryController";

const router = Router();

router.use(requireAuth);
router.get("/", getLibrary);
router.post("/", createLibraryEntry);
router.patch("/:animeId", updateEntry);
router.delete("/:animeId", deleteEntry);

export default router;
