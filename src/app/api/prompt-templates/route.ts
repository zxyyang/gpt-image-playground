import {
    BUILT_IN_PROMPT_TEMPLATES,
    parseAnilReadmeTemplates,
    parseEvoLinkTemplates,
    parseYouMindReadmeTemplates,
    type PromptTemplate
} from '@/lib/prompt-templates';
import { NextRequest, NextResponse } from 'next/server';

const EVO_LINK_JSON_URL =
    'https://raw.githubusercontent.com/EvoLinkAI/awesome-gpt-image-2-prompts/main/gpt_image2_prompts.json';
const ANIL_README_URL = 'https://raw.githubusercontent.com/Anil-matcha/Awesome-GPT-Image-2-API-Prompts/main/README.md';
const YOUMIND_README_ZH_URL = 'https://raw.githubusercontent.com/YouMind-OpenLab/awesome-gpt-image-2/main/README_zh.md';

const CACHE_SECONDS = 60 * 60 * 6;

type PromptTemplateResponse = {
    updatedAt: string;
    sources: Array<{
        name: string;
        url: string;
        license: string;
    }>;
    templates: PromptTemplate[];
    warnings?: string[];
};

async function fetchText(url: string, refresh: boolean) {
    const response = await fetch(url, {
        cache: refresh ? 'no-store' : 'force-cache',
        next: refresh ? undefined : { revalidate: CACHE_SECONDS }
    });
    if (!response.ok) {
        throw new Error(`${response.status} ${response.statusText}`);
    }

    return response.text();
}

export async function GET(request: NextRequest) {
    const refresh = request.nextUrl.searchParams.get('refresh') === '1';
    const warnings: string[] = [];
    const remoteTemplates: PromptTemplate[] = [];

    try {
        const text = await fetchText(EVO_LINK_JSON_URL, refresh);
        const records = JSON.parse(text);
        if (Array.isArray(records)) {
            remoteTemplates.push(...parseEvoLinkTemplates(records, 18));
        }
    } catch (error) {
        warnings.push(`EvoLinkAI 模板更新失败：${error instanceof Error ? error.message : String(error)}`);
    }

    try {
        const readme = await fetchText(ANIL_README_URL, refresh);
        remoteTemplates.push(...parseAnilReadmeTemplates(readme, 18));
    } catch (error) {
        warnings.push(`Anil-matcha 模板更新失败：${error instanceof Error ? error.message : String(error)}`);
    }

    try {
        const readme = await fetchText(YOUMIND_README_ZH_URL, refresh);
        remoteTemplates.push(...parseYouMindReadmeTemplates(readme, 40));
    } catch (error) {
        warnings.push(`YouMind 模板更新失败：${error instanceof Error ? error.message : String(error)}`);
    }

    const templates = [...BUILT_IN_PROMPT_TEMPLATES, ...remoteTemplates];
    const body: PromptTemplateResponse = {
        updatedAt: new Date().toISOString(),
        sources: [
            {
                name: 'EvoLinkAI/awesome-gpt-image-2-prompts',
                url: 'https://github.com/EvoLinkAI/awesome-gpt-image-2-prompts',
                license: 'Apache-2.0'
            },
            {
                name: 'Anil-matcha/Awesome-GPT-Image-2-API-Prompts',
                url: 'https://github.com/Anil-matcha/Awesome-GPT-Image-2-API-Prompts',
                license: 'MIT'
            },
            {
                name: 'YouMind-OpenLab/awesome-gpt-image-2',
                url: 'https://github.com/YouMind-OpenLab/awesome-gpt-image-2',
                license: 'CC BY 4.0'
            }
        ],
        templates,
        ...(warnings.length ? { warnings } : {})
    };

    return NextResponse.json(body, {
        headers: {
            'Cache-Control': refresh ? 'no-store' : `s-maxage=${CACHE_SECONDS}, stale-while-revalidate=${CACHE_SECONDS}`
        }
    });
}
