import axios, { AxiosRequestConfig, AxiosResponse } from 'axios';

const DEFAULT_BASE_URL = 'https://api.myanimelist.net/v2';
const DEFAULT_TIMEOUT_MS = 8000;

export interface MyAnimeListClientOptions {
    clientId?: string;
    baseUrl?: string;
    timeoutMs?: number;
    transport?: (url: string, config: AxiosRequestConfig) => Promise<AxiosResponse<unknown>>;
}

export interface MyAnimeListApiClient {
    get(path: string, params?: Record<string, string | number>, signal?: AbortSignal): Promise<unknown>;
}

export class MyAnimeListApiError extends Error {
    readonly statusCode: number;
    readonly retryAfter: string | undefined;

    constructor(message: string, statusCode: number, retryAfter?: string) {
        super(message);
        this.name = 'MyAnimeListApiError';
        this.statusCode = statusCode;
        this.retryAfter = retryAfter;
    }
}

export function createMyAnimeListClient(options: MyAnimeListClientOptions = {}): MyAnimeListApiClient {
    const configuredClientId = options.clientId;
    const transport = options.transport ?? ((url, config) => axios.get(url, config));

    return {
        async get(path, params = {}, signal) {
            const clientId = configuredClientId ?? process.env.MAL_CLIENT_ID;
            if (!clientId?.trim()) {
                throw new MyAnimeListApiError('MAL_CLIENT_ID is not configured.', 503);
            }

            const baseUrl = (options.baseUrl ?? process.env.MAL_API_BASE_URL ?? DEFAULT_BASE_URL).replace(/\/$/, '');
            const configuredTimeout = Number(process.env.MAL_API_TIMEOUT_MS);
            const timeoutMs = options.timeoutMs ?? (configuredTimeout > 0 ? configuredTimeout : DEFAULT_TIMEOUT_MS);

            try {
                const response = await transport(`${baseUrl}/${path.replace(/^\//, '')}`, {
                    params,
                    timeout: timeoutMs,
                    ...(signal ? { signal } : {}),
                    headers: {
                        Accept: 'application/json',
                        'X-MAL-CLIENT-ID': clientId.trim()
                    }
                });
                return response.data;
            } catch (error) {
                if (axios.isAxiosError(error)) {
                    const statusCode = error.response?.status
                        ?? (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT' ? 504 : 502);
                    const retryAfterValue = error.response?.headers?.['retry-after'];
                    const retryAfter = typeof retryAfterValue === 'string' ? retryAfterValue : undefined;
                    const message = statusCode === 429
                        ? 'MyAnimeList rate limit reached.'
                        : statusCode === 504
                            ? 'MyAnimeList request timed out.'
                            : 'MyAnimeList request failed.';
                    throw new MyAnimeListApiError(message, statusCode, retryAfter);
                }

                if (error instanceof MyAnimeListApiError) throw error;
                throw new MyAnimeListApiError('Unexpected MyAnimeList API error.', 502);
            }
        }
    };
}
