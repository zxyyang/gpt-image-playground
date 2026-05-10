import { getImageJob, pruneImageJobs } from '@/lib/image-jobs';
import { NextRequest, NextResponse } from 'next/server';

type JobImageResult = {
    filename: string;
    b64_json?: string;
    output_format?: string;
    path?: string;
};

type JobResult = {
    images?: JobImageResult[];
    usage?: unknown;
    requestedImageCount?: number;
};

function getMimeType(format?: string) {
    if (format === 'jpeg' || format === 'jpg') return 'image/jpeg';
    if (format === 'webp') return 'image/webp';
    return 'image/png';
}

function isJobResult(value: unknown): value is JobResult {
    return typeof value === 'object' && value !== null;
}

export async function GET(request: NextRequest) {
    pruneImageJobs();

    const id = request.nextUrl.searchParams.get('id');
    if (!id) {
        return NextResponse.json({ error: '缺少任务 ID。' }, { status: 400 });
    }

    const job = getImageJob(id);
    if (!job) {
        return NextResponse.json({ error: '任务不存在或已过期。' }, { status: 404 });
    }

    const imageFilename = request.nextUrl.searchParams.get('image');
    if (imageFilename) {
        const result = isJobResult(job.result) ? job.result : null;
        const image = result?.images?.find((item) => item.filename === imageFilename);

        if (!image?.b64_json) {
            return NextResponse.json({ error: '图片不存在或已过期。' }, { status: 404 });
        }

        const bytes = Buffer.from(image.b64_json, 'base64');
        return new Response(bytes, {
            headers: {
                'Content-Type': getMimeType(image.output_format),
                'Cache-Control': 'no-store, no-cache, max-age=0, must-revalidate'
            }
        });
    }

    if (job.state === 'succeeded' && isJobResult(job.result)) {
        const result = job.result;
        return NextResponse.json({
            ...job,
            result: {
                ...result,
                images:
                    result.images?.map((image) => ({
                        filename: image.filename,
                        output_format: image.output_format || 'png',
                        path: image.path,
                        downloadUrl: `/api/images/jobs?id=${encodeURIComponent(job.id)}&image=${encodeURIComponent(image.filename)}`
                    })) ?? []
            }
        });
    }

    return NextResponse.json(job);
}
