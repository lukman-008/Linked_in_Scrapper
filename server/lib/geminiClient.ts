import { GoogleGenAI } from '@google/genai';
import crypto from 'node:crypto';
import type {
  DiscoverResponse,
  LinkedInRecord,
  LinkedInRecordType,
} from '../../src/types/scraper.ts';
import {
  classifyLinkedInUrl,
  compactHtmlForAi,
  parseRawHtmlOrTextDeterministically,
} from './linkedinParser.ts';

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey: string | null = null;

export function resolveGeminiApiKey(): string | undefined {
  const key2 = process.env.GEMINI_API_KEY_2?.trim();
  if (key2) return key2;
  const key1 = process.env.GEMINI_API_KEY?.trim();
  return key1 || undefined;
}

export function hasGeminiApiKey(): boolean {
  return Boolean(resolveGeminiApiKey());
}

function getAiClient(): GoogleGenAI {
  const apiKey = resolveGeminiApiKey();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY_2 / GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable Search Grounding.'
    );
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedApiKey = apiKey;
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });
  }
  return cachedClient;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`${label}_TIMEOUT`)), ms)
    ),
  ]);
}

export class GeminiQuotaError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 429) {
    super(message);
    this.statusCode = statusCode;
  }
}

function mapGeminiError(err: unknown): never {
  const msg = err instanceof Error ? err.message : String(err);
  if (
    msg.includes('401') ||
    msg.includes('UNAUTHENTICATED') ||
    msg.includes('403') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('API_KEY_INVALID')
  ) {
    throw new GeminiQuotaError(
      'Gemini API key is missing, expired, or unauthorized (401/403). Please set a valid Gemini API key in Settings > Secrets (or in .env if running locally).',
      401
    );
  }
  if (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.toLowerCase().includes('quota') ||
    msg.includes('_TIMEOUT') ||
    msg.includes('TypeError: unusable') ||
    msg.includes('Unexpected HTTP client error')
  ) {
    throw new GeminiQuotaError(
      'Search Grounding is currently rate-limited or unavailable on this API key. Check your Gemini API quota/billing, or use Company Posts, Public Jobs, URL Extractor, and HTML Parser which work directly without Search Grounding.',
      429
    );
  }
  throw err instanceof Error ? err : new Error(msg);
}

const RECORD_ARRAY_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      url: { type: 'string' },
      title: { type: 'string' },
      authorName: { type: 'string' },
      authorHeadline: { type: 'string' },
      publishedAt: { type: 'string' },
      content: { type: 'string' },
      summary: { type: 'string' },
      recordType: {
        type: 'string',
        enum: ['post', 'article', 'profile', 'company', 'job', 'other'],
      },
      hashtags: { type: 'array', items: { type: 'string' } },
      externalLinks: { type: 'array', items: { type: 'string' } },
      companyName: { type: 'string' },
      location: { type: 'string' },
      likesCount: { type: 'number' },
      commentsCount: { type: 'number' },
      repostsCount: { type: 'number' },
    },
    required: ['title', 'authorName', 'content', 'recordType'],
  },
};

type InteractionStepLike = {
  type?: string;
  content?: Array<{
    type?: string;
    annotations?: Array<{
      type?: string;
      url?: string;
      title?: string;
    }>;
  }>;
};

function extractGroundedCitations(interaction: {
  steps?: InteractionStepLike[];
}): Array<{ url: string; title?: string }> {
  const byUrl = new Map<string, { url: string; title?: string }>();
  for (const step of interaction.steps ?? []) {
    if (step.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann.type === 'url_citation' && ann.url && !byUrl.has(ann.url)) {
              byUrl.set(ann.url, { url: ann.url, title: ann.title });
            }
          }
        }
      }
    }
  }
  return Array.from(byUrl.values());
}

