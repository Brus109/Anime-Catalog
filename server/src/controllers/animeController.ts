import {Request, Response } from 'express';
import { fetchPopularAnime, fetchSeasonAnime, fetchUpcomingAnime, fetchAnimeById, fetchAnimeRecommendations, fetchAnimeRelations, searchAnime, UpstreamApiError } from '../services/animeService';

function sendAnimeError(res: Response, error: unknown, fallbackMessage: string) {
    if (error instanceof UpstreamApiError) {
        return res.status(error.statusCode).json({ error: error.message });
    }

    return res.status(500).json({ error: fallbackMessage });
}

export async function getPopularAnime(req: Request, res:Response){
    try{
        const animeList = await fetchPopularAnime();
        res.json(animeList);
    }catch(error){
        sendAnimeError(res, error, 'Failed to fetch anime data');
    }
}

export async function getSeasonAnime(req: Request, res:Response){
    try{
        const animeSeasonList = await fetchSeasonAnime();
        res.json(animeSeasonList);
    }catch(error){
        sendAnimeError(res, error, 'Failed to fetch season anime data');
    }
}

export async function getUpcomingAnime(req: Request, res: Response){
    try{
        const upcominAnime = await fetchUpcomingAnime();
        res.json(upcominAnime);
    }catch(error){
        sendAnimeError(res, error, 'Failed to fetch upcoming anime data');
    }
}

export async function getAnimeById(req: Request, res: Response){
    const { id } = req.params; 
    if (!id) {
        return res.status(400).json({ error: 'Anime ID is required' });
    }
    
    try{
        const anime = await fetchAnimeById(id);
        res.json(anime);
    }catch(err){
        sendAnimeError(res, err, 'Failed to fetch anime by id');
    }
}

export async function getAnimeRecommendations(req: Request, res: Response) {
    const { id } = req.params;

    if (!id) {
        return res.status(400).json({ error: 'Anime ID is required' });
    }

    try {
        const recommendations = await fetchAnimeRecommendations(id);
        return res.json(recommendations);
    } catch (error) {
        return sendAnimeError(res, error, 'Failed to fetch anime recommendations');
    }
}

export async function getAnimeRelations(req: Request, res: Response) {
    const { id } = req.params;

    if (!id) {
        return res.status(400).json({ error: 'Anime ID is required' });
    }

    try {
        const relations = await fetchAnimeRelations(id);
        return res.json(relations);
    } catch (error) {
        return sendAnimeError(res, error, 'Failed to fetch anime relations');
    }
}

export async function searchAnimeTitles(req: Request, res: Response) {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const genre = typeof req.query.genre === 'string' ? req.query.genre.trim() : '';
    const parsedPage = Number.parseInt(typeof req.query.page === 'string' ? req.query.page : '1', 10);
    const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

    if (!query && !genre) {
        return res.json([]);
    }

    try {
        const results = await searchAnime(query, genre, page);
        return res.json(results);
    } catch (error) {
        return sendAnimeError(res, error, 'Failed to search anime');
    }
}
