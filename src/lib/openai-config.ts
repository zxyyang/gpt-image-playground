import OpenAI from 'openai';
import fs from 'fs';
import path from 'path';

type ServerConfig = {
    openaiApiBaseUrl?: string;
    OPENAI_API_BASE_URL?: string;
};

const DEFAULT_OPENAI_API_BASE_URL = 'https://api.openai.com/v1';
const SERVER_CONFIG_PATH = path.join(process.cwd(), 'server-config.json');
const IMAGE_REQUEST_TIMEOUT_MS = Number(process.env.OPENAI_IMAGE_TIMEOUT_MS || 30 * 60 * 1000);
const IMAGE_REQUEST_MAX_RETRIES = Number(process.env.OPENAI_IMAGE_MAX_RETRIES || 2);

function readBaseUrlFromConfigFile() {
    try {
        if (!fs.existsSync(SERVER_CONFIG_PATH)) {
            return null;
        }

        const config = JSON.parse(fs.readFileSync(SERVER_CONFIG_PATH, 'utf8')) as ServerConfig;
        return (config.openaiApiBaseUrl || config.OPENAI_API_BASE_URL || '').trim() || null;
    } catch (error) {
        console.warn('读取 server-config.json 失败，将使用默认接口地址。', error);
        return null;
    }
}

export const OPENAI_API_BASE_URL =
    process.env.OPENAI_API_BASE_URL?.trim() || readBaseUrlFromConfigFile() || DEFAULT_OPENAI_API_BASE_URL;

export function createOpenAIClient(apiKey: string) {
    return new OpenAI({
        apiKey,
        baseURL: OPENAI_API_BASE_URL,
        timeout: IMAGE_REQUEST_TIMEOUT_MS,
        maxRetries: IMAGE_REQUEST_MAX_RETRIES
    });
}