function parseStructuredSearchBlocks(
  rawText: string,
  defaultType: LinkedInRecordType | 'all',
  citations: Array<{ url: string; title?: string }>
): LinkedInRecord[] {
  const now = new Date().toISOString();
  const blocks = rawText
    .split(/\n-{3,}\n/)
    .map((b) => b.trim())
    .filter(Boolean);

  const records: LinkedInRecord[] = [];
  const seenUrls = new Set<string>();

  for (const block of blocks) {
    const getField = (name: string): string => {
      const match = block.match(
        new RegExp(`^${name}:\\s*(.+?)(?=\\n[A-Z]+:|$)`, 'ims')
      );
      return match ? match[1].trim() : '';
    };

    const url = getField('URL').replace(/^<|>$/g, '').trim();
    const title = getField('TITLE');
    const authorName = getField('AUTHOR');
    const typeRaw = getField('TYPE').toLowerCase();
    const publishedAt = getField('DATE');
    const summary = getField('SUMMARY');
    const hashtagsRaw = getField('HASHTAGS');

    if (!title && !summary && !url) continue;
    if (url && seenUrls.has(url)) continue;
    if (url) seenUrls.add(url);

    const validUrl = url.startsWith('http')
      ? url
      : citations.find((c) => c.url.includes('linkedin.com'))?.url ||
        'https://www.linkedin.com';

    const recordType: LinkedInRecordType =
      typeRaw === 'post' ||
      typeRaw === 'article' ||
      typeRaw === 'profile' ||
      typeRaw === 'company' ||
      typeRaw === 'job'
        ? typeRaw
        : validUrl.startsWith('http')
          ? classifyLinkedInUrl(validUrl)
          : defaultType === 'all'
            ? 'other'
            : defaultType;

    const hashtags =
      hashtagsRaw && hashtagsRaw.toLowerCase() !== 'none'
        ? hashtagsRaw
            .split(/[\s,]+/)
            .map((t) => t.trim().toLowerCase())
            .filter((t) => t.startsWith('#') && t.length > 1)
        : [];

    records.push({
      id: crypto.randomUUID(),
      url: validUrl,
      recordType,
      source: 'search_grounding',
      status: 'extracted',
      title: title || 'LinkedIn Result',
      authorName: authorName || 'Public LinkedIn Source',
      publishedAt:
        publishedAt && publishedAt.toLowerCase() !== 'unknown'
          ? publishedAt
          : undefined,
      content: summary || block,
      summary: summary || undefined,
      hashtags,
      externalLinks: [],
      extractionNotes: 'Discovered via public search index without LinkedIn login.',
      extractedAt: now,
    });
  }

  for (const cite of citations) {
    if (cite.url.includes('linkedin.com') && !seenUrls.has(cite.url)) {
      seenUrls.add(cite.url);
      records.push({
        id: crypto.randomUUID(),
        url: cite.url,
        recordType: classifyLinkedInUrl(cite.url),
        source: 'search_grounding',
        status: 'partial_metadata',
        title: cite.title || 'Indexed LinkedIn Page',
        authorName: 'LinkedIn Public Index',
        content: `Publicly indexed URL returned by search grounding. Click "Direct Fetch" to inspect OpenGraph/JSON-LD metadata.`,
        hashtags: [],
        externalLinks: [],
        extractionNotes: 'Grounded search citation.',
        extractedAt: now,
      });
    }
  }

  return records;
}

export async function discoverPublicLinkedInContent(params: {
  query: string;
  targetType: LinkedInRecordType | 'all';
}): Promise<DiscoverResponse> {
  const ai = getAiClient();
  const { query, targetType } = params;

  const siteScope =
    targetType === 'post'
      ? 'site:linkedin.com/posts OR site:linkedin.com/feed/update'
      : targetType === 'article'
        ? 'site:linkedin.com/pulse'
        : targetType === 'profile'
          ? 'site:linkedin.com/in'
          : targetType === 'company'
            ? 'site:linkedin.com/company'
            : targetType === 'job'
              ? 'site:linkedin.com/jobs'
              : 'site:linkedin.com';

  const searchPrompt = [
    `Search public LinkedIn pages for: "${query}" (${siteScope}).`,
    `List up to 6 real results from web search. Separate each result with "---" on its own line and use these exact labels:`,
    `URL: <exact linkedin.com URL>`,
    `TITLE: <title or headline>`,
    `AUTHOR: <author or organization name>`,
    `TYPE: <post | article | profile | company | job>`,
    `DATE: <date or unknown>`,
    `SUMMARY: <concise 2-3 sentence summary>`,
    `HASHTAGS: <#tag1 #tag2 or none>`,
  ].join('\n');

  try {
    const searchInteraction = await withTimeout(
      ai.interactions.create(
        {
          model: 'gemini-4-hydrogen',
          input: searchPrompt,
          tools: [{ type: 'google_search' }],
          generation_config: { thinking_level: 'low' },
          store: false,
        },
        { retries: { strategy: 'none' } }
      ),
      10000,
      'SEARCH_GROUNDING'
    );

    const rawSearchText = searchInteraction.output_text?.trim() || '';
    const citations = extractGroundedCitations(searchInteraction);
    const records = parseStructuredSearchBlocks(rawSearchText, targetType, citations);

    return {
      query,
      targetType,
      records,
      citations,
      overview: rawSearchText,
    };
  } catch (err) {
    mapGeminiError(err);
  }
}

