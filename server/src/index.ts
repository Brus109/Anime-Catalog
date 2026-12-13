import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import animeRoutes from './routes/anime';
import authRoutes from './routes/auth';
import libraryRoutes from './routes/library';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const app = express();
const PORT = 5000;

app.use(cors());
app.use(express.json());

app.use('/api', animeRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/library', libraryRoutes);

app.listen(PORT, () => {
    console.log(`server running in port ${PORT}`);
});
