'use client';

import { ImagePreviewDialog } from '@/components/image-preview-dialog';
import { Button } from '@/components/ui/button';
import { downloadImages } from '@/lib/download-utils';
import type { GenerationProgressDisplay } from '@/lib/generation-estimate';
import { cn } from '@/lib/utils';
import { Download, Grid, Loader2, Maximize2, Send } from 'lucide-react';
import Image from 'next/image';
import * as React from 'react';

type ImageInfo = {
    path: string;
    filename: string;
};

type ImageOutputProps = {
    imageBatch: ImageInfo[] | null;
    viewMode: 'grid' | number;
    onViewChange: (view: 'grid' | number) => void;
    altText?: string;
    isLoading: boolean;
    onSendToEdit: (filename: string) => void;
    currentMode: 'generate' | 'edit';
    baseImagePreviewUrl: string | null;
    streamingPreviewImages?: Map<number, string>;
    generationProgress?: GenerationProgressDisplay | null;
};

const formatDuration = (durationMs: number): string => {
    const totalSeconds = Math.max(Math.ceil(durationMs / 1000), 0);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;

    if (minutes <= 0) return `${seconds} 秒`;

    return `${minutes} 分 ${seconds.toString().padStart(2, '0')} 秒`;
};

const LoadingProgress = ({ progress }: { progress?: GenerationProgressDisplay | null }) => {
    if (!progress) return null;

    return (
        <div className='mt-3 w-64 max-w-[80vw] space-y-2 text-center'>
            <div className='flex items-center justify-between gap-3 text-xs text-white/55'>
                <span>已用时 {formatDuration(progress.elapsedMs)}</span>
                <span>
                    {progress.remainingMs > 0
                        ? `预计剩余 ${formatDuration(progress.remainingMs)}`
                        : '比预计稍久，仍在生成中...'}
                </span>
            </div>
            <div className='generation-progress-track h-1.5 overflow-hidden rounded-full bg-white/10'>
                <div
                    className='generation-progress-fill h-full rounded-full bg-white/80 transition-all duration-700 ease-out'
                    style={{ width: `${progress.progressPercent}%` }}
                />
            </div>
            <p className='text-xs text-white/45'>估算进度 {progress.progressPercent}%</p>
        </div>
    );
};

const getGridColsClass = (count: number): string => {
    if (count <= 1) return 'grid-cols-1';
    if (count <= 4) return 'grid-cols-2';
    if (count <= 9) return 'grid-cols-3';
    return 'grid-cols-3';
};

