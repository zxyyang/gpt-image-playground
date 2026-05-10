'use client';

import { ModeToggle } from '@/components/mode-toggle';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { GptImageModel } from '@/lib/cost-utils';
import type { PromptTemplate } from '@/lib/prompt-templates';
import { getPresetTooltip, validateGptImage2Size } from '@/lib/size-utils';
import type { SizePreset } from '@/lib/size-utils';
import {
    Square,
    RectangleHorizontal,
    RectangleVertical,
    Sparkles,
    Eraser,
    ShieldCheck,
    ShieldAlert,
    FileImage,
    Tally1,
    Tally2,
    Tally3,
    Loader2,
    BrickWall,
    Lock,
    LockOpen,
    SquareDashed,
    RefreshCw,
    Upload,
    X
} from 'lucide-react';
import Image from 'next/image';
import * as React from 'react';

export type GenerationFormData = {
    prompt: string;
    n: number;
    size: SizePreset;
    customWidth: number;
    customHeight: number;
    quality: 'low' | 'medium' | 'high' | 'auto';
    output_format: 'png' | 'jpeg' | 'webp';
    output_compression?: number;
    background: 'transparent' | 'opaque' | 'auto';
    moderation: 'low' | 'auto';
    model: GptImageModel;
    referenceImageFiles?: File[];
};

type GenerationFormProps = {
    onSubmit: (data: GenerationFormData) => void;
    isLoading: boolean;
    currentMode: 'generate' | 'edit';
    onModeChange: (mode: 'generate' | 'edit') => void;
    isPasswordRequiredByBackend: boolean | null;
    clientPasswordHash: string | null;
    onOpenPasswordDialog: () => void;
    model: GenerationFormData['model'];
    setModel: React.Dispatch<React.SetStateAction<GenerationFormData['model']>>;
    prompt: string;
    setPrompt: React.Dispatch<React.SetStateAction<string>>;
    n: number[];
    setN: React.Dispatch<React.SetStateAction<number[]>>;
    size: GenerationFormData['size'];
    setSize: React.Dispatch<React.SetStateAction<GenerationFormData['size']>>;
    customWidth: number;
    setCustomWidth: React.Dispatch<React.SetStateAction<number>>;
    customHeight: number;
    setCustomHeight: React.Dispatch<React.SetStateAction<number>>;
    quality: GenerationFormData['quality'];
    setQuality: React.Dispatch<React.SetStateAction<GenerationFormData['quality']>>;
    outputFormat: GenerationFormData['output_format'];
    setOutputFormat: React.Dispatch<React.SetStateAction<GenerationFormData['output_format']>>;
    compression: number[];
    setCompression: React.Dispatch<React.SetStateAction<number[]>>;
    background: GenerationFormData['background'];
    setBackground: React.Dispatch<React.SetStateAction<GenerationFormData['background']>>;
    moderation: GenerationFormData['moderation'];
    setModeration: React.Dispatch<React.SetStateAction<GenerationFormData['moderation']>>;
    referenceImageFiles: File[];
    setReferenceImageFiles: React.Dispatch<React.SetStateAction<File[]>>;
    referenceImagePreviewUrls: string[];
    setReferenceImagePreviewUrls: React.Dispatch<React.SetStateAction<string[]>>;
};

const MAX_REFERENCE_IMAGES = 10;

const RadioItemWithIcon = ({
    value,
    id,
    label,
    Icon
}: {
    value: string;
    id: string;
    label: string;
    Icon: React.ElementType;
}) => (
    <div className='flex items-center space-x-2'>
        <RadioGroupItem
            value={value}
            id={id}
            className='border-white/40 text-white data-[state=checked]:border-white data-[state=checked]:text-white'
        />
        <Label htmlFor={id} className='flex cursor-pointer items-center gap-2 text-base text-white/80'>
            <Icon className='h-5 w-5 text-white/60' />
            {label}
        </Label>
    </div>
);

const buildCombinedPrompt = (templatePrompt: string | undefined, userPrompt: string) => {
    const cleanUserPrompt = userPrompt.trim();
    const cleanTemplatePrompt = templatePrompt?.trim();

    if (!cleanTemplatePrompt) return cleanUserPrompt;

    return [
        '请同时遵循下面的模板提示词和用户提示词。模板用于定义画面结构、风格和质量要求；用户提示词用于补充或覆盖具体主题、主体、文字和场景细节。',
        '',
        '【模板提示词】',
        cleanTemplatePrompt,
        '',
        '【用户提示词】',
        cleanUserPrompt || '未填写具体主题，请根据模板生成一张完整作品。'
    ].join('\n');
};

