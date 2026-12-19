import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import animeRoutes from './routes/anime';
import authRoutes from './routes/auth';
import libraryRoutes from './routes/library';
import worksRoutes from './routes/works';
import { createLibraryWorksRouter } from './routes/libraryWorks';
import { createReviewsRouter } from './routes/reviews';
import { activeCatalogProvider, isUnifiedLibraryEnabled } from './providers/activeCatalogProvider';

const app = express();
const isolatedDevelopment = process.env.ANIMEREP_ISOLATED_DEV === 'true';
const PORT = Number(process.env.PORT || 5000);

app.use(isolatedDevelopment
    ? cors({ origin: ['http://localhost:3001', 'http://127.0.0.1:3001'] })
    : cors());
app.use(express.json());

app.use('/api', animeRoutes);
app.use('/api/works', worksRoutes);
app.use('/api/reviews', createReviewsRouter());
app.use('/api/auth', authRoutes);
app.use('/api/library/works', createLibraryWorksRouter({
    enabled: isUnifiedLibraryEnabled(process.env, activeCatalogProvider)
}));
app.use('/api/library', libraryRoutes);

const onListen = () => {
    console.log(`server running in port ${PORT}`);
};
app.listen(PORT, onListen);
