import express, { Router } from 'express';
import { activeCatalogProvider } from '../providers/activeCatalogProvider';
import { CatalogProvider } from '../providers/catalogProvider';
import { createWorksController } from '../controllers/worksController';

export function createWorksRouter(provider: CatalogProvider = activeCatalogProvider): Router {
    const router = express.Router();
    const controller = createWorksController(provider);

    router.get('/capabilities', controller.capabilities);
    router.get('/search', controller.search);
    router.get('/popular', controller.popular);
    router.get('/trending', controller.trending);
    router.get('/:provider/:type/:id/relations', controller.relations);
    router.get('/:provider/:type/:id/recommendations', controller.recommendations);
    router.get('/:provider/:type/:id', controller.details);

    return router;
}

export default createWorksRouter();
