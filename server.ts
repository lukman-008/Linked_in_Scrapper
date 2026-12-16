import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  GeminiQuotaError,
  discoverPublicLinkedInContent,
  hasGeminiApiKey,
  parseRawHtmlOrTextWithGemini,
  recoverUrlViaSearchGrounding,
} from './server/lib/geminiClient.ts';
import {
  scrapeCompanyPosts,
  scrapePublicJobs,
  scrapePublicLinkedInUrl,
  searchPublicLinkedInDirect,
  validateLinkedInUrl,
} from './server/lib/linkedinParser.ts';
import type { LinkedInRecordType } from './src/types/scraper.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const ALLOWED_TYPES = new Set<string>([
  'all',
  'post',
  'article',
  'profile',
  'company',
  'job',
  'other',
]);

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/extract-url', async (req, res) => {
    try {
      const { url, autoFallback } = req.body ?? {};
      if (typeof url !== 'string' || !url.trim()) {
        return res.status(400).json({ error: 'Please provide a valid LinkedIn URL.' });
      }

      const validation = validateLinkedInUrl(url);
      if (!validation.valid || !validation.normalizedUrl) {
        return res.status(400).json({ error: validation.error || 'Invalid LinkedIn URL.' });
      }

      let record = await scrapePublicLinkedInUrl(validation.normalizedUrl);

      if (
        autoFallback &&
        (record.status === 'authwalled' || record.status === 'rate_limited') &&
        hasGeminiApiKey()
      ) {
        try {
          const recovered = await recoverUrlViaSearchGrounding(record.url);
          if (recovered.content && recovered.content.length > 20) {
            record = {
              ...recovered,
              httpStatus: record.httpStatus,
              extractionNotes: `Direct fetch encountered HTTP ${record.httpStatus ?? 'gate'}; recovered via public Google Search index without login.`,
            };
          }
        } catch {
          // Keep the original authwalled diagnostic record if fallback fails
        }
      }

      return res.json({ record });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to extract LinkedIn URL.';
      return res.status(502).json({ error: message });
    }
  });

  app.post('/api/recover-url', async (req, res) => {
    try {
      const { url } = req.body ?? {};
      if (typeof url !== 'string' || !url.trim()) {
        return res.status(400).json({ error: 'Please provide a LinkedIn URL.' });
      }
      const validation = validateLinkedInUrl(url);
      if (!validation.valid || !validation.normalizedUrl) {
        return res.status(400).json({ error: validation.error || 'Invalid LinkedIn URL.' });
      }

      const record = await recoverUrlViaSearchGrounding(validation.normalizedUrl);
      return res.json({ record });
    } catch (error) {
      const status = error instanceof GeminiQuotaError ? error.statusCode : 502;
      const message =
        error instanceof Error ? error.message : 'Search recovery failed.';
      return res.status(status).json({ error: message });
    }
  });

  app.post('/api/discover', async (req, res) => {
    try {
      const { query, targetType, useAiSearch, extraCompanies } = req.body ?? {};
      if (typeof query !== 'string' || !query.trim()) {
        return res.status(400).json({ error: 'Search query is required.' });
      }
      if (query.trim().length > 300) {
        return res.status(400).json({ error: 'Search query must be under 300 characters.' });
      }

      const normalizedType: LinkedInRecordType | 'all' =
        typeof targetType === 'string' && ALLOWED_TYPES.has(targetType)
          ? (targetType as LinkedInRecordType | 'all')
          : 'all';

      const trimmedQuery = query.trim();
      const extraCompanyList: string[] = Array.isArray(extraCompanies)
        ? extraCompanies.filter((c): c is string => typeof c === 'string')
        : typeof extraCompanies === 'string'
          ? extraCompanies
              .split(/[,\n]+/)
              .map((s) => s.trim())
              .filter(Boolean)
          : [];

      let aiFallbackNote = '';
      if (useAiSearch) {
        if (!hasGeminiApiKey()) {
          aiFallbackNote =
            'Web Search Index skipped (no Gemini API key configured); showing direct public company feeds instead. ';
        } else {
          try {
            const aiResult = await discoverPublicLinkedInContent({
              query: trimmedQuery,
              targetType: normalizedType,
            });
            if (aiResult.records.length > 0) {
              return res.json(aiResult);
            }
            aiFallbackNote =
              'Web Search Index returned no records; showing direct public company feeds instead. ';
          } catch (aiErr) {
            aiFallbackNote =
              aiErr instanceof Error && aiErr.message.includes('quota')
                ? 'Web Search Index is rate-limited on this API key; showing direct public company feeds instead. '
                : 'Web Search Index unavailable; showing direct public company feeds instead. ';
          }
        }
      }

      const directResult = await searchPublicLinkedInDirect(
        trimmedQuery,
        normalizedType,
        extraCompanyList
      );

      const scanSummary =
        normalizedType === 'job'
          ? `Found ${directResult.jobsCount} public job listing(s) for "${trimmedQuery}".`
          : `Matched ${directResult.records.length} record(s) across ${directResult.feedsScanned} public company feeds (${directResult.totalPostsScanned} recent posts scanned)${directResult.jobsCount ? ` + ${directResult.jobsCount} public job listing(s)` : ''}.`;

      return res.json({
        query: trimmedQuery,
        targetType: normalizedType,
        records: directResult.records,
        citations: directResult.records.map((r) => ({ url: r.url, title: r.title })),
        overview: `${aiFallbackNote}${scanSummary}`,
      });
    } catch (error) {
      const status = error instanceof GeminiQuotaError ? error.statusCode : 502;
      const message =
        error instanceof Error ? error.message : 'Public search discovery failed.';
      return res.status(status).json({ error: message });
    }
  });

  app.post('/api/company-posts', async (req, res) => {
    try {
      const { company, keyword } = req.body ?? {};
      if (typeof company !== 'string' || !company.trim()) {
        return res
          .status(400)
          .json({ error: 'Please enter a company handle or LinkedIn company URL.' });
      }
      const result = await scrapeCompanyPosts(
        company,
        typeof keyword === 'string' ? keyword : ''
      );
      return res.json(result);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to extract company posts.';
      const status =
        message.includes('permitted') || message.includes('Invalid') ? 400 : 502;
      return res.status(status).json({ error: message });
    }
  });

  app.post('/api/jobs', async (req, res) => {
    try {
      const { keywords, location } = req.body ?? {};
      if (typeof keywords !== 'string' || !keywords.trim()) {
        return res.status(400).json({ error: 'Job search keywords are required.' });
      }
      const jobs = await scrapePublicJobs(
        keywords,
        typeof location === 'string' ? location : ''
      );
      return res.json({ jobs });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to search public jobs.';
      return res.status(502).json({ error: message });
    }
  });

  app.post('/api/parse-html', async (req, res) => {
    try {
      const { rawInput, sourceUrl } = req.body ?? {};
      if (typeof rawInput !== 'string' || !rawInput.trim()) {
        return res.status(400).json({ error: 'Paste HTML or text content to parse.' });
      }
      if (rawInput.length > 1_500_000) {
        return res
          .status(400)
          .json({ error: 'Input exceeds 1.5 MB limit. Paste a smaller section.' });
      }

      let validSourceUrl: string | undefined;
      if (typeof sourceUrl === 'string' && sourceUrl.trim()) {
        const validation = validateLinkedInUrl(sourceUrl);
        if (!validation.valid) {
          return res.status(400).json({ error: validation.error });
        }
        validSourceUrl = validation.normalizedUrl;
      }

      const parsed = await parseRawHtmlOrTextWithGemini(rawInput, validSourceUrl);
      return res.json(parsed);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to parse pasted content.';
      return res.status(502).json({ error: message });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Production build not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