export async function recoverUrlViaSearchGrounding(
  url: string
): Promise<LinkedInRecord> {
  const ai = getAiClient();

  try {
    const interaction = await withTimeout(
      ai.interactions.create(
        {
          model: 'gemini-4-hydrogen',
          input: [
            `Look up publicly indexed details for this LinkedIn URL: ${url}.`,
            `Respond with these exact labels:`,
            `TITLE: <title or headline>`,
            `AUTHOR: <author or company>`,
            `DATE: <date or unknown>`,
            `SUMMARY: <factual summary of the post, article, or page from search results>`,
          ].join('\n'),
          tools: [{ type: 'google_search' }],
          generation_config: { thinking_level: 'low' },
          store: false,
        },
        { retries: { strategy: 'none' } }
      ),
      9000,
      'RECOVER_URL'
    );

    const text = interaction.output_text?.trim() || '';
    const citations = extractGroundedCitations(interaction);
    const parsed = parseStructuredSearchBlocks(text, classifyLinkedInUrl(url), citations);
    const primary = parsed[0];

    return {
      id: crypto.randomUUID(),
      url,
      recordType: classifyLinkedInUrl(url),
      source: 'search_grounding',
      status: text ? 'extracted' : 'partial_metadata',
      title: primary?.title || citations[0]?.title || 'Recovered LinkedIn Record',
      authorName: primary?.authorName || 'Public Index',
      publishedAt: primary?.publishedAt,
      content: primary?.content || text || 'No indexed snippet found for this URL.',
      summary: primary?.summary,
      hashtags: primary?.hashtags ?? [],
      externalLinks: [],
      extractionNotes:
        'Recovered via public Google Search index (no LinkedIn authentication used).',
      extractedAt: new Date().toISOString(),
    };
  } catch (err) {
    mapGeminiError(err);
  }
}

export async function parseRawHtmlOrTextWithGemini(
  rawInput: string,
  fallbackUrl?: string
): Promise<{
  detectedFormat: 'html' | 'text';
  records: LinkedInRecord[];
}> {
  if (!hasGeminiApiKey()) {
    return parseRawHtmlOrTextDeterministically(rawInput, fallbackUrl);
  }

  try {
    const ai = getAiClient();
    const { detectedFormat, cleanedText } = compactHtmlForAi(rawInput);

    const interaction = await withTimeout(
      ai.interactions.create(
        {
          model: 'gemini-3.5-flash-lite',
          system_instruction:
            'Extract every LinkedIn post, article, profile, company, or job entry found in the provided HTML or text into structured records. Never fabricate engagement numbers or URLs.',
          input: `Extract all LinkedIn items from this ${detectedFormat.toUpperCase()}:\n\n${cleanedText}`,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: RECORD_ARRAY_SCHEMA,
          },
          store: false,
        },
        { retries: { strategy: 'none' } }
      ),
      6000,
      'PARSE_HTML'
    );

    let items: Array<Record<string, unknown>> = [];
    try {
      items = JSON.parse(interaction.output_text?.trim() || '[]');
    } catch {
      items = [];
    }

    const now = new Date().toISOString();
    const records: LinkedInRecord[] = items.map((item) => {
      const url =
        (typeof item.url === 'string' && item.url.startsWith('http') ? item.url : '') ||
        fallbackUrl ||
        'https://www.linkedin.com';

      return {
        id: crypto.randomUUID(),
        url,
        recordType:
          (item.recordType as LinkedInRecordType) || classifyLinkedInUrl(url),
        source: 'html_parser',
        status: 'extracted',
        title: String(item.title || 'Parsed LinkedIn Entry'),
        authorName: String(item.authorName || 'Unknown Author'),
        authorHeadline: item.authorHeadline ? String(item.authorHeadline) : undefined,
        publishedAt: item.publishedAt ? String(item.publishedAt) : undefined,
        content: String(item.content || ''),
        summary: item.summary ? String(item.summary) : undefined,
        hashtags: Array.isArray(item.hashtags)
          ? item.hashtags.map((h) => String(h).toLowerCase())
          : [],
        externalLinks: Array.isArray(item.externalLinks)
          ? item.externalLinks.map(String)
          : [],
        companyName: item.companyName ? String(item.companyName) : undefined,
        location: item.location ? String(item.location) : undefined,
        likesCount: typeof item.likesCount === 'number' ? item.likesCount : null,
        commentsCount: typeof item.commentsCount === 'number' ? item.commentsCount : null,
        repostsCount: typeof item.repostsCount === 'number' ? item.repostsCount : null,
        extractionNotes: `Parsed from pasted ${detectedFormat.toUpperCase()} content.`,
        extractedAt: now,
      };
    });

    return { detectedFormat, records };
  } catch {
    // Gracefully fall back to deterministic cheerio/text parsing if Gemini hits 429 quota
    return parseRawHtmlOrTextDeterministically(rawInput, fallbackUrl);
  }
}
