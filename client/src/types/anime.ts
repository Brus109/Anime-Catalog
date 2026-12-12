export type Anime = {
  id: number;
  title: string;
  titleEnglish?: string | null;
  image: string;
  synopsis?: string;
  episodes?: number;
  score?: number;
  genres?: string[];
  status?: string | null;
  rating?: string | null;
  season?: string | null;
  year?: number | null;
  studios?: string[];
  votes?: number | null;
};

export type AnimeRecommendation = Pick<Anime, "id" | "title" | "image" | "votes"> & {
  fallback?: boolean;
};
