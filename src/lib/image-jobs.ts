export type ImageJobState = 'pending' | 'running' | 'succeeded' | 'failed';

export type ImageJob = {
    id: string;
    state: ImageJobState;
    createdAt: number;
    updatedAt: number;
    result?: unknown;
    error?: string;
};

type GlobalWithImageJobs = typeof globalThis & {
    imageGenerationJobs?: Map<string, ImageJob>;
};

const globalForJobs = globalThis as GlobalWithImageJobs;

export const imageGenerationJobs = globalForJobs.imageGenerationJobs ?? new Map<string, ImageJob>();
globalForJobs.imageGenerationJobs = imageGenerationJobs;

export function createImageJob() {
    const id = crypto.randomUUID();
    const now = Date.now();
    const job: ImageJob = {
        id,
        state: 'pending',
        createdAt: now,
        updatedAt: now
    };
    imageGenerationJobs.set(id, job);
    return job;
}

export function updateImageJob(id: string, patch: Partial<Omit<ImageJob, 'id' | 'createdAt'>>) {
    const current = imageGenerationJobs.get(id);
    if (!current) return null;

    const next: ImageJob = {
        ...current,
        ...patch,
        updatedAt: Date.now()
    };
    imageGenerationJobs.set(id, next);
    return next;
}

export function getImageJob(id: string) {
    return imageGenerationJobs.get(id) ?? null;
}

export function pruneImageJobs(maxAgeMs = 60 * 60 * 1000) {
    const cutoff = Date.now() - maxAgeMs;
    for (const [id, job] of imageGenerationJobs.entries()) {
        if (job.updatedAt < cutoff) {
            imageGenerationJobs.delete(id);
        }
    }
}
