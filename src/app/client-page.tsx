'use client';

import { EditingForm, type EditingFormData } from '@/components/editing-form';
import { GenerationForm, type GenerationFormData } from '@/components/generation-form';
import { HistoryPanel } from '@/components/history-panel';
import { ImageOutput } from '@/components/image-output';
import { PasswordDialog } from '@/components/password-dialog';
import { ThemeToggle } from '@/components/theme-toggle';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { calculateApiCost, type CostDetails, type GptImageModel } from '@/lib/cost-utils';
import { db, type ImageRecord } from '@/lib/db';
import {
    estimateGenerationDurationMs,
    getGenerationProgressSnapshot,
    type GenerationProgressDisplay
} from '@/lib/generation-estimate';
import { getPresetDimensions } from '@/lib/size-utils';
import { useLiveQuery } from 'dexie-react-hooks';
import { ExternalLink } from 'lucide-react';
import * as React from 'react';

type HistoryImage = {
    filename: string;
};

export type HistoryMetadata = {
    timestamp: number;
    images: HistoryImage[];
    storageModeUsed?: 'fs' | 'indexeddb';
    durationMs: number;
    quality: GenerationFormData['quality'];
    background: GenerationFormData['background'];
    moderation: GenerationFormData['moderation'];
    prompt: string;
    mode: 'generate' | 'edit';
    costDetails: CostDetails | null;
    output_format?: GenerationFormData['output_format'];
    model?: GptImageModel;
    outputSize?: string;
    n?: number;
};

type DrawnPoint = {
    x: number;
    y: number;
    size: number;
};

const MAX_EDIT_IMAGES = 10;
const TOKEN_CONSOLE_URL = 'https://9527code.com/console/token';

const explicitModeClient = process.env.NEXT_PUBLIC_IMAGE_STORAGE_MODE;

const vercelEnvClient = process.env.NEXT_PUBLIC_VERCEL_ENV;
const isOnVercelClient = vercelEnvClient === 'production' || vercelEnvClient === 'preview';

let effectiveStorageModeClient: 'fs' | 'indexeddb';

if (explicitModeClient === 'fs') {
    effectiveStorageModeClient = 'fs';
} else if (explicitModeClient === 'indexeddb') {
    effectiveStorageModeClient = 'indexeddb';
} else if (isOnVercelClient) {
    effectiveStorageModeClient = 'indexeddb';
} else {
    effectiveStorageModeClient = 'fs';
}
console.log(
    `Client Effective Storage Mode: ${effectiveStorageModeClient} (Explicit: ${explicitModeClient || 'unset'}, Vercel Env: ${vercelEnvClient || 'N/A'})`
);

type ApiImageResponseItem = {
    filename: string;
    b64_json?: string;
    downloadUrl?: string;
    output_format: string;
    path?: string;
};

