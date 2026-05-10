import { createOpenAIClient } from '@/lib/openai-config';
import { createImageJob, updateImageJob } from '@/lib/image-jobs';
import crypto from 'crypto';
import fs from 'fs/promises';
import { NextRequest, NextResponse } from 'next/server';
import OpenAI from 'openai';
import path from 'path';

// Streaming event types
type StreamingEvent = {
    type: 'partial_image' | 'completed' | 'error' | 'done';
    index?: number;
    partial_image_index?: number;
    b64_json?: string;
    filename?: string;
    path?: string;
    output_format?: string;
    usage?: OpenAI.Images.ImagesResponse['usage'];
    images?: Array<{
        filename: string;
        b64_json?: string;
        path?: string;
        output_format: string;
    }>;
    error?: string;
};

const outputDir = path.resolve(process.cwd(), 'generated-images');
const IMAGE_API_MAX_ATTEMPTS = Math.max(1, Number(process.env.IMAGE_API_MAX_ATTEMPTS || 3));
const RETRYABLE_STATUS_CODES = new Set([408, 409, 425, 429, 500, 502, 503, 504]);

type ImageResponseItem = NonNullable<OpenAI.Images.ImagesResponse['data']>[number] & {
    url?: string;
};

type SavedImageResult = {
    filename: string;
    b64_json?: string;
    path?: string;
    output_format: string;
};

// Define valid output formats for type safety
const VALID_OUTPUT_FORMATS = ['png', 'jpeg', 'webp'] as const;
type ValidOutputFormat = (typeof VALID_OUTPUT_FORMATS)[number];

// Validate and normalize output format
function validateOutputFormat(format: unknown): ValidOutputFormat {
    const normalized = String(format || 'png').toLowerCase();

    // Handle jpg -> jpeg normalization
    const mapped = normalized === 'jpg' ? 'jpeg' : normalized;

    if (VALID_OUTPUT_FORMATS.includes(mapped as ValidOutputFormat)) {
        return mapped as ValidOutputFormat;
    }

    return 'png'; // default fallback
}

async function ensureOutputDirExists() {
    try {
        await fs.access(outputDir);
    } catch (error: unknown) {
        if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') {
            try {
                await fs.mkdir(outputDir, { recursive: true });
                console.log(`Created output directory: ${outputDir}`);
            } catch (mkdirError) {
                console.error(`Error creating output directory ${outputDir}:`, mkdirError);
                throw new Error('创建图片输出目录失败。');
            }
        } else {
            console.error(`Error accessing output directory ${outputDir}:`, error);
            throw new Error(`访问或创建图片输出目录失败：${error instanceof Error ? error.message : String(error)}`);
        }
    }
}

function sha256(data: string): string {
    return crypto.createHash('sha256').update(data).digest('hex');
}

function sleep(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function getErrorStatus(error: unknown) {
    if (typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number') {
        return error.status;
    }

    return null;
}

function isRetryableImageError(error: unknown) {
    const status = getErrorStatus(error);
    if (status !== null) {
        return RETRYABLE_STATUS_CODES.has(status);
    }

    const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
    return [
        'timeout',
        'timed out',
        'econnreset',
        'econnrefused',
        'socket',
        'network',
        'fetch failed',
        'empty image response'
    ].some((token) => message.includes(token));
}

async function withImageApiRetry<T>(label: string, request: () => Promise<T>, maxAttempts = IMAGE_API_MAX_ATTEMPTS) {
    let lastError: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            const result = await request();
            if (
                typeof result === 'object' &&
                result !== null &&
                'data' in result &&
                (!Array.isArray(result.data) || result.data.length === 0)
            ) {
                throw new Error('Empty image response from upstream API.');
            }
            return result;
        } catch (error) {
            lastError = error;
            if (attempt >= maxAttempts || !isRetryableImageError(error)) {
                throw error;
            }

            const delayMs = Math.min(1000 * 2 ** (attempt - 1) + Math.round(Math.random() * 300), 5000);
            console.warn(`${label} failed on attempt ${attempt}/${maxAttempts}; retrying in ${delayMs}ms.`, error);
            await sleep(delayMs);
        }
    }

    throw lastError;
}

