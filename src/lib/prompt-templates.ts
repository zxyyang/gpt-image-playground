export type PromptTemplate = {
    id: string;
    title: string;
    category: string;
    prompt: string;
    source: '内置' | 'EvoLinkAI' | 'Anil-matcha' | 'YouMind';
    sourceUrl?: string;
    author?: string;
};

export const BUILT_IN_PROMPT_TEMPLATES: PromptTemplate[] = [
    {
        id: 'builtin-product-poster',
        title: '产品广告海报',
        category: '商业海报',
        source: '内置',
        prompt: '为【产品名称】生成一张高质感商业广告海报。画面主体清晰，占据视觉中心；背景干净、有层次，使用符合产品气质的灯光和配色。加入少量可读中文标题、核心卖点标签和活动信息，排版像真实品牌广告，不要拥挤。风格：高级、现代、可直接用于社交媒体投放，9:16 竖版。'
    },
    {
        id: 'builtin-science-card',
        title: '科普百科卡',
        category: '信息图',
        source: '内置',
        prompt: '请围绕【主题】生成一张高质量竖版科普百科信息图。包含清晰主视觉、局部细节放大、模块化知识分区、标题层级、要点总结和可视化评分。浅色干净背景，柔和配色，圆角信息框，信息密度高但不拥挤，整体像可收藏的现代百科卡片。'
    },
    {
        id: 'builtin-city-travel',
        title: '城市旅行海报',
        category: '旅行插画',
        source: '内置',
        prompt: '生成一张【城市/地点】旅行主题海报。融合当地标志性建筑、自然景观、街道细节和地域文化元素。构图有明确前景、中景、远景，色彩明快但高级，带轻微复古旅行海报质感。画面底部加入清晰中文标题和一句短标语，整体适合文旅宣传，9:16。'
    },
    {
        id: 'builtin-ui-showcase',
        title: 'App UI 展示图',
        category: 'UI Mockup',
        source: '内置',
        prompt: '为【App/产品名称】生成一张高保真的 App UI 展示图。包含 3 到 5 个核心界面，展示在现代手机设备上；界面信息真实、层级清楚、组件细节完整。背景为简洁工作台或渐变环境，突出产品体验而不是装饰。整体像专业产品发布图，文字清晰可读。'
    },
    {
        id: 'builtin-character-sheet',
        title: '角色设定表',
        category: '角色设计',
        source: '内置',
        prompt: '为【角色名称/设定】生成一张完整角色设定表。包含正面、侧面、背面视图，3 个表情特写，关键道具/服装细节拆解，配色板和简短角色说明。画风统一，比例准确，排版整洁，像动画或游戏制作团队使用的正式 character sheet。'
    },
    {
        id: 'builtin-photo-editorial',
        title: '杂志感人像摄影',
        category: '摄影人像',
        source: '内置',
        prompt: '生成一张杂志编辑风格人像摄影：【人物描述】。使用真实摄影语言：自然皮肤纹理、精确布光、浅景深、胶片颗粒、服装质感和环境氛围。避免塑料感和过度磨皮。构图高级，情绪克制，适合时尚杂志内页。'
    }
];

export function normalizeTemplatePrompt(prompt: string): string {
    return prompt
        .replace(/\r/g, '')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

export function parseAnilReadmeTemplates(markdown: string, maxItems = 24): PromptTemplate[] {
    const templates: PromptTemplate[] = [];
    const blockPattern =
        /###\s+(.+?)\n[\s\S]*?\*\*Prompt:\*\*\s*```(?:\w+)?\n([\s\S]*?)```[\s\S]*?\*\*Source:\*\*\s*\[([^\]]+)\]\(([^)]+)\)/g;
    let match: RegExpExecArray | null;

    while ((match = blockPattern.exec(markdown)) && templates.length < maxItems) {
        const [, rawTitle, rawPrompt, rawAuthor, sourceUrl] = match;
        const prompt = normalizeTemplatePrompt(rawPrompt);
        if (prompt.length < 30) continue;
        templates.push({
            id: `anil-${templates.length + 1}`,
            title: rawTitle.trim(),
            category: '远程精选',
            prompt,
            source: 'Anil-matcha',
            sourceUrl,
            author: rawAuthor.replace(/^@/, '').trim()
        });
    }

    return templates;
}

export function parseYouMindReadmeTemplates(markdown: string, maxItems = 40): PromptTemplate[] {
    const templates: PromptTemplate[] = [];
    const seenIds = new Set<string>();
    const blockPattern =
        /###\s+No\.\s*(\d+):\s*(.+?)\n[\s\S]*?####\s+📝\s*提示词\s*```(?:\w+)?\n([\s\S]*?)```[\s\S]*?(?:\*\*作者:\*\*\s*\[([^\]]+)\]\(([^)]+)\)|\*\*作者:\*\*\s*([^\n]+))?/g;
    let match: RegExpExecArray | null;

    while ((match = blockPattern.exec(markdown)) && templates.length < maxItems) {
        const [, rawNumber, rawTitle, rawPrompt, linkedAuthor, linkedAuthorUrl, plainAuthor] = match;
        const id = `youmind-${rawNumber}`;
        if (seenIds.has(id)) continue;

        const prompt = normalizeTemplatePrompt(rawPrompt);
        if (prompt.length < 30) continue;
        seenIds.add(id);

        templates.push({
            id,
            title: rawTitle.trim(),
            category: 'YouMind 精选',
            prompt,
            source: 'YouMind',
            sourceUrl: `https://github.com/YouMind-OpenLab/awesome-gpt-image-2#no-${rawNumber}`,
            author: (linkedAuthor || plainAuthor || '').replace(/^@/, '').trim() || undefined
        });

        if (linkedAuthorUrl) {
            templates[templates.length - 1].sourceUrl = linkedAuthorUrl;
        }
    }

    return templates;
}

type EvoLinkPromptRecord = {
    id?: string;
    url?: string;
    author?: string;
    lang?: string;
    text?: string;
    likeCount?: number;
};

export function parseEvoLinkTemplates(records: EvoLinkPromptRecord[], maxItems = 24): PromptTemplate[] {
    return records
        .filter((record) => typeof record.text === 'string' && record.text.trim().length >= 30)
        .sort((a, b) => (b.likeCount || 0) - (a.likeCount || 0))
        .slice(0, maxItems)
        .map((record, index) => {
            const prompt = normalizeTemplatePrompt(record.text || '');
            const title = prompt.split('\n')[0].slice(0, 36) || `EvoLink 模板 ${index + 1}`;
            return {
                id: `evolink-${record.id || index + 1}`,
                title,
                category: record.lang === 'zh' ? '中文精选' : '远程精选',
                prompt,
                source: 'EvoLinkAI',
                sourceUrl: record.url,
                author: record.author
            };
        });
}
