type CacheEntry<T> = {
    expiresAt: number;
    value: T;
};

const memoryCache = new Map<string, CacheEntry<unknown>>();
const STORAGE_PREFIX = "animerep.api.";

function readStorage<T>(key: string): CacheEntry<T> | null {
    try {
        const rawValue = sessionStorage.getItem(`${STORAGE_PREFIX}${key}`);

        if (!rawValue) {
            return null;
        }

        const entry = JSON.parse(rawValue) as CacheEntry<T>;

        if (entry.expiresAt < Date.now()) {
            sessionStorage.removeItem(`${STORAGE_PREFIX}${key}`);
            return null;
        }

        return entry;
    } catch {
        return null;
    }
}

function writeStorage<T>(key: string, entry: CacheEntry<T>) {
    try {
        sessionStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(entry));
    } catch {
        // Memory cache remains available when browser storage is disabled.
    }
}

export async function fetchJsonCached<T>(
    url: string,
    cacheKey: string,
    ttlMs: number,
    signal?: AbortSignal
): Promise<T> {
    const memoryEntry = memoryCache.get(cacheKey) as CacheEntry<T> | undefined;

    if (memoryEntry && memoryEntry.expiresAt >= Date.now()) {
        return memoryEntry.value;
    }

    const storedEntry = readStorage<T>(cacheKey);

    if (storedEntry) {
        memoryCache.set(cacheKey, storedEntry);
        return storedEntry.value;
    }

    const response = await fetch(url, { signal });
    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.error || "No pudimos cargar la informacion.");
    }

    const entry = { value: data as T, expiresAt: Date.now() + ttlMs };
    memoryCache.set(cacheKey, entry);
    writeStorage(cacheKey, entry);
    return data as T;
}
