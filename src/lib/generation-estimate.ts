import type { GptImageModel } from '@/lib/cost-utils';

export type GenerationEstimateRecord = {
    durationMs?: number;
    mode?: 'generate' | 'edit';
    model?: GptImageModel;
    quality?: 'low' | 'medium' | 'high' | 'auto';
    outputSize?: string;
    n?: number;
};

export type GenerationEstimateInput = {
    history: GenerationEstimateRecord[];
    mode: 'generate' | 'edit';
    model: GptImageModel;
    quality: 'low' | 'medium' | 'high' | 'auto';
    outputSize: string;
    n: number;
};

export type GenerationProgressSnapshot = {
    elapsedMs: number;
    remainingMs: number;
    progressPercent: number;
};

export type GenerationProgressDisplay = GenerationProgressSnapshot & {
    startedAt: number;
    estimatedMs: number;
    stageText: string;
};

const DEFAULT_BASE_MS: Record<GenerationEstimateInput['mode'], Record<GenerationEstimateInput['quality'], number>> = {
    generate: {
        low: 25_000,
        medium: 40_000,
        high: 65_000,
        auto: 45_000
    },
    edit: {
        low: 35_000,
        medium: 55_000,
        high: 80_000,
        auto: 60_000
    }
};

const MIN_ESTIMATE_MS = 15_000;
const MAX_ESTIMATE_MS = 180_000;
const MAX_PROGRESS_BEFORE_DONE = 95;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const normalizeSize = (size: string | undefined) => (size || 'auto').trim().toLowerCase();

const median = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);

    if (sorted.length % 2 === 0) {
        return (sorted[middle - 1] + sorted[middle]) / 2;
    }

    return sorted[middle];
};

const estimateFromDefaults = ({ mode, quality, outputSize, n }: GenerationEstimateInput) => {
    const base = DEFAULT_BASE_MS[mode][quality] ?? DEFAULT_BASE_MS[mode].auto;
    const normalizedSize = normalizeSize(outputSize);
    const sizeMultiplier = normalizedSize === 'auto' ? 1 : normalizedSize.includes('1536') ? 1.25 : 1.1;
    const countMultiplier = 1 + Math.max(n - 1, 0) * 0.35;

    return clamp(Math.round(base * sizeMultiplier * countMultiplier), MIN_ESTIMATE_MS, MAX_ESTIMATE_MS);
};

export const estimateGenerationDurationMs = (input: GenerationEstimateInput) => {
    const samples = input.history
        .filter((item) => typeof item.durationMs === 'number' && item.durationMs > 0)
        .slice(0, 80);

    const matchingGroups = [
        (item: GenerationEstimateRecord) =>
            item.mode === input.mode &&
            item.model === input.model &&
            item.quality === input.quality &&
            normalizeSize(item.outputSize) === normalizeSize(input.outputSize) &&
            item.n === input.n,
        (item: GenerationEstimateRecord) =>
            item.mode === input.mode &&
            item.model === input.model &&
            item.quality === input.quality &&
            normalizeSize(item.outputSize) === normalizeSize(input.outputSize),
        (item: GenerationEstimateRecord) =>
            item.mode === input.mode && item.model === input.model && item.quality === input.quality,
        (item: GenerationEstimateRecord) => item.mode === input.mode && item.model === input.model,
        (item: GenerationEstimateRecord) => item.mode === input.mode,
        () => true
    ];

    for (const matches of matchingGroups) {
        const durations = samples
            .filter(matches)
            .map((item) => item.durationMs!)
            .slice(0, 20);

        if (durations.length >= 2) {
            return clamp(Math.round(median(durations)), MIN_ESTIMATE_MS, MAX_ESTIMATE_MS);
        }
    }

    return estimateFromDefaults(input);
};

export const getGenerationProgressSnapshot = (startedAt: number, estimatedMs: number): GenerationProgressSnapshot => {
    const elapsedMs = Math.max(Date.now() - startedAt, 0);
    const remainingMs = Math.max(estimatedMs - elapsedMs, 0);
    const rawPercent = estimatedMs > 0 ? (elapsedMs / estimatedMs) * 100 : 0;

    return {
        elapsedMs,
        remainingMs,
        progressPercent: Math.round(clamp(rawPercent, 3, MAX_PROGRESS_BEFORE_DONE))
    };
};