export function ImageOutput({
    imageBatch,
    viewMode,
    onViewChange,
    altText = '生成图片输出',
    isLoading,
    onSendToEdit,
    currentMode,
    baseImagePreviewUrl,
    streamingPreviewImages,
    generationProgress
}: ImageOutputProps) {
    const [previewOpen, setPreviewOpen] = React.useState(false);
    const [previewInitialIndex, setPreviewInitialIndex] = React.useState(0);

    const handleSendClick = () => {
        // Send to edit only works when a single image is selected
        if (typeof viewMode === 'number' && imageBatch && imageBatch[viewMode]) {
            onSendToEdit(imageBatch[viewMode].filename);
        }
    };

    const showCarousel = imageBatch && imageBatch.length > 1;
    const isSingleImageView = typeof viewMode === 'number';
    const canSendToEdit = !isLoading && isSingleImageView && imageBatch && imageBatch[viewMode];
    const canDownload = !isLoading && imageBatch && imageBatch.length > 0;
    const handleDownloadClick = async () => {
        if (!imageBatch || imageBatch.length === 0) return;
        const imagesToDownload = isSingleImageView && imageBatch[viewMode] ? [imageBatch[viewMode]] : imageBatch;
        await downloadImages(imagesToDownload);
    };

    const openPreview = (index: number) => {
        if (!imageBatch || !imageBatch[index]) return;
        setPreviewInitialIndex(index);
        setPreviewOpen(true);
    };

    const handlePreviewClick = () => {
        if (!imageBatch || imageBatch.length === 0) return;
        openPreview(isSingleImageView && imageBatch[viewMode] ? viewMode : 0);
    };

    return (
        <div className='flex h-full min-h-[300px] w-full flex-col items-center justify-between gap-4 overflow-hidden rounded-lg border border-white/20 bg-black p-4'>
            <div className='relative flex h-full w-full flex-grow items-center justify-center overflow-hidden'>
                {isLoading ? (
                    streamingPreviewImages && streamingPreviewImages.size > 0 ? (
                        // Show streaming preview images - single image centered like final view
                        <div className='relative flex h-full w-full items-center justify-center'>
                            {/* Show the latest preview image (highest index) */}
                            {(() => {
                                const entries = Array.from(streamingPreviewImages.entries());
                                const latestEntry = entries[entries.length - 1];
                                if (!latestEntry) return null;
                                const [, dataUrl] = latestEntry;
                                return (
                                    <Image
                                        src={dataUrl}
                                        alt='流式预览'
                                        width={512}
                                        height={512}
                                        className='max-h-full max-w-full object-contain'
                                        unoptimized
                                    />
                                );
                            })()}
                            {/* Overlay loader at bottom center */}
                            <div className='absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/70 px-3 py-1.5 text-white/80'>
                                <Loader2 className='h-4 w-4 animate-spin' />
                                <p className='text-sm'>{generationProgress?.stageText || '流式生成中...'}</p>
                            </div>
                            <div className='absolute top-4 left-1/2 -translate-x-1/2 rounded-md bg-black/70 px-3 py-2'>
                                <LoadingProgress progress={generationProgress} />
                            </div>
                        </div>
                    ) : baseImagePreviewUrl ? (
                        <div className='relative flex h-full w-full items-center justify-center'>
                            <Image
                                src={baseImagePreviewUrl}
                                alt={currentMode === 'edit' ? '用于编辑的基础图片' : '参考图片'}
                                fill
                                style={{ objectFit: 'contain' }}
                                className='blur-md filter'
                                unoptimized
                            />
                            <div className='absolute inset-0 flex flex-col items-center justify-center bg-black/50 text-white/80'>
                                <Loader2 className='mb-2 h-8 w-8 animate-spin' />
                                <p>{generationProgress?.stageText || '正在编辑图片...'}</p>
                                <LoadingProgress progress={generationProgress} />
                            </div>
                        </div>
                    ) : (
                        <div className='flex flex-col items-center justify-center text-white/60'>
                            <Loader2 className='mb-2 h-8 w-8 animate-spin' />
                            <p>{generationProgress?.stageText || '正在生成图片...'}</p>
                            <LoadingProgress progress={generationProgress} />
                        </div>
                    )
                ) : imageBatch && imageBatch.length > 0 ? (
                    viewMode === 'grid' ? (
                        <div
                            className={`grid ${getGridColsClass(imageBatch.length)} max-h-full w-full max-w-full gap-1 p-1`}>
                            {imageBatch.map((img, index) => (
                                <button
                                    type='button'
                                    key={img.filename}
                                    onClick={() => openPreview(index)}
                                    className='group relative aspect-square w-full overflow-hidden rounded border border-white/10 transition hover:border-white/40 focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-black focus:outline-none'
                                    aria-label={`放大预览生成图片 ${index + 1}`}>
                                    <Image
                                        src={img.path}
                                        alt={`生成图片 ${index + 1}`}
                                        fill
                                        style={{ objectFit: 'contain' }}
                                        sizes='(max-width: 768px) 50vw, (max-width: 1024px) 33vw, 25vw'
                                        unoptimized
                                    />
                                    <span className='pointer-events-none absolute top-2 right-2 rounded-full bg-black/70 p-1.5 text-white opacity-0 transition group-hover:opacity-100'>
                                        <Maximize2 className='h-4 w-4' />
                                    </span>
                                </button>
                            ))}
                        </div>
                    ) : imageBatch[viewMode] ? (
                        <button
                            type='button'
                            onClick={() => openPreview(viewMode)}
                            className='group relative flex h-full w-full items-center justify-center focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-black focus:outline-none'
                            aria-label='放大预览当前图片'>
                            <Image
                                src={imageBatch[viewMode].path}
                                alt={altText}
                                width={512}
                                height={512}
                                className='max-h-full max-w-full object-contain'
                                unoptimized
                            />
                            <span className='pointer-events-none absolute top-3 right-3 rounded-full bg-black/70 p-2 text-white opacity-0 transition group-hover:opacity-100'>
                                <Maximize2 className='h-5 w-5' />
                            </span>
                        </button>
                    ) : (
                        <div className='text-center text-white/40'>
                            <p>图片显示出错。</p>
                        </div>
                    )
                ) : (
                    <div className='text-center text-white/40'>
                        <p>生成的图片会显示在这里。</p>
                    </div>
                )}
            </div>

            <div className='flex h-10 w-full shrink-0 items-center justify-center gap-4'>
                {showCarousel && (
                    <div className='flex items-center gap-1.5 rounded-md border border-white/10 bg-neutral-800/50 p-1'>
                        <Button
                            variant='ghost'
                            size='icon'
                            className={cn(
                                'h-8 w-8 rounded p-1',
                                viewMode === 'grid'
                                    ? 'bg-white/20 text-white'
                                    : 'text-white/50 hover:bg-white/10 hover:text-white/80'
                            )}
                            onClick={() => onViewChange('grid')}
                            aria-label='显示网格视图'>
                            <Grid className='h-4 w-4' />
                        </Button>
                        {imageBatch.map((img, index) => (
                            <Button
                                key={img.filename}
                                variant='ghost'
                                size='icon'
                                className={cn(
                                    'h-8 w-8 overflow-hidden rounded p-0.5',
                                    viewMode === index
                                        ? 'ring-2 ring-white ring-offset-1 ring-offset-black'
                                        : 'opacity-60 hover:opacity-100'
                                )}
                                onClick={() => onViewChange(index)}
                                aria-label={`选择图片 ${index + 1}`}>
                                <Image
                                    src={img.path}
                                    alt={`缩略图 ${index + 1}`}
                                    width={28}
                                    height={28}
                                    className='h-full w-full object-cover'
                                    unoptimized
                                />
                            </Button>
                        ))}
                    </div>
                )}

                <Button
                    variant='outline'
                    size='sm'
                    onClick={handlePreviewClick}
                    disabled={!canDownload}
                    className='shrink-0 border-white/20 text-white/80 hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-50'>
                    <Maximize2 className='mr-2 h-4 w-4' />
                    预览
                </Button>

                <Button
                    variant='outline'
                    size='sm'
                    onClick={handleDownloadClick}
                    disabled={!canDownload}
                    className='shrink-0 border-white/20 text-white/80 hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-50'>
                    <Download className='mr-2 h-4 w-4' />
                    {showCarousel && viewMode === 'grid' ? '下载全部' : '下载'}
                </Button>

                <Button
                    variant='outline'
                    size='sm'
                    onClick={handleSendClick}
                    disabled={!canSendToEdit}
                    className={cn(
                        'shrink-0 border-white/20 text-white/80 hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-50',
                        // Hide button completely if grid view is active and there are multiple images
                        showCarousel && viewMode === 'grid' ? 'invisible' : 'visible'
                    )}>
                    <Send className='mr-2 h-4 w-4' />
                    发送到编辑
                </Button>
            </div>
            <ImagePreviewDialog
                images={imageBatch ?? []}
                isOpen={previewOpen}
                onOpenChange={setPreviewOpen}
                initialIndex={previewInitialIndex}
                title='生成图片预览'
            />
        </div>
    );
}
