import  express  from "express";
import { getPopularAnime, getSeasonAnime, getUpcomingAnime, getAnimeById, getAnimeRecommendations, getAnimeRelations, searchAnimeTitles } from '../controllers/animeController';

const router = express.Router();
router.get('/popular', getPopularAnime);
router.get('/season', getSeasonAnime);
router.get('/upcoming', getUpcomingAnime);
router.get('/search', searchAnimeTitles);
router.get('/anime/:id/recommendations', getAnimeRecommendations);
router.get('/anime/:id/relations', getAnimeRelations);
router.get('/anime/:id', getAnimeById);

export default router;
