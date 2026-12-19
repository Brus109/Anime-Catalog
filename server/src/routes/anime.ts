import express, { Router } from 'express';
import { createAnimeController } from '../controllers/animeController';
import { activeCatalogProvider } from '../providers/activeCatalogProvider';
import { CatalogProvider } from '../providers/catalogProvider';

export function createAnimeRouter(provider: CatalogProvider = activeCatalogProvider): Router {
    const router = express.Router();
    const controller = createAnimeController(provider);

    router.get('/popular', controller.getPopularAnime);
    router.get('/season', controller.getSeasonAnime);
    router.get('/upcoming', controller.getUpcomingAnime);
    router.get('/search', controller.searchAnimeTitles);
    router.get('/anime/:id/recommendations', controller.getAnimeRecommendations);
    router.get('/anime/:id/relations', controller.getAnimeRelations);
    router.get('/anime/:id', controller.getAnimeById);

    return router;
}

export default createAnimeRouter();