async function imageBytesFromResponseItem(imageData: ImageResponseItem, index: number) {
    if (imageData.b64_json) {
        return Buffer.from(imageData.b64_json, 'base64');
    }

    if (imageData.url) {
        const response = await fetch(imageData.url, { cache: 'no-store' });
        if (!response.ok) {
            throw new Error(`下载第 ${index + 1} 张图片失败，状态码：${response.status}`);
        }

        return Buffer.from(await response.arrayBuffer());
    }

    throw new Error(`第 ${index + 1} 张图片缺少 base64 或 URL 数据。`);
}

function cloneFormDataWithoutAsync(formData: FormData) {
    const cloned = new FormData();
    for (const [key, value] of formData.entries()) {
        if (key === 'async') continue;
        cloned.append(key, value);
    }
    return cloned;
}

async function runImageJob(jobId: string, formData: FormData, selfUrl: string) {
    updateImageJob(jobId, { state: 'running' });

    try {
        const response = await fetch(`${selfUrl}/api/images`, {
            method: 'POST',
            body: formData
        });
        const text = await response.text();
        let data: unknown;

        try {
            data = text ? JSON.parse(text) : {};
        } catch {
            throw new Error(`生成任务返回了非 JSON 内容，状态码：${response.status}`);
        }

        if (!response.ok) {
            const message =
                typeof data === 'object' && data !== null && 'error' in data && typeof data.error === 'string'
                    ? data.error
                    : `生成任务失败，状态码：${response.status}`;
            throw new Error(message);
        }

        updateImageJob(jobId, { state: 'succeeded', result: data });
    } catch (error) {
        console.error(`Image job ${jobId} failed:`, error);
        updateImageJob(jobId, {
            state: 'failed',
            error: error instanceof Error ? error.message : '生成任务失败。'
        });
    }
}

