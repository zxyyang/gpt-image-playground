'use client';

import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '@/components/ui/dialog';
import { downloadImage } from '@/lib/download-utils';
import { cn } from '@/lib/utils';
import { ChevronLeft, ChevronRight, Download } from 'lucide-react';
import Image from 'next/image';
import * as React from 'react';

export type PreviewImage = {
    path: string;
    filename: string;
};

type ImagePreviewDialogProps = {
    images: PreviewImage[];
    initialIndex?: number;
    open?: boolean;
    isOpen?: boolean;
    onOpenChange: (isOpen: boolean) => void;
    title?: string;
};

export function ImagePreviewDialog({
    images,
    initialIndex = 0,
    open,
    isOpen,
    onOpenChange,
    title = '图片预览'
}: ImagePreviewDialogProps) {
    const [currentIndex, setCurrentIndex] = React.useState(initialIndex);
    const dialogOpen = open ?? isOpen ?? false;

    React.useEffect(() => {
        if (dialogOpen) {
            setCurrentIndex(Math.min(Math.max(initialIndex, 0), Math.max(images.length - 1, 0)));
        }
    }, [dialogOpen, initialIndex, images.length]);

    const currentImage = images[currentIndex];
    const hasMultipleImages = images.length > 1;

    const goPrevious = React.useCallback(() => {
        if (images.length === 0) return;
        setCurrentIndex((index) => (index - 1 + images.length) % images.length);
    }, [images.length]);

    const goNext = React.useCallback(() => {
        if (images.length === 0) return;
        setCurrentIndex((index) => (index + 1) % images.length);
    }, [images.length]);

    React.useEffect(() => {
        if (!dialogOpen || !hasMultipleImages) return;

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'ArrowLeft') {
                event.preventDefault();
                goPrevious();
            }
            if (event.key === 'ArrowRight') {
                event.preventDefault();
                goNext();
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [dialogOpen, goNext, goPrevious, hasMultipleImages]);

    return (
        <Dialog open={dialogOpen} onOpenChange={onOpenChange}>
            <DialogContent className='flex h-[92vh] max-w-[96vw] grid-rows-[auto_1fr_auto] flex-col border-white/20 bg-black p-4 text-white sm:max-w-[92vw]'>
                <DialogHeader className='pr-8'>
                    <DialogTitle className='text-white'>{title}</DialogTitle>
                    <DialogDescription className='text-white/50'>
                        {currentImage?.filename || '未选择图片'}
                        {hasMultipleImages ? ` · ${currentIndex + 1}/${images.length}` : ''}
                    </DialogDescription>
                </DialogHeader>

                <div className='relative min-h-0 flex-1 overflow-hidden rounded-md border border-white/10 bg-neutral-950'>
                    {currentImage ? (
                        <Image
                            src={currentImage.path}
                            alt={`放大预览 ${currentIndex + 1}`}
                            fill
                            className='object-contain'
                            sizes='96vw'
                            unoptimized
                        />
                    ) : (
                        <div className='flex h-full items-center justify-center text-white/40'>没有可预览的图片。</div>
                    )}

                    {hasMultipleImages && (
                        <>
                            <Button
                                type='button'
                                variant='ghost'
                                size='icon'
                                onClick={goPrevious}
                                className='absolute top-1/2 left-3 h-10 w-10 -translate-y-1/2 rounded-full bg-black/60 text-white hover:bg-white/15'
                                aria-label='上一张'>
                                <ChevronLeft className='h-5 w-5' />
                            </Button>
                            <Button
                                type='button'
                                variant='ghost'
                                size='icon'
                                onClick={goNext}
                                className='absolute top-1/2 right-3 h-10 w-10 -translate-y-1/2 rounded-full bg-black/60 text-white hover:bg-white/15'
                                aria-label='下一张'>
                                <ChevronRight className='h-5 w-5' />
                            </Button>
                        </>
                    )}
                </div>

                <DialogFooter className='gap-3 sm:items-center sm:justify-between'>
                    {hasMultipleImages ? (
                        <div className='flex max-w-full gap-2 overflow-x-auto py-1'>
                            {images.map((image, index) => (
                                <button
                                    type='button'
                                    key={`${image.filename}-${index}`}
                                    onClick={() => setCurrentIndex(index)}
                                    className={cn(
                                        'relative h-12 w-12 shrink-0 overflow-hidden rounded border transition',
                                        currentIndex === index
                                            ? 'border-white ring-1 ring-white'
                                            : 'border-white/15 opacity-60 hover:opacity-100'
                                    )}
                                    aria-label={`查看第 ${index + 1} 张`}>
                                    <Image
                                        src={image.path}
                                        alt={`缩略图 ${index + 1}`}
                                        fill
                                        className='object-cover'
                                        sizes='48px'
                                        unoptimized
                                    />
                                </button>
                            ))}
                        </div>
                    ) : (
                        <div />
                    )}

                    <Button
                        type='button'
                        variant='outline'
                        disabled={!currentImage}
                        onClick={() => currentImage && downloadImage(currentImage)}
                        className='border-white/20 text-white/80 hover:bg-white/10 hover:text-white'>
                        <Download className='mr-2 h-4 w-4' />
                        下载当前图片
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