export default function HomePage() {
    const [mode, setMode] = React.useState<'generate' | 'edit'>('generate');
    const [isPasswordRequiredByBackend, setIsPasswordRequiredByBackend] = React.useState<boolean | null>(null);
    const [clientPasswordHash, setClientPasswordHash] = React.useState<string | null>(null);
    const [isLoading, setIsLoading] = React.useState(false);
    const [isSendingToEdit, setIsSendingToEdit] = React.useState(false);
    const [error, setError] = React.useState<string | null>(null);
    const [notice, setNotice] = React.useState<string | null>(null);
    const [latestImageBatch, setLatestImageBatch] = React.useState<{ path: string; filename: string }[] | null>(null);
    const [imageOutputView, setImageOutputView] = React.useState<'grid' | number>('grid');
    const [history, setHistory] = React.useState<HistoryMetadata[]>([]);
    const [isInitialLoad, setIsInitialLoad] = React.useState(true);
    const blobUrlCacheRef = React.useRef<Map<string, string>>(new Map());
    const [isPasswordDialogOpen, setIsPasswordDialogOpen] = React.useState(false);
    const [passwordDialogContext, setPasswordDialogContext] = React.useState<'initial' | 'retry'>('initial');
    const [lastApiCallArgs, setLastApiCallArgs] = React.useState<[GenerationFormData | EditingFormData] | null>(null);
    const [apiKey, setApiKey] = React.useState<string | null>(null);
    const [apiKeyDraft, setApiKeyDraft] = React.useState('');
    const [isApiKeyDialogOpen, setIsApiKeyDialogOpen] = React.useState(false);
    const [pendingApiCallArgs, setPendingApiCallArgs] = React.useState<[GenerationFormData | EditingFormData] | null>(
        null
    );
    const [skipDeleteConfirmation, setSkipDeleteConfirmation] = React.useState<boolean>(false);
    const [itemToDeleteConfirm, setItemToDeleteConfirm] = React.useState<HistoryMetadata | null>(null);
    const [dialogCheckboxStateSkipConfirm, setDialogCheckboxStateSkipConfirm] = React.useState<boolean>(false);
    const [generationProgress, setGenerationProgress] = React.useState<GenerationProgressDisplay | null>(null);

    const allDbImages = useLiveQuery<ImageRecord[] | undefined>(() => db.images.toArray(), []);

    const [editImageFiles, setEditImageFiles] = React.useState<File[]>([]);
    const [editSourceImagePreviewUrls, setEditSourceImagePreviewUrls] = React.useState<string[]>([]);
    const [editPrompt, setEditPrompt] = React.useState('');
    const [editN, setEditN] = React.useState([1]);
    const [editSize, setEditSize] = React.useState<EditingFormData['size']>('auto');
    const [editCustomWidth, setEditCustomWidth] = React.useState<number>(1024);
    const [editCustomHeight, setEditCustomHeight] = React.useState<number>(1024);
    const [editQuality, setEditQuality] = React.useState<EditingFormData['quality']>('auto');
    const [editBrushSize, setEditBrushSize] = React.useState([20]);
    const [editShowMaskEditor, setEditShowMaskEditor] = React.useState(false);
    const [editGeneratedMaskFile, setEditGeneratedMaskFile] = React.useState<File | null>(null);
    const [editIsMaskSaved, setEditIsMaskSaved] = React.useState(false);
    const [editOriginalImageSize, setEditOriginalImageSize] = React.useState<{ width: number; height: number } | null>(
        null
    );
    const [editDrawnPoints, setEditDrawnPoints] = React.useState<DrawnPoint[]>([]);
    const [editMaskPreviewUrl, setEditMaskPreviewUrl] = React.useState<string | null>(null);

    const [genModel, setGenModel] = React.useState<GenerationFormData['model']>('gpt-image-2');
    const [genPrompt, setGenPrompt] = React.useState('');
    const [genN, setGenN] = React.useState([1]);
    const [genSize, setGenSize] = React.useState<GenerationFormData['size']>('auto');
    const [genCustomWidth, setGenCustomWidth] = React.useState<number>(1024);
    const [genCustomHeight, setGenCustomHeight] = React.useState<number>(1024);
    const [genQuality, setGenQuality] = React.useState<GenerationFormData['quality']>('auto');
    const [genOutputFormat, setGenOutputFormat] = React.useState<GenerationFormData['output_format']>('png');
    const [genCompression, setGenCompression] = React.useState([100]);
    const [genBackground, setGenBackground] = React.useState<GenerationFormData['background']>('auto');
    const [genModeration, setGenModeration] = React.useState<GenerationFormData['moderation']>('auto');
    const [genReferenceImageFiles, setGenReferenceImageFiles] = React.useState<File[]>([]);
    const [genReferenceImagePreviewUrls, setGenReferenceImagePreviewUrls] = React.useState<string[]>([]);

    const [editModel, setEditModel] = React.useState<EditingFormData['model']>('gpt-image-2');

    const partialImages = 2;
    // Streaming preview images (base64 data URLs for partial images during streaming)
    const [streamingPreviewImages, setStreamingPreviewImages] = React.useState<Map<number, string>>(new Map());

    const getImageSrc = React.useCallback(
        (filename: string): string | undefined => {
            const cached = blobUrlCacheRef.current.get(filename);
            if (cached) return cached;

            const record = allDbImages?.find((img) => img.filename === filename);
            if (record?.blob) {
                const url = URL.createObjectURL(record.blob);
                blobUrlCacheRef.current.set(filename, url);
                return url;
            }

            return undefined;
        },
        [allDbImages]
    );

    React.useEffect(() => {
        const cache = blobUrlCacheRef.current;
        return () => {
            cache.forEach((url) => URL.revokeObjectURL(url));
            cache.clear();
        };
    }, []);

    React.useEffect(() => {
        return () => {
            editSourceImagePreviewUrls.forEach((url) => URL.revokeObjectURL(url));
        };
    }, [editSourceImagePreviewUrls]);

    React.useEffect(() => {
        try {
            const storedHistory = localStorage.getItem('openaiImageHistory');
            if (storedHistory) {
                const parsedHistory: HistoryMetadata[] = JSON.parse(storedHistory);
                if (Array.isArray(parsedHistory)) {
                    setHistory(parsedHistory);
                } else {
                    console.warn('本地历史记录数据无效。');
                    localStorage.removeItem('openaiImageHistory');
                }
            }
        } catch (e) {
            console.error('读取或解析本地历史记录失败：', e);
            localStorage.removeItem('openaiImageHistory');
        }
        setIsInitialLoad(false);
    }, []);

    React.useEffect(() => {
        const fetchAuthStatus = async () => {
            try {
                const response = await fetch('/api/auth-status');
                if (!response.ok) {
                    throw new Error('获取鉴权状态失败');
                }
                const data = await response.json();
                setIsPasswordRequiredByBackend(data.passwordRequired);
            } catch (error) {
                console.error('获取鉴权状态失败：', error);
                setIsPasswordRequiredByBackend(false);
            }
        };

        fetchAuthStatus();
        const storedHash = localStorage.getItem('clientPasswordHash');
        if (storedHash) {
            setClientPasswordHash(storedHash);
        }

        const storedApiKey = localStorage.getItem('openaiApiKey');
        if (storedApiKey) {
            setApiKey(storedApiKey);
            setApiKeyDraft(storedApiKey);
        } else {
            setIsApiKeyDialogOpen(true);
        }
    }, []);

    React.useEffect(() => {
        if (!isInitialLoad) {
            try {
                localStorage.setItem('openaiImageHistory', JSON.stringify(history));
            } catch (e) {
                console.error('保存历史记录到本地失败：', e);
            }
        }
    }, [history, isInitialLoad]);

    React.useEffect(() => {
        return () => {
            editSourceImagePreviewUrls.forEach((url) => URL.revokeObjectURL(url));
        };
    }, [editSourceImagePreviewUrls]);

    React.useEffect(() => {
        const storedPref = localStorage.getItem('imageGenSkipDeleteConfirm');
        if (storedPref === 'true') {
            setSkipDeleteConfirmation(true);
        } else if (storedPref === 'false') {
            setSkipDeleteConfirmation(false);
        }
    }, []);

    React.useEffect(() => {
        localStorage.setItem('imageGenSkipDeleteConfirm', String(skipDeleteConfirmation));
    }, [skipDeleteConfirmation]);

    React.useEffect(() => {
        if (!isLoading) {
            return;
        }

        const intervalId = window.setInterval(() => {
            setGenerationProgress((current) => {
                if (!current) return current;

                return {
                    ...current,
                    ...getGenerationProgressSnapshot(current.startedAt, current.estimatedMs)
                };
            });
        }, 1000);

        return () => window.clearInterval(intervalId);
    }, [isLoading]);

    React.useEffect(() => {
        const handlePaste = (event: ClipboardEvent) => {
            if (mode !== 'edit' || !event.clipboardData) {
                return;
            }

            if (editImageFiles.length >= MAX_EDIT_IMAGES) {
                alert(`无法粘贴：最多只能添加 ${MAX_EDIT_IMAGES} 张图片。`);
                return;
            }

            const items = event.clipboardData.items;
            for (let i = 0; i < items.length; i++) {
                if (items[i].type.indexOf('image') !== -1) {
                    const file = items[i].getAsFile();
                    if (file) {
                        event.preventDefault();

                        const previewUrl = URL.createObjectURL(file);

                        setEditImageFiles((prevFiles) => [...prevFiles, file]);
                        setEditSourceImagePreviewUrls((prevUrls) => [...prevUrls, previewUrl]);

                        break;
                    }
                }
            }
        };

        window.addEventListener('paste', handlePaste);

        return () => {
            window.removeEventListener('paste', handlePaste);
        };
    }, [mode, editImageFiles.length]);

    async function sha256Client(text: string): Promise<string> {
        const encoder = new TextEncoder();
        const data = encoder.encode(text);
        const hashBuffer = await crypto.subtle.digest('SHA-256', data);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        const hashHex = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
        return hashHex;
    }

    const handleSavePassword = async (password: string) => {
        if (!password.trim()) {
            setError('密码不能为空。');
            return;
        }
        try {
            const hash = await sha256Client(password);
            localStorage.setItem('clientPasswordHash', hash);
            setClientPasswordHash(hash);
            setError(null);
            setIsPasswordDialogOpen(false);
            if (passwordDialogContext === 'retry' && lastApiCallArgs) {
                await handleApiCall(...lastApiCallArgs);
            }
        } catch (e) {
            console.error('密码哈希计算失败：', e);
            setError('保存密码失败：哈希计算出错。');
        }
    };

    const handleOpenPasswordDialog = () => {
        setPasswordDialogContext('initial');
        setIsPasswordDialogOpen(true);
    };

    const handleSaveApiKey = async () => {
        const trimmedApiKey = apiKeyDraft.trim();
        if (!trimmedApiKey) {
            setError('请先填写 API Key。');
            return;
        }

        localStorage.setItem('openaiApiKey', trimmedApiKey);
        setApiKey(trimmedApiKey);
        setIsApiKeyDialogOpen(false);
        setError(null);
        setNotice(null);

        if (pendingApiCallArgs) {
            const retryArgs = pendingApiCallArgs;
            setPendingApiCallArgs(null);
            await handleApiCall(retryArgs[0], trimmedApiKey);
        }
    };

    const getMimeTypeFromFormat = (format: string): string => {
        if (format === 'jpeg') return 'image/jpeg';
        if (format === 'webp') return 'image/webp';

        return 'image/png';
    };

    const blobFromApiImage = async (img: ApiImageResponseItem): Promise<Blob | null> => {
        if (img.b64_json) {
            const byteCharacters = atob(img.b64_json);
            const byteNumbers = new Array(byteCharacters.length);
            for (let i = 0; i < byteCharacters.length; i++) {
                byteNumbers[i] = byteCharacters.charCodeAt(i);
            }
            const byteArray = new Uint8Array(byteNumbers);
            return new Blob([byteArray], { type: getMimeTypeFromFormat(img.output_format) });
        }

        if (img.downloadUrl) {
            const response = await fetch(img.downloadUrl, { cache: 'no-store' });
            if (!response.ok) {
                throw new Error(`下载图片 ${img.filename} 失败，状态码：${response.status}`);
            }
            return response.blob();
        }

        return null;
    };

    const parseApiJsonResponse = async (response: Response) => {
        const text = await response.text();

        try {
            return text ? JSON.parse(text) : {};
        } catch {
            if (response.status === 504) {
                throw new Error('生成请求超过网关等待时间。请稍后重试，或绕过带 60 秒限制的 CDN/反向代理。');
            }

            throw new Error(`服务返回了非 JSON 内容，状态码：${response.status}`);
        }
    };

    const waitForImageJob = async (jobId: string, startedAt: number, estimatedMs: number) => {
        const timeoutMs = 20 * 60 * 1000;

        while (Date.now() - startedAt < timeoutMs) {
            await new Promise((resolve) => window.setTimeout(resolve, 2500));

            const response = await fetch(`/api/images/jobs?id=${encodeURIComponent(jobId)}`, {
                cache: 'no-store'
            });
            const job = await parseApiJsonResponse(response);

            if (!response.ok) {
                throw new Error(job.error || `查询生成任务失败，状态码：${response.status}`);
            }

            setGenerationProgress((current) =>
                current
                    ? {
                          ...current,
                          stageText:
                              job.state === 'running'
                                  ? '生成任务处理中，请保持页面打开...'
                                  : '生成任务排队中，请稍候...',
                          ...getGenerationProgressSnapshot(startedAt, estimatedMs)
                      }
                    : current
            );

            if (job.state === 'succeeded') {
                return job.result;
            }

            if (job.state === 'failed') {
                throw new Error(job.error || '生成任务失败。');
            }
        }

        throw new Error('生成任务超过 20 分钟仍未完成，请稍后重试。');
    };

    const resolveOutputSize = (
        size: GenerationFormData['size'],
        model: GptImageModel,
        customWidth: number,
        customHeight: number
    ) => (size === 'custom' ? `${customWidth}x${customHeight}` : (getPresetDimensions(size, model) ?? size));

    const handleApiCall = async (formData: GenerationFormData | EditingFormData, apiKeyOverride?: string) => {
        const startTime = Date.now();
        let durationMs = 0;
        const currentApiKey = (apiKeyOverride || apiKey)?.trim();
        const submittedPrompt = formData.prompt;
        const referenceImageFiles =
            mode === 'generate' ? ((formData as GenerationFormData).referenceImageFiles ?? []) : [];
        const hasReferenceImages = referenceImageFiles.length > 0;
        const apiRequestMode = hasReferenceImages ? 'edit' : mode;

        if (!currentApiKey) {
            setError('请先填写 API Key，然后再发起生成请求。');
            setPendingApiCallArgs([formData]);
            setIsApiKeyDialogOpen(true);
            return;
        }

        setIsLoading(true);
        setError(null);
        setNotice(null);
        setLatestImageBatch(null);
        setImageOutputView('grid');
        setStreamingPreviewImages(new Map());

        const requestMode = mode;
        const requestModel = requestMode === 'generate' ? genModel : editModel;
        const requestQuality = requestMode === 'generate' ? genQuality : editQuality;
        const requestN = requestMode === 'generate' ? genN[0] : editN[0];
        const requestOutputSize =
            requestMode === 'generate'
                ? resolveOutputSize(genSize, genModel, genCustomWidth, genCustomHeight)
                : resolveOutputSize(editSize, editModel, editCustomWidth, editCustomHeight);
        const estimatedMs = estimateGenerationDurationMs({
            history,
            mode: hasReferenceImages ? 'edit' : requestMode,
            model: requestModel,
            quality: requestQuality,
            outputSize: requestOutputSize,
            n: requestN
        });

        setGenerationProgress({
            startedAt: startTime,
            estimatedMs,
            stageText: hasReferenceImages
                ? '正在提交参考图生成任务...'
                : requestMode === 'edit'
                  ? '正在提交编辑任务...'
                  : '正在提交生成任务...',
            ...getGenerationProgressSnapshot(startTime, estimatedMs)
        });

        const apiFormData = new FormData();
        apiFormData.append('apiKey', currentApiKey);
        if (isPasswordRequiredByBackend && clientPasswordHash) {
            apiFormData.append('passwordHash', clientPasswordHash);
        } else if (isPasswordRequiredByBackend && !clientPasswordHash) {
            setError('服务端要求访问密码，请点击锁图标配置密码。');
            setPasswordDialogContext('initial');
            setIsPasswordDialogOpen(true);
            setIsLoading(false);
            setGenerationProgress(null);
            return;
        }
        apiFormData.append('mode', apiRequestMode);
        apiFormData.append('async', 'true');

        // Use background jobs so the browser does not keep a long HTTP/2 POST open during image generation.

        if (requestMode === 'generate') {
            const genData = formData as GenerationFormData;
            apiFormData.append('model', genModel);
            apiFormData.append('prompt', submittedPrompt);
            apiFormData.append('n', genN[0].toString());
            const genSizeToSend = resolveOutputSize(genSize, genModel, genCustomWidth, genCustomHeight);
            apiFormData.append('size', genSizeToSend);
            apiFormData.append('quality', genQuality);
            apiFormData.append('output_format', genOutputFormat);
            if (
                (genOutputFormat === 'jpeg' || genOutputFormat === 'webp') &&
                genData.output_compression !== undefined
            ) {
                apiFormData.append('output_compression', genData.output_compression.toString());
            }
            apiFormData.append('background', genBackground);
            apiFormData.append('moderation', genModeration);
            referenceImageFiles.forEach((file, index) => {
                apiFormData.append(`image_${index}`, file, file.name);
            });
        } else {
            apiFormData.append('model', editModel);
            apiFormData.append('prompt', submittedPrompt);
            apiFormData.append('n', editN[0].toString());
            const editSizeToSend = resolveOutputSize(editSize, editModel, editCustomWidth, editCustomHeight);
            apiFormData.append('size', editSizeToSend);
            apiFormData.append('quality', editQuality);

            editImageFiles.forEach((file, index) => {
                apiFormData.append(`image_${index}`, file, file.name);
            });
            if (editGeneratedMaskFile) {
                apiFormData.append('mask', editGeneratedMaskFile, editGeneratedMaskFile.name);
            }
        }

        try {
            const response = await fetch('/api/images', {
                method: 'POST',
                body: apiFormData
            });

            let asyncJobResult: Awaited<ReturnType<typeof parseApiJsonResponse>> | null = null;
            if (response.status === 202) {
                const jobStart = await parseApiJsonResponse(response);
                if (!jobStart.jobId || typeof jobStart.jobId !== 'string') {
                    throw new Error('生成任务创建失败：缺少任务 ID。');
                }

                setGenerationProgress((current) =>
                    current
                        ? {
                              ...current,
                              stageText: '生成任务已提交，正在等待结果...',
                              ...getGenerationProgressSnapshot(current.startedAt, current.estimatedMs)
                          }
                        : current
                );
                asyncJobResult = await waitForImageJob(jobStart.jobId, startTime, estimatedMs);
            }

            // Check if response is SSE (streaming)
            const contentType = response.headers.get('content-type');
            if (!asyncJobResult && contentType?.includes('text/event-stream')) {
                if (!response.body) {
                    throw new Error('响应内容为空');
                }

                const reader = response.body.getReader();
                const decoder = new TextDecoder();
                let buffer = '';

                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;

                    buffer += decoder.decode(value, { stream: true });

                    // Process complete SSE events
                    const lines = buffer.split('\n\n');
                    buffer = lines.pop() || ''; // Keep incomplete event in buffer

                    for (const line of lines) {
                        if (line.startsWith('data: ')) {
                            const jsonStr = line.slice(6);
                            try {
                                const event = JSON.parse(jsonStr);

                                if (event.type === 'partial_image') {
                                    // Update streaming preview with partial image
                                    const imageIndex = event.index ?? 0;
                                    const previewIndex = Math.min(
                                        Math.max((event.partial_image_index ?? 0) + 1, 1),
                                        partialImages
                                    );
                                    setGenerationProgress((current) =>
                                        current
                                            ? {
                                                  ...current,
                                                  stageText: `已收到预览 ${previewIndex}/${partialImages}`,
                                                  ...getGenerationProgressSnapshot(
                                                      current.startedAt,
                                                      current.estimatedMs
                                                  )
                                              }
                                            : current
                                    );
                                    const dataUrl = `data:image/png;base64,${event.b64_json}`;
                                    setStreamingPreviewImages((prev) => {
                                        const newMap = new Map(prev);
                                        newMap.set(imageIndex, dataUrl);
                                        return newMap;
                                    });
                                } else if (event.type === 'completed') {
                                    setGenerationProgress((current) =>
                                        current
                                            ? {
                                                  ...current,
                                                  stageText: '正在保存最终图片...',
                                                  ...getGenerationProgressSnapshot(
                                                      current.startedAt,
                                                      current.estimatedMs
                                                  )
                                              }
                                            : current
                                    );
                                } else if (event.type === 'error') {
                                    throw new Error(event.error || '流式生成失败');
                                } else if (event.type === 'done') {
                                    setGenerationProgress((current) =>
                                        current
                                            ? {
                                                  ...current,
                                                  stageText: '正在保存最终图片...',
                                                  ...getGenerationProgressSnapshot(
                                                      current.startedAt,
                                                      current.estimatedMs
                                                  )
                                              }
                                            : current
                                    );
                                    // Finalize with all completed images
                                    durationMs = Date.now() - startTime;

                                    if (event.images && event.images.length > 0) {
                                        let historyQuality: GenerationFormData['quality'] = 'auto';
                                        let historyBackground: GenerationFormData['background'] = 'auto';
                                        let historyModeration: GenerationFormData['moderation'] = 'auto';
                                        let historyOutputFormat: GenerationFormData['output_format'] = 'png';
                                        let historyPrompt: string = '';

                                        if (requestMode === 'generate') {
                                            historyQuality = genQuality;
                                            historyBackground = genBackground;
                                            historyModeration = genModeration;
                                            historyOutputFormat = genOutputFormat;
                                            historyPrompt = submittedPrompt;
                                        } else {
                                            historyQuality = editQuality;
                                            historyBackground = 'auto';
                                            historyModeration = 'auto';
                                            historyOutputFormat = 'png';
                                            historyPrompt = submittedPrompt;
                                        }

                                        const currentModel = requestMode === 'generate' ? genModel : editModel;
                                        const costDetails = calculateApiCost(event.usage, currentModel);

                                        const batchTimestamp = Date.now();
                                        const newHistoryEntry: HistoryMetadata = {
                                            timestamp: batchTimestamp,
                                            images: event.images.map((img: { filename: string }) => ({
                                                filename: img.filename
                                            })),
                                            storageModeUsed: effectiveStorageModeClient,
                                            durationMs: durationMs,
                                            quality: historyQuality,
                                            background: historyBackground,
                                            moderation: historyModeration,
                                            output_format: historyOutputFormat,
                                            prompt: historyPrompt,
                                            mode: requestMode,
                                            costDetails: costDetails,
                                            model: currentModel,
                                            outputSize: requestOutputSize,
                                            n: requestN
                                        };

                                        let newImageBatchPromises: Promise<{
                                            path: string;
                                            filename: string;
                                        } | null>[] = [];
                                        if (effectiveStorageModeClient === 'indexeddb') {
                                            newImageBatchPromises = event.images.map(
                                                async (img: ApiImageResponseItem) => {
                                                    try {
                                                        const blob = await blobFromApiImage(img);
                                                        if (blob) {
                                                            await db.images.put({ filename: img.filename, blob });

                                                            const blobUrl = URL.createObjectURL(blob);
                                                            blobUrlCacheRef.current.set(img.filename, blobUrl);

                                                            return { filename: img.filename, path: blobUrl };
                                                        }
                                                        console.warn(`IndexedDB 模式下图片 ${img.filename} 缺少图片数据。`);
                                                        return null;
                                                    } catch (dbError) {
                                                        console.error(
                                                            `保存图片 ${img.filename} 到 IndexedDB 失败：`,
                                                            dbError
                                                        );
                                                        setError(`保存图片 ${img.filename} 到本地数据库失败。`);
                                                        return null;
                                                    }
                                                }
                                            );
                                        } else {
                                            newImageBatchPromises = event.images
                                                .filter((img: ApiImageResponseItem) => !!img.path)
                                                .map((img: ApiImageResponseItem) =>
                                                    Promise.resolve({
                                                        path: img.path!,
                                                        filename: img.filename
                                                    })
                                                );
                                        }

                                        const processedImages = (await Promise.all(newImageBatchPromises)).filter(
                                            Boolean
                                        ) as {
                                            path: string;
                                            filename: string;
                                        }[];

                                        setLatestImageBatch(processedImages);
                                        setImageOutputView(processedImages.length > 1 ? 'grid' : 0);
                                        setStreamingPreviewImages(new Map()); // Clear streaming previews

                                        setHistory((prevHistory) => [newHistoryEntry, ...prevHistory]);
                                    }
                                }
                            } catch (parseError) {
                                console.error('解析 SSE 事件失败：', parseError);
                            }
                        }
                    }
                }

                return; // Exit early for streaming
            }

            // Non-streaming response handling (original code)
            const result = asyncJobResult || (await parseApiJsonResponse(response));

            if (!asyncJobResult && !response.ok) {
                if (response.status === 401 && isPasswordRequiredByBackend) {
                    setError('未授权：密码缺失或不正确，请重试。');
                    setPasswordDialogContext('retry');
                    setLastApiCallArgs([formData]);
                    setIsPasswordDialogOpen(true);

                    return;
                }
                throw new Error(result.error || `API 请求失败，状态码：${response.status}`);
            }

            if (result.images && result.images.length > 0) {
                durationMs = Date.now() - startTime;

                let historyQuality: GenerationFormData['quality'] = 'auto';
                let historyBackground: GenerationFormData['background'] = 'auto';
                let historyModeration: GenerationFormData['moderation'] = 'auto';
                let historyOutputFormat: GenerationFormData['output_format'] = 'png';
                let historyPrompt: string = '';

                if (requestMode === 'generate') {
                    historyQuality = genQuality;
                    historyBackground = genBackground;
                    historyModeration = genModeration;
                    historyOutputFormat = genOutputFormat;
                    historyPrompt = submittedPrompt;
                } else {
                    historyQuality = editQuality;
                    historyBackground = 'auto';
                    historyModeration = 'auto';
                    historyOutputFormat = 'png';
                    historyPrompt = submittedPrompt;
                }

                const currentModel = requestMode === 'generate' ? genModel : editModel;
                const costDetails = calculateApiCost(result.usage, currentModel);

                const batchTimestamp = Date.now();
                const newHistoryEntry: HistoryMetadata = {
                    timestamp: batchTimestamp,
                    images: result.images.map((img: { filename: string }) => ({ filename: img.filename })),
                    storageModeUsed: effectiveStorageModeClient,
                    durationMs: durationMs,
                    quality: historyQuality,
                    background: historyBackground,
                    moderation: historyModeration,
                    output_format: historyOutputFormat,
                    prompt: historyPrompt,
                    mode: requestMode,
                    costDetails: costDetails,
                    model: currentModel,
                    outputSize: requestOutputSize,
                    n: requestN
                };

                let newImageBatchPromises: Promise<{ path: string; filename: string } | null>[] = [];
                if (effectiveStorageModeClient === 'indexeddb') {
                    newImageBatchPromises = result.images.map(async (img: ApiImageResponseItem) => {
                        try {
                            const blob = await blobFromApiImage(img);
                            if (blob) {
                                await db.images.put({ filename: img.filename, blob });

                                const blobUrl = URL.createObjectURL(blob);
                                blobUrlCacheRef.current.set(img.filename, blobUrl);

                                return { filename: img.filename, path: blobUrl };
                            }
                            console.warn(`IndexedDB 模式下图片 ${img.filename} 缺少图片数据。`);
                            return null;
                        } catch (dbError) {
                            console.error(`保存图片 ${img.filename} 到 IndexedDB 失败：`, dbError);
                            setError(`保存图片 ${img.filename} 到本地数据库失败。`);
                            return null;
                        }
                    });
                } else {
                    newImageBatchPromises = result.images
                        .filter((img: ApiImageResponseItem) => !!img.path)
                        .map((img: ApiImageResponseItem) =>
                            Promise.resolve({
                                path: img.path!,
                                filename: img.filename
                            })
                        );
                }

                const processedImages = (await Promise.all(newImageBatchPromises)).filter(Boolean) as {
                    path: string;
                    filename: string;
                }[];

                setLatestImageBatch(processedImages);
                setImageOutputView(processedImages.length > 1 ? 'grid' : 0);
                const requestedImageCount =
                    typeof result.requestedImageCount === 'number' ? result.requestedImageCount : requestN;
                if (processedImages.length < requestedImageCount) {
                    setNotice(
                        `接口最终只返回了 ${processedImages.length}/${requestedImageCount} 张图片，已先显示已返回的图片。当前上游可能不稳定支持单次多图。`
                    );
                }

                setHistory((prevHistory) => [newHistoryEntry, ...prevHistory]);
            } else {
                setLatestImageBatch(null);
                throw new Error('API 响应中没有有效的图片数据或文件名。');
            }
        } catch (err: unknown) {
            durationMs = Date.now() - startTime;
            console.error(`API 调用失败，耗时 ${durationMs}ms：`, err);
            const errorMessage = err instanceof Error ? err.message : '发生未知错误。';
            setError(errorMessage);
            setNotice(null);
            setLatestImageBatch(null);
            setStreamingPreviewImages(new Map());
        } finally {
            if (durationMs === 0) durationMs = Date.now() - startTime;
            setIsLoading(false);
            setGenerationProgress(null);
        }
    };

    const handleHistorySelect = React.useCallback(
        (item: HistoryMetadata) => {
            const originalStorageMode = item.storageModeUsed || 'fs';
            setNotice(null);

            const selectedBatchPromises = item.images.map(async (imgInfo) => {
                let path: string | undefined;
                if (originalStorageMode === 'indexeddb') {
                    path = getImageSrc(imgInfo.filename);
                } else {
                    path = `/api/image/${imgInfo.filename}`;
                }

                if (path) {
                    return { path, filename: imgInfo.filename };
                } else {
                    console.warn(`无法读取历史图片：${imgInfo.filename}（模式：${originalStorageMode}）`);
                    setError(`图片 ${imgInfo.filename} 加载失败。`);
                    return null;
                }
            });

            Promise.all(selectedBatchPromises).then((resolvedBatch) => {
                const validImages = resolvedBatch.filter(Boolean) as { path: string; filename: string }[];

                if (validImages.length !== item.images.length) {
                    setError('这条历史记录中的部分图片无法加载，可能已经被清理或丢失。');
                } else {
                    setError(null);
                }

                setLatestImageBatch(validImages.length > 0 ? validImages : null);
                setImageOutputView(validImages.length > 1 ? 'grid' : 0);
            });
        },
        [getImageSrc]
    );

    const handleClearHistory = React.useCallback(async () => {
        const confirmationMessage =
            effectiveStorageModeClient === 'indexeddb'
                ? '确定要清空全部图片历史吗？IndexedDB 模式下也会永久删除所有已保存图片，此操作不可撤销。'
                : '确定要清空全部图片历史吗？此操作不可撤销。';

        if (window.confirm(confirmationMessage)) {
            setHistory([]);
            setLatestImageBatch(null);
            setImageOutputView('grid');
            setError(null);
            setNotice(null);

            try {
                localStorage.removeItem('openaiImageHistory');

                if (effectiveStorageModeClient === 'indexeddb') {
                    await db.images.clear();
                    blobUrlCacheRef.current.forEach((url) => URL.revokeObjectURL(url));
                    blobUrlCacheRef.current.clear();
                }
            } catch (e) {
                console.error('清空历史失败：', e);
                setError(`清空历史失败：${e instanceof Error ? e.message : String(e)}`);
            }
        }
    }, []);

    const handleSendToEdit = async (filename: string) => {
        if (isSendingToEdit) return;
        setIsSendingToEdit(true);
        setError(null);
        setNotice(null);

        const alreadyExists = editImageFiles.some((file) => file.name === filename);
        if (mode === 'edit' && alreadyExists) {
            setIsSendingToEdit(false);
            return;
        }

        if (mode === 'edit' && editImageFiles.length >= MAX_EDIT_IMAGES) {
            setError(`编辑表单最多只能添加 ${MAX_EDIT_IMAGES} 张图片。`);
            setIsSendingToEdit(false);
            return;
        }

        try {
            let blob: Blob | undefined;
            let mimeType: string = 'image/png';

            if (effectiveStorageModeClient === 'indexeddb') {
                const record = allDbImages?.find((img) => img.filename === filename);
                if (record?.blob) {
                    blob = record.blob;
                    mimeType = blob.type || mimeType;
                } else {
                    throw new Error(`本地数据库中未找到图片 ${filename}。`);
                }
            } else {
                const response = await fetch(`/api/image/${filename}`);
                if (!response.ok) {
                    throw new Error(`获取图片失败：${response.statusText}`);
                }
                blob = await response.blob();
                mimeType = response.headers.get('Content-Type') || mimeType;
            }

            if (!blob) {
                throw new Error(`无法读取图片数据：${filename}。`);
            }

            const newFile = new File([blob], filename, { type: mimeType });
            const newPreviewUrl = URL.createObjectURL(blob);

            editSourceImagePreviewUrls.forEach((url) => URL.revokeObjectURL(url));

            setEditImageFiles([newFile]);
            setEditSourceImagePreviewUrls([newPreviewUrl]);

            if (mode === 'generate') {
                setMode('edit');
            }
        } catch (err: unknown) {
            console.error('发送图片到编辑表单失败：', err);
            const errorMessage = err instanceof Error ? err.message : '发送图片到编辑表单失败。';
            setError(errorMessage);
        } finally {
            setIsSendingToEdit(false);
        }
    };

    const executeDeleteItem = React.useCallback(
        async (item: HistoryMetadata) => {
            if (!item) return;
            setError(null);

            const { images: imagesInEntry, storageModeUsed, timestamp } = item;
            const filenamesToDelete = imagesInEntry.map((img) => img.filename);

            try {
                if (storageModeUsed === 'indexeddb') {
                    await db.images.where('filename').anyOf(filenamesToDelete).delete();
                    filenamesToDelete.forEach((fn) => {
                        const url = blobUrlCacheRef.current.get(fn);
                        if (url) URL.revokeObjectURL(url);
                        blobUrlCacheRef.current.delete(fn);
                    });
                } else if (storageModeUsed === 'fs') {
                    const apiPayload: { filenames: string[]; passwordHash?: string } = {
                        filenames: filenamesToDelete
                    };
                    if (isPasswordRequiredByBackend && clientPasswordHash) {
                        apiPayload.passwordHash = clientPasswordHash;
                    }

                    const response = await fetch('/api/image-delete', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(apiPayload)
                    });

                    const result = await response.json();
                    if (!response.ok) {
                        throw new Error(result.error || `删除接口失败，状态码：${response.status}`);
                    }
                }

                setHistory((prevHistory) => prevHistory.filter((h) => h.timestamp !== timestamp));
                setLatestImageBatch((prev) =>
                    prev && prev.some((img) => filenamesToDelete.includes(img.filename)) ? null : prev
                );
            } catch (e: unknown) {
                console.error('删除历史记录失败：', e);
                setError(e instanceof Error ? e.message : '删除时发生未知错误。');
            } finally {
                setItemToDeleteConfirm(null);
            }
        },
        [isPasswordRequiredByBackend, clientPasswordHash]
    );

    const handleRequestDeleteItem = React.useCallback(
        (item: HistoryMetadata) => {
            if (!skipDeleteConfirmation) {
                setDialogCheckboxStateSkipConfirm(skipDeleteConfirmation);
                setItemToDeleteConfirm(item);
            } else {
                executeDeleteItem(item);
            }
        },
        [skipDeleteConfirmation, executeDeleteItem]
    );

    const handleConfirmDeletion = React.useCallback(() => {
        if (itemToDeleteConfirm) {
            executeDeleteItem(itemToDeleteConfirm);
            setSkipDeleteConfirmation(dialogCheckboxStateSkipConfirm);
        }
    }, [itemToDeleteConfirm, executeDeleteItem, dialogCheckboxStateSkipConfirm]);

    const handleCancelDeletion = React.useCallback(() => {
        setItemToDeleteConfirm(null);
    }, []);

    return (
        <main className='flex min-h-screen flex-col items-center bg-black p-4 text-white md:p-8 lg:p-12'>
            <PasswordDialog
                isOpen={isPasswordDialogOpen}
                onOpenChange={setIsPasswordDialogOpen}
                onSave={handleSavePassword}
                title={passwordDialogContext === 'retry' ? '需要访问密码' : '配置访问密码'}
                description={
                    passwordDialogContext === 'retry'
                        ? '服务端要求访问密码，或上一次输入不正确。请输入后继续。'
                        : '设置用于请求服务端接口的访问密码。'
                }
            />
            <Dialog open={isApiKeyDialogOpen} onOpenChange={setIsApiKeyDialogOpen}>
                <DialogContent className='border-white/20 bg-black text-white sm:max-w-[520px]'>
                    <DialogHeader>
                        <DialogTitle className='text-white'>配置 API Key</DialogTitle>
                        <DialogDescription className='text-white/60'>
                            这里会把 API Key 保存到当前浏览器，用于后续生成请求。
                        </DialogDescription>
                    </DialogHeader>
                    <div className='grid gap-3 py-2'>
                        <Label htmlFor='api-key-input' className='text-white'>
                            API Key
                        </Label>
                        <Input
                            id='api-key-input'
                            type='password'
                            placeholder='请输入 sk- 开头的 API Key'
                            value={apiKeyDraft}
                            onChange={(event) => setApiKeyDraft(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === 'Enter' && apiKeyDraft.trim()) {
                                    event.preventDefault();
                                    handleSaveApiKey();
                                }
                            }}
                            className='border-white/20 bg-black text-white placeholder:text-white/40 focus:border-white/50 focus:ring-white/50'
                        />
                    </div>
                    <DialogFooter className='gap-2 sm:justify-between'>
                        <Button
                            type='button'
                            variant='outline'
                            asChild
                            className='border-white/20 text-white/80 hover:bg-white/10 hover:text-white'>
                            <a href={TOKEN_CONSOLE_URL} target='_blank' rel='noreferrer'>
                                <ExternalLink className='h-4 w-4' />
                                获取 Key
                            </a>
                        </Button>
                        <Button
                            type='button'
                            onClick={handleSaveApiKey}
                            disabled={!apiKeyDraft.trim()}
                            className='bg-white px-6 text-black hover:bg-white/90 disabled:bg-white/10 disabled:text-white/40'>
                            保存
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
            <div className='w-full max-w-screen-2xl space-y-6'>
                <div className='flex flex-col gap-3 border-b border-white/10 pb-4 sm:flex-row sm:items-center sm:justify-between'>
                    <div>
                        <h1 className='text-xl font-medium text-white'>GPT Image 生图工作台</h1>
                        <p className='mt-2 max-w-3xl text-sm leading-6 text-white/60'>
                            生成图片仅保存在当前浏览器本地，云服务器不存储图片。清理浏览器数据、更换设备或浏览器后可能丢失，请及时下载重要图片。
                        </p>
                    </div>
                    <div className='flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center'>
                        <ThemeToggle />
                        <Button
                            type='button'
                            variant='outline'
                            asChild
                            className='w-full border-white/20 bg-black text-white hover:bg-white/10 hover:text-white sm:w-auto'>
                            <a href={TOKEN_CONSOLE_URL} target='_blank' rel='noreferrer'>
                                <ExternalLink className='h-4 w-4' />
                                获取 Key
                            </a>
                        </Button>
                        <Button
                            type='button'
                            data-accent-action='true'
                            onClick={() => {
                                setApiKeyDraft(apiKey || '');
                                setIsApiKeyDialogOpen(true);
                            }}
                            className='primary-action-button w-full bg-white text-black hover:bg-white/90 sm:w-auto'>
                            {apiKey ? '更换 API Key' : '填写 API Key'}
                        </Button>
                    </div>
                </div>
                <div className='grid grid-cols-1 gap-6 lg:grid-cols-2'>
                    <div className='relative flex h-[70vh] min-h-[600px] flex-col lg:col-span-1'>
                        <div className={mode === 'generate' ? 'block h-full w-full' : 'hidden'}>
                            <GenerationForm
                                onSubmit={handleApiCall}
                                isLoading={isLoading}
                                currentMode={mode}
                                onModeChange={setMode}
                                isPasswordRequiredByBackend={isPasswordRequiredByBackend}
                                clientPasswordHash={clientPasswordHash}
                                onOpenPasswordDialog={handleOpenPasswordDialog}
                                model={genModel}
                                setModel={setGenModel}
                                prompt={genPrompt}
                                setPrompt={setGenPrompt}
                                n={genN}
                                setN={setGenN}
                                size={genSize}
                                setSize={setGenSize}
                                customWidth={genCustomWidth}
                                setCustomWidth={setGenCustomWidth}
                                customHeight={genCustomHeight}
                                setCustomHeight={setGenCustomHeight}
                                quality={genQuality}
                                setQuality={setGenQuality}
                                outputFormat={genOutputFormat}
                                setOutputFormat={setGenOutputFormat}
                                compression={genCompression}
                                setCompression={setGenCompression}
                                background={genBackground}
                                setBackground={setGenBackground}
                                moderation={genModeration}
                                setModeration={setGenModeration}
                                referenceImageFiles={genReferenceImageFiles}
                                setReferenceImageFiles={setGenReferenceImageFiles}
                                referenceImagePreviewUrls={genReferenceImagePreviewUrls}
                                setReferenceImagePreviewUrls={setGenReferenceImagePreviewUrls}
                            />
                        </div>
                        <div className={mode === 'edit' ? 'block h-full w-full' : 'hidden'}>
                            <EditingForm
                                onSubmit={handleApiCall}
                                isLoading={isLoading || isSendingToEdit}
                                currentMode={mode}
                                onModeChange={setMode}
                                isPasswordRequiredByBackend={isPasswordRequiredByBackend}
                                clientPasswordHash={clientPasswordHash}
                                onOpenPasswordDialog={handleOpenPasswordDialog}
                                editModel={editModel}
                                setEditModel={setEditModel}
                                imageFiles={editImageFiles}
                                sourceImagePreviewUrls={editSourceImagePreviewUrls}
                                setImageFiles={setEditImageFiles}
                                setSourceImagePreviewUrls={setEditSourceImagePreviewUrls}
                                maxImages={MAX_EDIT_IMAGES}
                                editPrompt={editPrompt}
                                setEditPrompt={setEditPrompt}
                                editN={editN}
                                setEditN={setEditN}
                                editSize={editSize}
                                setEditSize={setEditSize}
                                editCustomWidth={editCustomWidth}
                                setEditCustomWidth={setEditCustomWidth}
                                editCustomHeight={editCustomHeight}
                                setEditCustomHeight={setEditCustomHeight}
                                editQuality={editQuality}
                                setEditQuality={setEditQuality}
                                editBrushSize={editBrushSize}
                                setEditBrushSize={setEditBrushSize}
                                editShowMaskEditor={editShowMaskEditor}
                                setEditShowMaskEditor={setEditShowMaskEditor}
                                editGeneratedMaskFile={editGeneratedMaskFile}
                                setEditGeneratedMaskFile={setEditGeneratedMaskFile}
                                editIsMaskSaved={editIsMaskSaved}
                                setEditIsMaskSaved={setEditIsMaskSaved}
                                editOriginalImageSize={editOriginalImageSize}
                                setEditOriginalImageSize={setEditOriginalImageSize}
                                editDrawnPoints={editDrawnPoints}
                                setEditDrawnPoints={setEditDrawnPoints}
                                editMaskPreviewUrl={editMaskPreviewUrl}
                                setEditMaskPreviewUrl={setEditMaskPreviewUrl}
                            />
                        </div>
                    </div>
                    <div className='flex h-[70vh] min-h-[600px] flex-col lg:col-span-1'>
                        {error && (
                            <Alert variant='destructive' className='mb-4 border-red-500/50 bg-red-900/20 text-red-300'>
                                <AlertTitle className='text-red-200'>错误</AlertTitle>
                                <AlertDescription>{error}</AlertDescription>
                            </Alert>
                        )}
                        {notice && (
                            <Alert className='mb-4 border-blue-500/40 bg-blue-500/10 text-blue-900 dark:text-blue-200'>
                                <AlertTitle className='text-blue-950 dark:text-blue-100'>提示</AlertTitle>
                                <AlertDescription>{notice}</AlertDescription>
                            </Alert>
                        )}
                        <ImageOutput
                            imageBatch={latestImageBatch}
                            viewMode={imageOutputView}
                            onViewChange={setImageOutputView}
                            altText='生成图片结果'
                            isLoading={isLoading || isSendingToEdit}
                            onSendToEdit={handleSendToEdit}
                            currentMode={mode}
                            baseImagePreviewUrl={
                                mode === 'generate'
                                    ? genReferenceImagePreviewUrls[0] || null
                                    : editSourceImagePreviewUrls[0] || null
                            }
                            streamingPreviewImages={streamingPreviewImages}
                            generationProgress={generationProgress}
                        />
                    </div>
                </div>

                <div className='min-h-[450px]'>
                    <HistoryPanel
                        history={history}
                        onSelectImage={handleHistorySelect}
                        onClearHistory={handleClearHistory}
                        getImageSrc={getImageSrc}
                        onDeleteItemRequest={handleRequestDeleteItem}
                        itemPendingDeleteConfirmation={itemToDeleteConfirm}
                        onConfirmDeletion={handleConfirmDeletion}
                        onCancelDeletion={handleCancelDeletion}
                        deletePreferenceDialogValue={dialogCheckboxStateSkipConfirm}
                        onDeletePreferenceDialogChange={setDialogCheckboxStateSkipConfirm}
                    />
                </div>
            </div>
        </main>
    );
}