export async function POST(request: NextRequest) {
    console.log('Received POST request to /api/images');

    try {
        let effectiveStorageMode: 'fs' | 'indexeddb';
        const explicitMode = process.env.NEXT_PUBLIC_IMAGE_STORAGE_MODE;
        const isOnVercel = process.env.VERCEL === '1';

        if (explicitMode === 'fs') {
            effectiveStorageMode = 'fs';
        } else if (explicitMode === 'indexeddb') {
            effectiveStorageMode = 'indexeddb';
        } else if (isOnVercel) {
            effectiveStorageMode = 'indexeddb';
        } else {
            effectiveStorageMode = 'fs';
        }
        console.log(
            `Effective Image Storage Mode: ${effectiveStorageMode} (Explicit: ${explicitMode || 'unset'}, Vercel: ${isOnVercel})`
        );

        if (effectiveStorageMode === 'fs') {
            await ensureOutputDirExists();
        }

        const formData = await request.formData();
        const apiKey = (formData.get('apiKey') as string | null)?.trim();

        if (!apiKey) {
            console.error('Missing apiKey in request formData.');
            return NextResponse.json({ error: '缺少 API Key，请填写后再生成图片。' }, { status: 400 });
        }

        const openai = createOpenAIClient(apiKey);

        if (process.env.APP_PASSWORD) {
            const clientPasswordHash = formData.get('passwordHash') as string | null;
            if (!clientPasswordHash) {
                console.error('Missing password hash.');
                return NextResponse.json({ error: '未授权：缺少访问密码。' }, { status: 401 });
            }
            const serverPasswordHash = sha256(process.env.APP_PASSWORD);
            if (clientPasswordHash !== serverPasswordHash) {
                console.error('Invalid password hash.');
                return NextResponse.json({ error: '未授权：访问密码不正确。' }, { status: 401 });
            }
        }

        const mode = formData.get('mode') as 'generate' | 'edit' | null;
        const prompt = formData.get('prompt') as string | null;
        const model =
            (formData.get('model') as 'gpt-image-1' | 'gpt-image-1-mini' | 'gpt-image-1.5' | 'gpt-image-2' | null) ||
            'gpt-image-2';

        console.log(`Mode: ${mode}, Model: ${model}, Prompt: ${prompt ? prompt.substring(0, 50) + '...' : 'N/A'}`);

        if (!mode || !prompt) {
            return NextResponse.json({ error: '缺少必要参数：mode 和 prompt。' }, { status: 400 });
        }

        if (formData.get('async') === 'true') {
            const job = createImageJob();
            const jobFormData = cloneFormDataWithoutAsync(formData);
            const selfUrl =
                process.env.IMAGE_JOB_SELF_URL ||
                (process.env.PORT ? `http://127.0.0.1:${process.env.PORT}` : request.nextUrl.origin);
            void runImageJob(job.id, jobFormData, selfUrl);
            return NextResponse.json({ jobId: job.id, state: job.state }, { status: 202 });
        }

        // Check for streaming mode
        const streamEnabled = formData.get('stream') === 'true';
        const partialImagesCount = parseInt((formData.get('partial_images') as string) || '2', 10);

        let result: OpenAI.Images.ImagesResponse;
        let requestedImageCount = 1;
        let fallbackSingleImageRequest: (() => Promise<OpenAI.Images.ImagesResponse>) | null = null;

        if (mode === 'generate') {
            const n = parseInt((formData.get('n') as string) || '1', 10);
            requestedImageCount = Math.max(1, Math.min(n || 1, 10));
            // gpt-image-2 accepts arbitrary WxH strings that the SDK's narrow literal union doesn't express.
            const size = ((formData.get('size') as string) || '1024x1024') as OpenAI.Images.ImageGenerateParams['size'];
            const quality = (formData.get('quality') as OpenAI.Images.ImageGenerateParams['quality']) || 'auto';
            const output_format =
                (formData.get('output_format') as OpenAI.Images.ImageGenerateParams['output_format']) || 'png';
            const output_compression_str = formData.get('output_compression') as string | null;
            const background =
                (formData.get('background') as OpenAI.Images.ImageGenerateParams['background']) || 'auto';
            const moderation =
                (formData.get('moderation') as OpenAI.Images.ImageGenerateParams['moderation']) || 'auto';

            const baseParams: OpenAI.Images.ImageGenerateParams = {
                model,
                prompt,
                n: requestedImageCount,
                size,
                ...(quality && quality !== 'auto' ? { quality } : {}),
                ...(output_format && output_format !== 'png' ? { output_format } : {}),
                ...(background && background !== 'auto' ? { background } : {}),
                ...(moderation && moderation !== 'auto' ? { moderation } : {})
            };

            if ((output_format === 'jpeg' || output_format === 'webp') && output_compression_str) {
                const compression = parseInt(output_compression_str, 10);
                if (!isNaN(compression) && compression >= 0 && compression <= 100) {
                    baseParams.output_compression = compression;
                }
            }

            // Handle streaming mode for generation
            if (streamEnabled) {
                const actualPartialImages = Math.max(1, Math.min(partialImagesCount, 3)) as 1 | 2 | 3;

                const streamParams = {
                    ...baseParams,
                    stream: true as const,
                    partial_images: actualPartialImages
                };

                // Create SSE response
                const encoder = new TextEncoder();
                const timestamp = Date.now();
                const fileExtension = validateOutputFormat(output_format);

                const readableStream = new ReadableStream({
                    async start(controller) {
                        const heartbeatId = setInterval(() => {
                            controller.enqueue(encoder.encode(': keep-alive\n\n'));
                        }, 10000);

                        try {
                            const completedImages: Array<{
                                filename: string;
                                b64_json: string;
                                path?: string;
                                output_format: string;
                            }> = [];
                            let finalUsage: OpenAI.Images.ImagesResponse['usage'] | undefined;
                            let imageIndex = 0;
                            const stream = await openai.images.generate(streamParams);

                            for await (const event of stream) {
                                if (event.type === 'image_generation.partial_image') {
                                    const partialEvent: StreamingEvent = {
                                        type: 'partial_image',
                                        index: imageIndex,
                                        partial_image_index: event.partial_image_index,
                                        b64_json: event.b64_json
                                    };
                                    controller.enqueue(encoder.encode(`data: ${JSON.stringify(partialEvent)}\n\n`));
                                } else if (event.type === 'image_generation.completed') {
                                    const currentIndex = imageIndex;
                                    const filename = `${timestamp}-${currentIndex}.${fileExtension}`;

                                    // Save to filesystem if in fs mode
                                    if (effectiveStorageMode === 'fs' && event.b64_json) {
                                        const buffer = Buffer.from(event.b64_json, 'base64');
                                        const filepath = path.join(outputDir, filename);
                                        await fs.writeFile(filepath, buffer);
                                        console.log(`Streaming: Saved image ${filename}`);
                                    }

                                    const imageData = {
                                        filename,
                                        b64_json: event.b64_json || '',
                                        output_format: fileExtension,
                                        ...(effectiveStorageMode === 'fs' ? { path: `/api/image/${filename}` } : {})
                                    };
                                    completedImages.push(imageData);

                                    const completedEvent: StreamingEvent = {
                                        type: 'completed',
                                        index: currentIndex,
                                        filename,
                                        b64_json: event.b64_json,
                                        path: effectiveStorageMode === 'fs' ? `/api/image/${filename}` : undefined,
                                        output_format: fileExtension
                                    };
                                    controller.enqueue(encoder.encode(`data: ${JSON.stringify(completedEvent)}\n\n`));

                                    imageIndex++;

                                    // Capture usage from completed event if available
                                    if ('usage' in event && event.usage) {
                                        finalUsage = event.usage as OpenAI.Images.ImagesResponse['usage'];
                                    }
                                }
                            }

                            // Send final done event with all images and usage
                            const doneEvent: StreamingEvent = {
                                type: 'done',
                                images: completedImages,
                                usage: finalUsage
                            };
                            controller.enqueue(encoder.encode(`data: ${JSON.stringify(doneEvent)}\n\n`));
                            clearInterval(heartbeatId);
                            controller.close();
                        } catch (error) {
                            console.error('Streaming error:', error);
                            const errorEvent: StreamingEvent = {
                                type: 'error',
                                error: error instanceof Error ? error.message : '流式生成失败。'
                            };
                            clearInterval(heartbeatId);
                            controller.enqueue(encoder.encode(`data: ${JSON.stringify(errorEvent)}\n\n`));
                            controller.close();
                        }
                    }
                });

                return new Response(readableStream, {
                    headers: {
                        'Content-Type': 'text/event-stream',
                        'Cache-Control': 'no-cache',
                        'X-Accel-Buffering': 'no',
                        Connection: 'keep-alive'
                    }
                });
            }

            const params: OpenAI.Images.ImageGenerateParams = baseParams;
            fallbackSingleImageRequest = () =>
                withImageApiRetry('OpenAI generate fallback', () => openai.images.generate({ ...params, n: 1 }));
            console.log('Calling OpenAI generate with params:', params);
            result = await withImageApiRetry('OpenAI generate', () => openai.images.generate(params));
        } else if (mode === 'edit') {
            const n = parseInt((formData.get('n') as string) || '1', 10);
            requestedImageCount = Math.max(1, Math.min(n || 1, 10));
            // gpt-image-2 accepts arbitrary WxH strings that the SDK's narrow literal union doesn't express.
            const size = ((formData.get('size') as string) || 'auto') as OpenAI.Images.ImageEditParams['size'];
            const quality = (formData.get('quality') as OpenAI.Images.ImageEditParams['quality']) || 'auto';
            const output_format = formData.get('output_format') as
                | OpenAI.Images.ImageEditParams['output_format']
                | null;
            const output_compression_str = formData.get('output_compression') as string | null;
            const background = formData.get('background') as OpenAI.Images.ImageEditParams['background'] | null;

            const imageFiles: File[] = [];
            for (const [key, value] of formData.entries()) {
                if (key.startsWith('image_') && value instanceof File) {
                    imageFiles.push(value);
                }
            }

            if (imageFiles.length === 0) {
                return NextResponse.json({ error: '编辑模式需要至少上传一张图片。' }, { status: 400 });
            }

            const maskFile = formData.get('mask') as File | null;

            const baseEditParams: Omit<OpenAI.Images.ImageEditParamsNonStreaming, 'stream'> = {
                model,
                prompt,
                image: imageFiles,
                n: requestedImageCount,
                size: size === 'auto' ? undefined : size,
                quality: quality === 'auto' ? undefined : quality,
                ...(output_format ? { output_format } : {}),
                ...(background && background !== 'auto' ? { background } : {})
            };

            if ((output_format === 'jpeg' || output_format === 'webp') && output_compression_str) {
                const compression = parseInt(output_compression_str, 10);
                if (!isNaN(compression) && compression >= 0 && compression <= 100) {
                    baseEditParams.output_compression = compression;
                }
            }

            // Handle streaming mode for editing
            if (streamEnabled) {
                console.log('Calling OpenAI edit with streaming, params:', {
                    ...baseEditParams,
                    stream: true,
                    partial_images: partialImagesCount,
                    image: `[${imageFiles.map((f) => f.name).join(', ')}]`,
                    mask: maskFile ? maskFile.name : 'N/A'
                });

                const streamEditParams: OpenAI.Images.ImageEditParamsStreaming = {
                    ...baseEditParams,
                    stream: true as const,
                    partial_images: Math.max(1, Math.min(partialImagesCount, 3)) as 1 | 2 | 3,
                    ...(maskFile ? { mask: maskFile } : {})
                };

                // Create SSE response for edit
                const encoder = new TextEncoder();
                const timestamp = Date.now();
                const fileExtension = validateOutputFormat(output_format);

                const readableStream = new ReadableStream({
                    async start(controller) {
                        const heartbeatId = setInterval(() => {
                            controller.enqueue(encoder.encode(': keep-alive\n\n'));
                        }, 10000);

                        try {
                            const completedImages: Array<{
                                filename: string;
                                b64_json: string;
                                path?: string;
                                output_format: string;
                            }> = [];
                            let finalUsage: OpenAI.Images.ImagesResponse['usage'] | undefined;
                            let imageIndex = 0;
                            const stream = await openai.images.edit(streamEditParams);

                            for await (const event of stream) {
                                if (event.type === 'image_edit.partial_image') {
                                    const partialEvent: StreamingEvent = {
                                        type: 'partial_image',
                                        index: imageIndex,
                                        partial_image_index: event.partial_image_index,
                                        b64_json: event.b64_json
                                    };
                                    controller.enqueue(encoder.encode(`data: ${JSON.stringify(partialEvent)}\n\n`));
                                } else if (event.type === 'image_edit.completed') {
                                    const currentIndex = imageIndex;
                                    const filename = `${timestamp}-${currentIndex}.${fileExtension}`;

                                    // Save to filesystem if in fs mode
                                    if (effectiveStorageMode === 'fs' && event.b64_json) {
                                        const buffer = Buffer.from(event.b64_json, 'base64');
                                        const filepath = path.join(outputDir, filename);
                                        await fs.writeFile(filepath, buffer);
                                        console.log(`Streaming edit: Saved image ${filename}`);
                                    }

                                    const imageData = {
                                        filename,
                                        b64_json: event.b64_json || '',
                                        output_format: fileExtension,
                                        ...(effectiveStorageMode === 'fs' ? { path: `/api/image/${filename}` } : {})
                                    };
                                    completedImages.push(imageData);

                                    const completedEvent: StreamingEvent = {
                                        type: 'completed',
                                        index: currentIndex,
                                        filename,
                                        b64_json: event.b64_json,
                                        path: effectiveStorageMode === 'fs' ? `/api/image/${filename}` : undefined,
                                        output_format: fileExtension
                                    };
                                    controller.enqueue(encoder.encode(`data: ${JSON.stringify(completedEvent)}\n\n`));

                                    imageIndex++;

                                    // Capture usage from completed event if available
                                    if ('usage' in event && event.usage) {
                                        finalUsage = event.usage as OpenAI.Images.ImagesResponse['usage'];
                                    }
                                }
                            }

                            // Send final done event with all images and usage
                            const doneEvent: StreamingEvent = {
                                type: 'done',
                                images: completedImages,
                                usage: finalUsage
                            };
                            controller.enqueue(encoder.encode(`data: ${JSON.stringify(doneEvent)}\n\n`));
                            clearInterval(heartbeatId);
                            controller.close();
                        } catch (error) {
                            console.error('Streaming edit error:', error);
                            const errorEvent: StreamingEvent = {
                                type: 'error',
                                error: error instanceof Error ? error.message : '流式编辑失败。'
                            };
                            clearInterval(heartbeatId);
                            controller.enqueue(encoder.encode(`data: ${JSON.stringify(errorEvent)}\n\n`));
                            controller.close();
                        }
                    }
                });

                return new Response(readableStream, {
                    headers: {
                        'Content-Type': 'text/event-stream',
                        'Cache-Control': 'no-cache',
                        'X-Accel-Buffering': 'no',
                        Connection: 'keep-alive'
                    }
                });
            }

            const params: OpenAI.Images.ImageEditParamsNonStreaming = {
                ...baseEditParams,
                stream: false,
                ...(maskFile ? { mask: maskFile } : {})
            };

            fallbackSingleImageRequest = () =>
                withImageApiRetry('OpenAI edit fallback', () => openai.images.edit({ ...params, n: 1 }));
            console.log('Calling OpenAI edit with params:', {
                ...params,
                image: `[${imageFiles.map((f) => f.name).join(', ')}]`,
                mask: maskFile ? maskFile.name : 'N/A'
            });
            result = await withImageApiRetry('OpenAI edit', () => openai.images.edit(params));
        } else {
            return NextResponse.json({ error: '无效的模式参数。' }, { status: 400 });
        }

        const initialReturnedCount = result?.data?.length ?? 0;
        if (
            requestedImageCount > 1 &&
            fallbackSingleImageRequest &&
            initialReturnedCount > 0 &&
            initialReturnedCount < requestedImageCount
        ) {
            console.warn(
                `OpenAI API returned ${initialReturnedCount}/${requestedImageCount} images. Requesting missing images one by one.`
            );

            const combinedImages = [...(result.data ?? [])];
            while (combinedImages.length < requestedImageCount) {
                const fallbackResult = await fallbackSingleImageRequest();
                const fallbackImages = fallbackResult.data || [];
                if (fallbackImages.length === 0) {
                    break;
                }

                combinedImages.push(...fallbackImages.slice(0, requestedImageCount - combinedImages.length));
            }

            result = {
                ...result,
                data: combinedImages.slice(0, requestedImageCount)
            };
        }

        console.log(`OpenAI API call successful. Returned images: ${result?.data?.length ?? 0}/${requestedImageCount}`);

        if (!result || !Array.isArray(result.data) || result.data.length === 0) {
            console.error('Invalid or empty data received from OpenAI API:', result);
            return NextResponse.json({ error: '未能从 API 获取图片数据。' }, { status: 500 });
        }

        const savedImagesData = await Promise.all(
            result.data.map(async (imageData, index) => {
                const normalizedImageData = imageData as ImageResponseItem;
                const buffer = await imageBytesFromResponseItem(normalizedImageData, index);
                const timestamp = Date.now();

                const fileExtension = validateOutputFormat(formData.get('output_format'));
                const filename = `${timestamp}-${index}.${fileExtension}`;

                if (effectiveStorageMode === 'fs') {
                    const filepath = path.join(outputDir, filename);
                    console.log(`Attempting to save image to: ${filepath}`);
                    await fs.writeFile(filepath, buffer);
                    console.log(`Successfully saved image: ${filename}`);
                } else {
                }

                const imageResult: SavedImageResult = {
                    filename: filename,
                    output_format: fileExtension
                };

                if (effectiveStorageMode === 'fs') {
                    imageResult.path = `/api/image/${filename}`;
                } else {
                    imageResult.b64_json = buffer.toString('base64');
                }

                return imageResult;
            })
        );

        console.log(`All images processed. Mode: ${effectiveStorageMode}`);

        return NextResponse.json({ images: savedImagesData, usage: result.usage, requestedImageCount });
    } catch (error: unknown) {
        console.error('Error in /api/images:', error);

        let errorMessage = '发生未知错误。';
        let status = 500;

        if (error instanceof Error) {
            errorMessage = error.message;
            if (typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number') {
                status = error.status;
            }
        } else if (typeof error === 'object' && error !== null) {
            if ('message' in error && typeof error.message === 'string') {
                errorMessage = error.message;
            }
            if ('status' in error && typeof error.status === 'number') {
                status = error.status;
            }
        }

        return NextResponse.json({ error: errorMessage }, { status });
    }
}
