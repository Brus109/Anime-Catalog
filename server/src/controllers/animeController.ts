import { Request, Response } from 'express';
import { activeCatalogProvider } from '../providers/activeCatalogProvider';
import { CatalogProvider } from '../providers/catalogProvider';
import { createAnimeCatalogService } from '../services/animeCatalogService';

function sendAnimeError(res: Response, error: unknown, fallbackMessage: string) {
    if (error && typeof error === 'object' && 'statusCode' in error) {
        const statusCode = Number(error.statusCode);
        if (Number.isInteger(statusCode) && statusCode >= 400 && statusCode < 600) {
            const message = 'message' in error && typeof error.message === 'string'
                ? error.message
                : fallbackMessage;
            return res.status(statusCode).json({ error: message });
        }
    }

    return res.status(500).json({ error: fallbackMessage });
}

export function createAnimeController(provider: CatalogProvider = activeCatalogProvider) {
    const service = createAnimeCatalogService(provider);

    return {
        async getPopularAnime(_req: Request, res: Response) {
            try {
                return res.json(await service.fetchPopularAnime());
            } catch (error) {
                return sendAnimeError(res, error, 'Failed to fetch anime data');
            }
        },

        async getSeasonAnime(_req: Request, res: Response) {
            try {
                return res.json(await service.fetchSeasonAnime());
            } catch (error) {
                return sendAnimeError(res, error, 'Failed to fetch season anime data');
            }
        },

        async getUpcomingAnime(_req: Request, res: Response) {
            try {
                return res.json(await service.fetchUpcomingAnime());
            } catch (error) {
                return sendAnimeError(res, error, 'Failed to fetch upcoming anime data');
            }
        },

        async getAnimeById(req: Request, res: Response) {
            const { id } = req.params;
            if (!id) return res.status(400).json({ error: 'Anime ID is required' });

            try {
                return res.json(await service.fetchAnimeById(id));
            } catch (error) {
                return sendAnimeError(res, error, 'Failed to fetch anime by id');
            }
        },

        async getAnimeRecommendations(req: Request, res: Response) {
            const { id } = req.params;
            if (!id) return res.status(400).json({ error: 'Anime ID is required' });

            try {
                return res.json(await service.fetchAnimeRecommendations(id));
            } catch (error) {
                return sendAnimeError(res, error, 'Failed to fetch anime recommendations');
            }
        },

        async getAnimeRelations(req: Request, res: Response) {
            const { id } = req.params;
            if (!id) return res.status(400).json({ error: 'Anime ID is required' });

            try {
                return res.json(await service.fetchAnimeRelations(id));
            } catch (error) {
                return sendAnimeError(res, error, 'Failed to fetch anime relations');
            }
        },

        async searchAnimeTitles(req: Request, res: Response) {
            const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
            const genre = typeof req.query.genre === 'string' ? req.query.genre.trim() : '';
            const parsedPage = Number.parseInt(typeof req.query.page === 'string' ? req.query.page : '1', 10);
            const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

            if (!query && !genre) return res.json([]);

            try {
                return res.json(await service.searchAnime(query, genre, page));
            } catch (error) {
                return sendAnimeError(res, error, 'Failed to search anime');
            }
        }
    };
}

const defaultController = createAnimeController();
export const {
    getPopularAnime,
    getSeasonAnime,
    getUpcomingAnime,
    getAnimeById,
    getAnimeRecommendations,
    getAnimeRelations,
    searchAnimeTitles
} = defaultController;