export function GenerationForm({
    onSubmit,
    isLoading,
    currentMode,
    onModeChange,
    isPasswordRequiredByBackend,
    clientPasswordHash,
    onOpenPasswordDialog,
    model,
    setModel,
    prompt,
    setPrompt,
    n,
    setN,
    size,
    setSize,
    customWidth,
    setCustomWidth,
    customHeight,
    setCustomHeight,
    quality,
    setQuality,
    outputFormat,
    setOutputFormat,
    compression,
    setCompression,
    background,
    setBackground,
    moderation,
    setModeration,
    referenceImageFiles,
    setReferenceImageFiles,
    referenceImagePreviewUrls,
    setReferenceImagePreviewUrls
}: GenerationFormProps) {
    const showCompression = outputFormat === 'jpeg' || outputFormat === 'webp';
    const isGptImage2 = model === 'gpt-image-2';
    const [promptTemplates, setPromptTemplates] = React.useState<PromptTemplate[]>([]);
    const [selectedTemplateId, setSelectedTemplateId] = React.useState<string>('');
    const [templateStatus, setTemplateStatus] = React.useState('正在加载模板...');
    const [isRefreshingTemplates, setIsRefreshingTemplates] = React.useState(false);
    const customSizeValidation =
        size === 'custom' ? validateGptImage2Size(customWidth, customHeight) : { valid: true as const };
    const customSizeInvalid = size === 'custom' && !customSizeValidation.valid;

    const loadPromptTemplates = React.useCallback(async (refresh = false) => {
        setIsRefreshingTemplates(true);
        setTemplateStatus(refresh ? '正在从远程仓库更新模板...' : '正在加载模板...');
        try {
            const response = await fetch(`/api/prompt-templates${refresh ? '?refresh=1' : ''}`);
            const data = await response.json();
            if (!response.ok) {
                throw new Error(data.error || `模板接口返回 ${response.status}`);
            }
            const templates = Array.isArray(data.templates) ? data.templates : [];
            setPromptTemplates(templates);
            setTemplateStatus(
                data.warnings?.length
                    ? `已加载 ${templates.length} 个模板，部分远程来源更新失败。`
                    : `已加载 ${templates.length} 个模板，远程来源约每 6 小时自动更新。`
            );
        } catch (error) {
            setTemplateStatus(`模板加载失败：${error instanceof Error ? error.message : String(error)}`);
        } finally {
            setIsRefreshingTemplates(false);
        }
    }, []);

    React.useEffect(() => {
        loadPromptTemplates();
    }, [loadPromptTemplates]);

    // 'custom' is only valid on gpt-image-2; reset when switching to a legacy model
    React.useEffect(() => {
        if (!isGptImage2 && size === 'custom') {
            setSize('auto');
        }
    }, [isGptImage2, size, setSize]);

    // Reset transparent background when switching to gpt-image-2 (not supported)
    React.useEffect(() => {
        if (isGptImage2 && background === 'transparent') {
            setBackground('auto');
        }
    }, [isGptImage2, background, setBackground]);

    const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (customSizeInvalid) {
            return;
        }
        const formData: GenerationFormData = {
            prompt: buildCombinedPrompt(selectedTemplate?.prompt, prompt),
            n: n[0],
            size,
            customWidth,
            customHeight,
            quality,
            output_format: outputFormat,
            background,
            moderation,
            model,
            referenceImageFiles
        };
        if (showCompression) {
            formData.output_compression = compression[0];
        }
        onSubmit(formData);
    };

    const handleTemplateSelect = (templateId: string) => {
        setSelectedTemplateId(templateId);
    };

    const selectedTemplate = promptTemplates.find((item) => item.id === selectedTemplateId);

    const handleReferenceImageFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        if (!event.target.files) return;

        const incomingFiles = Array.from(event.target.files);
        const allowedFiles = incomingFiles.slice(0, MAX_REFERENCE_IMAGES - referenceImageFiles.length);

        if (incomingFiles.length > allowedFiles.length) {
            alert(`参考图最多只能选择 ${MAX_REFERENCE_IMAGES} 张。`);
        }

        if (allowedFiles.length === 0) {
            event.target.value = '';
            return;
        }

        setReferenceImageFiles((prevFiles) => [...prevFiles, ...allowedFiles]);

        Promise.all(
            allowedFiles.map(
                (file) =>
                    new Promise<string>((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onloadend = () => resolve(reader.result as string);
                        reader.onerror = reject;
                        reader.readAsDataURL(file);
                    })
            )
        )
            .then((newUrls) => setReferenceImagePreviewUrls((prevUrls) => [...prevUrls, ...newUrls]))
            .catch((error) => console.error('读取参考图失败：', error));

        event.target.value = '';
    };

    const handleRemoveReferenceImage = (indexToRemove: number) => {
        setReferenceImageFiles((prevFiles) => prevFiles.filter((_, index) => index !== indexToRemove));
        setReferenceImagePreviewUrls((prevUrls) => prevUrls.filter((_, index) => index !== indexToRemove));
    };

    const referenceImageLabel =
        referenceImageFiles.length === 0
            ? '未选择参考图。'
            : referenceImageFiles.length === 1
              ? referenceImageFiles[0].name
              : `已选择 ${referenceImageFiles.length} 张参考图`;

    return (
        <Card className='flex h-full w-full flex-col overflow-hidden rounded-lg border border-white/10 bg-black'>
            <CardHeader className='flex items-start justify-between border-b border-white/10 pb-4'>
                <div>
                    <div className='flex items-center'>
                        <CardTitle className='py-1 text-lg font-medium text-white'>生成图片</CardTitle>
                        {isPasswordRequiredByBackend && (
                            <Button
                                variant='ghost'
                                size='icon'
                                onClick={onOpenPasswordDialog}
                                className='ml-2 text-white/60 hover:text-white'
                                aria-label='配置密码'>
                                {clientPasswordHash ? <Lock className='h-4 w-4' /> : <LockOpen className='h-4 w-4' />}
                            </Button>
                        )}
                    </div>
                    <CardDescription className='mt-1 text-white/60'>根据文本提示词创建新图片。</CardDescription>
                </div>
                <ModeToggle currentMode={currentMode} onModeChange={onModeChange} />
            </CardHeader>
            <form onSubmit={handleSubmit} className='flex h-full flex-1 flex-col overflow-hidden'>
                <CardContent className='flex-1 space-y-5 overflow-y-auto p-4'>
                    <div className='space-y-1.5'>
                        <Label htmlFor='model-select' className='text-white'>
                            模型
                        </Label>
                        <div className='flex items-center gap-4'>
                            <Select
                                value={model}
                                onValueChange={(value) => setModel(value as GenerationFormData['model'])}
                                disabled={isLoading}>
                                <SelectTrigger
                                    id='model-select'
                                    className='w-[180px] rounded-md border border-white/20 bg-black text-white focus:border-white/50 focus:ring-white/50'>
                                    <SelectValue placeholder='选择模型' />
                                </SelectTrigger>
                                <SelectContent className='border-white/20 bg-black text-white'>
                                    <SelectItem value='gpt-image-2' className='focus:bg-white/10'>
                                        gpt-image-2
                                    </SelectItem>
                                    <SelectItem value='gpt-image-1.5' className='focus:bg-white/10'>
                                        gpt-image-1.5
                                    </SelectItem>
                                    <SelectItem value='gpt-image-1' className='focus:bg-white/10'>
                                        gpt-image-1
                                    </SelectItem>
                                    <SelectItem value='gpt-image-1-mini' className='focus:bg-white/10'>
                                        gpt-image-1-mini
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>

                    <div className='space-y-2 rounded-md border border-white/10 bg-white/[0.03] p-3'>
                        <div className='flex items-center justify-between gap-3'>
                            <Label className='text-white'>提示词模板</Label>
                            <Button
                                type='button'
                                variant='ghost'
                                size='sm'
                                onClick={() => loadPromptTemplates(true)}
                                disabled={isRefreshingTemplates || isLoading}
                                className='h-7 px-2 text-white/60 hover:bg-white/10 hover:text-white'>
                                <RefreshCw
                                    className={`mr-1.5 h-3.5 w-3.5 ${isRefreshingTemplates ? 'animate-spin' : ''}`}
                                />
                                更新
                            </Button>
                        </div>
                        <Select
                            value={selectedTemplateId}
                            onValueChange={handleTemplateSelect}
                            disabled={isLoading || promptTemplates.length === 0}>
                            <SelectTrigger className='w-full rounded-md border border-white/20 bg-black text-white focus:border-white/50 focus:ring-white/50'>
                                <SelectValue placeholder='选择模板，与用户提示词一起发送' />
                            </SelectTrigger>
                            <SelectContent className='max-h-[360px] border-white/20 bg-black text-white'>
                                {promptTemplates.map((template, index) => (
                                    <React.Fragment key={template.id}>
                                        {index === 6 && <SelectSeparator className='bg-white/10' />}
                                        <SelectItem value={template.id} className='focus:bg-white/10'>
                                            {template.category} · {template.title}
                                        </SelectItem>
                                    </React.Fragment>
                                ))}
                            </SelectContent>
                        </Select>
                        <div className='space-y-1 text-xs text-white/45'>
                            <p>{templateStatus}</p>
                            {selectedTemplate && (
                                <p>
                                    来源：{selectedTemplate.source}
                                    {selectedTemplate.author ? ` / @${selectedTemplate.author}` : ''}
                                    {selectedTemplate.sourceUrl ? '，已保留原始链接用于署名。' : ''}{' '}
                                    模板不会覆盖下方输入，会与用户提示词一起发送。
                                </p>
                            )}
                        </div>
                    </div>

                    <div className='space-y-1.5'>
                        <Label htmlFor='prompt' className='text-white'>
                            提示词
                        </Label>
                        <Textarea
                            id='prompt'
                            placeholder='例如：一只写实风格的猫宇航员漂浮在太空中'
                            value={prompt}
                            onChange={(e) => setPrompt(e.target.value)}
                            required
                            disabled={isLoading}
                            className='min-h-[80px] rounded-md border border-white/20 bg-black text-white placeholder:text-white/40 focus:border-white/50 focus:ring-white/50'
                        />
                    </div>

                    <div className='space-y-2'>
                        <Label className='text-white'>参考图（可选，最多 {MAX_REFERENCE_IMAGES} 张）</Label>
                        <Label
                            htmlFor='reference-image-files-input'
                            className='flex h-10 w-full cursor-pointer items-center justify-between rounded-md border border-white/20 bg-black px-3 py-2 text-sm transition-colors hover:bg-white/5'>
                            <span className='truncate pr-2 text-white/60'>{referenceImageLabel}</span>
                            <span className='flex shrink-0 items-center gap-1.5 rounded-md bg-white/10 px-3 py-1 text-xs font-medium text-white/80 hover:bg-white/20'>
                                <Upload className='h-3 w-3' /> 浏览...
                            </span>
                        </Label>
                        <Input
                            id='reference-image-files-input'
                            type='file'
                            accept='image/png, image/jpeg, image/webp'
                            multiple
                            onChange={handleReferenceImageFileChange}
                            disabled={isLoading || referenceImageFiles.length >= MAX_REFERENCE_IMAGES}
                            className='sr-only'
                        />
                        <p className='text-xs text-white/45'>
                            上传后会使用图片编辑接口，把这些图片作为参考图与提示词一起提交。
                        </p>
                        {referenceImagePreviewUrls.length > 0 && (
                            <div className='flex space-x-2 overflow-x-auto pt-2'>
                                {referenceImagePreviewUrls.map((url, index) => (
                                    <div key={`${url}-${index}`} className='relative shrink-0'>
                                        <Image
                                            src={url}
                                            alt={`参考图预览 ${index + 1}`}
                                            width={80}
                                            height={80}
                                            className='h-20 w-20 rounded border border-white/10 object-cover'
                                            unoptimized
                                        />
                                        <Button
                                            type='button'
                                            variant='destructive'
                                            size='icon'
                                            className='absolute top-0 right-0 h-5 w-5 translate-x-1/3 -translate-y-1/3 transform rounded-full bg-red-600 p-0.5 text-white hover:bg-red-700'
                                            onClick={() => handleRemoveReferenceImage(index)}
                                            aria-label={`移除参考图 ${index + 1}`}>
                                            <X className='h-3 w-3' />
                                        </Button>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    <div className='space-y-2'>
                        <Label htmlFor='n-slider' className='text-white'>
                            图片数量：{n[0]}
                        </Label>
                        <Slider
                            id='n-slider'
                            min={1}
                            max={10}
                            step={1}
                            value={n}
                            onValueChange={setN}
                            disabled={isLoading}
                            className='mt-3 [&>button]:border-black [&>button]:bg-white [&>button]:ring-offset-black [&>span:first-child]:h-1 [&>span:first-child>span]:bg-white'
                        />
                    </div>

                    <div className='space-y-3'>
                        <Label className='block text-white'>尺寸</Label>
                        <RadioGroup
                            value={size}
                            onValueChange={(value) => setSize(value as GenerationFormData['size'])}
                            disabled={isLoading}
                            className='flex flex-wrap gap-x-5 gap-y-3'>
                            <RadioItemWithIcon value='auto' id='size-auto' label='自动' Icon={Sparkles} />
                            {isGptImage2 && (
                                <RadioItemWithIcon value='custom' id='size-custom' label='自定义' Icon={SquareDashed} />
                            )}
                            <Tooltip>
                                <TooltipTrigger asChild>
                                    <div>
                                        <RadioItemWithIcon value='square' id='size-square' label='方图' Icon={Square} />
                                    </div>
                                </TooltipTrigger>
                                <TooltipContent>{getPresetTooltip('square', model)}</TooltipContent>
                            </Tooltip>
                            <Tooltip>
                                <TooltipTrigger asChild>
                                    <div>
                                        <RadioItemWithIcon
                                            value='landscape'
                                            id='size-landscape'
                                            label='横图'
                                            Icon={RectangleHorizontal}
                                        />
                                    </div>
                                </TooltipTrigger>
                                <TooltipContent>{getPresetTooltip('landscape', model)}</TooltipContent>
                            </Tooltip>
                            <Tooltip>
                                <TooltipTrigger asChild>
                                    <div>
                                        <RadioItemWithIcon
                                            value='portrait'
                                            id='size-portrait'
                                            label='竖图'
                                            Icon={RectangleVertical}
                                        />
                                    </div>
                                </TooltipTrigger>
                                <TooltipContent>{getPresetTooltip('portrait', model)}</TooltipContent>
                            </Tooltip>
                        </RadioGroup>
                        {isGptImage2 && size === 'custom' && (
                            <div className='space-y-2 rounded-md border border-white/10 bg-white/5 p-3'>
                                <div className='flex items-center gap-3'>
                                    <div className='flex-1 space-y-1'>
                                        <Label htmlFor='custom-width' className='text-xs text-white/70'>
                                            宽度（px）
                                        </Label>
                                        <Input
                                            id='custom-width'
                                            type='number'
                                            min={16}
                                            max={3840}
                                            step={16}
                                            value={customWidth}
                                            onChange={(e) => setCustomWidth(parseInt(e.target.value, 10) || 0)}
                                            disabled={isLoading}
                                            className='rounded-md border border-white/20 bg-black text-white focus:border-white/50 focus:ring-white/50'
                                        />
                                    </div>
                                    <span className='pt-5 text-white/60'>×</span>
                                    <div className='flex-1 space-y-1'>
                                        <Label htmlFor='custom-height' className='text-xs text-white/70'>
                                            高度（px）
                                        </Label>
                                        <Input
                                            id='custom-height'
                                            type='number'
                                            min={16}
                                            max={3840}
                                            step={16}
                                            value={customHeight}
                                            onChange={(e) => setCustomHeight(parseInt(e.target.value, 10) || 0)}
                                            disabled={isLoading}
                                            className='rounded-md border border-white/20 bg-black text-white focus:border-white/50 focus:ring-white/50'
                                        />
                                    </div>
                                </div>
                                <p className='text-xs text-white/50'>
                                    {(customWidth * customHeight).toLocaleString()} 像素（
                                    {(((customWidth * customHeight) / 8_294_400) * 100).toFixed(1)}% 上限）·{' '}
                                    {customWidth > 0 && customHeight > 0
                                        ? `${(Math.max(customWidth, customHeight) / Math.min(customWidth, customHeight)).toFixed(2)}:1 比例`
                                        : '—'}
                                </p>
                                {!customSizeValidation.valid && (
                                    <p className='text-xs text-red-400'>{customSizeValidation.reason}</p>
                                )}
                                <p className='text-xs text-white/40'>
                                    约束：边长需为 16 的倍数，最大边长 3840px，宽高比 ≤ 3:1，总像素需在 655,360 到
                                    8,294,400 之间。
                                </p>
                            </div>
                        )}
                    </div>

                    <div className='space-y-3'>
                        <Label className='block text-white'>质量</Label>
                        <RadioGroup
                            value={quality}
                            onValueChange={(value) => setQuality(value as GenerationFormData['quality'])}
                            disabled={isLoading}
                            className='flex flex-wrap gap-x-5 gap-y-3'>
                            <RadioItemWithIcon value='auto' id='quality-auto' label='自动' Icon={Sparkles} />
                            <RadioItemWithIcon value='low' id='quality-low' label='低' Icon={Tally1} />
                            <RadioItemWithIcon value='medium' id='quality-medium' label='中' Icon={Tally2} />
                            <RadioItemWithIcon value='high' id='quality-high' label='高' Icon={Tally3} />
                        </RadioGroup>
                    </div>

                    {!isGptImage2 && (
                        <div className='space-y-3'>
                            <Label className='block text-white'>背景</Label>
                            <RadioGroup
                                value={background}
                                onValueChange={(value) => setBackground(value as GenerationFormData['background'])}
                                disabled={isLoading}
                                className='flex flex-wrap gap-x-5 gap-y-3'>
                                <RadioItemWithIcon value='auto' id='bg-auto' label='自动' Icon={Sparkles} />
                                <RadioItemWithIcon value='opaque' id='bg-opaque' label='不透明' Icon={BrickWall} />
                                <RadioItemWithIcon value='transparent' id='bg-transparent' label='透明' Icon={Eraser} />
                            </RadioGroup>
                        </div>
                    )}

                    <div className='space-y-3'>
                        <Label className='block text-white'>输出格式</Label>
                        <RadioGroup
                            value={outputFormat}
                            onValueChange={(value) => setOutputFormat(value as GenerationFormData['output_format'])}
                            disabled={isLoading}
                            className='flex flex-wrap gap-x-5 gap-y-3'>
                            <RadioItemWithIcon value='png' id='format-png' label='PNG' Icon={FileImage} />
                            <RadioItemWithIcon value='jpeg' id='format-jpeg' label='JPEG' Icon={FileImage} />
                            <RadioItemWithIcon value='webp' id='format-webp' label='WebP' Icon={FileImage} />
                        </RadioGroup>
                    </div>

                    {showCompression && (
                        <div className='space-y-2 pt-2 transition-opacity duration-300'>
                            <Label htmlFor='compression-slider' className='text-white'>
                                压缩率：{compression[0]}%
                            </Label>
                            <Slider
                                id='compression-slider'
                                min={0}
                                max={100}
                                step={1}
                                value={compression}
                                onValueChange={setCompression}
                                disabled={isLoading}
                                className='mt-3 [&>button]:border-black [&>button]:bg-white [&>button]:ring-offset-black [&>span:first-child]:h-1 [&>span:first-child>span]:bg-white'
                            />
                        </div>
                    )}

                    <div className='space-y-3'>
                        <Label className='block text-white'>内容审核级别</Label>
                        <RadioGroup
                            value={moderation}
                            onValueChange={(value) => setModeration(value as GenerationFormData['moderation'])}
                            disabled={isLoading}
                            className='flex flex-wrap gap-x-5 gap-y-3'>
                            <RadioItemWithIcon value='auto' id='mod-auto' label='自动' Icon={ShieldCheck} />
                            <RadioItemWithIcon value='low' id='mod-low' label='低' Icon={ShieldAlert} />
                        </RadioGroup>
                    </div>
                </CardContent>
                <CardFooter className='border-t border-white/10 p-4'>
                    <Button
                        type='submit'
                        disabled={isLoading || !prompt || customSizeInvalid}
                        className='flex w-full items-center justify-center gap-2 rounded-md bg-white text-black hover:bg-white/90 disabled:bg-white/10 disabled:text-white/40'>
                        {isLoading && <Loader2 className='h-4 w-4 animate-spin' />}
                        {isLoading ? '生成中...' : '生成'}
                    </Button>
                </CardFooter>
            </form>
        </Card>
    );
}
