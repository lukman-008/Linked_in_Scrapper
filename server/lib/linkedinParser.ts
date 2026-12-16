import * as cheerio from 'cheerio';
import crypto from 'node:crypto';
import type {
  ExtractionStatus,
  LinkedInRecord,
  LinkedInRecordType,
} from '../../src/types/scraper.ts';

const MAX_HTML_BYTES = 2 * 1024 * 1024; // 2 MB cap
const FETCH_TIMEOUT_MS = 12000;
const MAX_REDIRECTS = 3;

export function classifyLinkedInUrl(rawUrl: string): LinkedInRecordType {
  try {
    const pathname = new URL(rawUrl).pathname.toLowerCase();
    if (pathname.includes('/posts/') || pathname.includes('/feed/update/')) {
      return 'post';
    }
    if (pathname.includes('/pulse/')) {
      return 'article';
    }
    if (pathname.startsWith('/in/')) {
      return 'profile';
    }
    if (pathname.startsWith('/company/') || pathname.startsWith('/school/')) {
      return 'company';
    }
    if (pathname.startsWith('/jobs/')) {
      return 'job';
    }
    return 'other';
  } catch {
    return 'other';
  }
}

export function validateLinkedInUrl(input: string): {
  valid: boolean;
  normalizedUrl?: string;
  error?: string;
} {
  const trimmed = input.trim();
  if (!trimmed) {
    return { valid: false, error: 'URL is required.' };
  }

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { valid: false, error: 'Invalid URL format.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, error: 'Only HTTP/HTTPS URLs are supported.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: 'URLs containing credentials are not allowed.' };
  }

  const host = parsed.hostname.toLowerCase();
  const isLinkedInHost =
    host === 'linkedin.com' ||
    (host.endsWith('.linkedin.com') && !host.includes('..'));

  if (!isLinkedInHost) {
    return {
      valid: false,
      error: 'Only public linkedin.com URLs are permitted.',
    };
  }

  // Upgrade to HTTPS for consistent public fetches
  parsed.protocol = 'https:';
  // Strip tracking query noise like trk, originalSubdomain while preserving useful params (like currentJobId)
  const cleanParams = new URLSearchParams();
  for (const [key, value] of parsed.searchParams.entries()) {
    if (!key.startsWith('utm_') && key !== 'trk' && key !== 'trkInfo') {
      cleanParams.set(key, value);
    }
  }
  parsed.search = cleanParams.toString();

  return { valid: true, normalizedUrl: parsed.toString() };
}

function extractHashtags(text: string): string[] {
  const matches = text.match(/#[a-zA-Z0-9_]{2,60}/g) ?? [];
  return Array.from(new Set(matches.map((tag) => tag.toLowerCase())));
}

function isAuthwallLocation(urlStr: string): boolean {
  const lower = urlStr.toLowerCase();
  return (
    lower.includes('/authwall') ||
    lower.includes('/uas/login') ||
    lower.includes('/checkpoint/') ||
    lower.includes('/login?')
  );
}

async function fetchWithSafeRedirects(startUrl: string): Promise<{
  finalUrl: string;
  status: number;
  html: string;
  redirectedToAuthwall: boolean;
}> {
  let currentUrl = startUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const check = validateLinkedInUrl(currentUrl);
    if (!check.valid || !check.normalizedUrl) {
      throw new Error(check.error || 'Redirect blocked due to non-LinkedIn host.');
    }
    currentUrl = check.normalizedUrl;

    if (isAuthwallLocation(currentUrl)) {
      return {
        finalUrl: currentUrl,
        status: 302,
        html: '',
        redirectedToAuthwall: true,
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const response = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          Accept:
            'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          'Cache-Control': 'no-cache',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          return {
            finalUrl: currentUrl,
            status: response.status,
            html: '',
            redirectedToAuthwall: false,
          };
        }
        const resolved = new URL(location, currentUrl).toString();
        if (isAuthwallLocation(resolved)) {
          return {
            finalUrl: resolved,
            status: response.status,
            html: '',
            redirectedToAuthwall: true,
          };
        }
        currentUrl = resolved;
        continue;
      }

      const buffer = await response.arrayBuffer();
      const sliced =
        buffer.byteLength > MAX_HTML_BYTES
          ? buffer.slice(0, MAX_HTML_BYTES)
          : buffer;
      const html = new TextDecoder('utf-8', { fatal: false }).decode(sliced);

      return {
        finalUrl: currentUrl,
        status: response.status,
        html,
        redirectedToAuthwall: false,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Too many redirects while fetching LinkedIn URL.');
}

interface ParsedLdJson {
  title?: string;
  authorName?: string;
  authorUrl?: string;
  authorHeadline?: string;
  publishedAt?: string;
  content?: string;
  mediaUrl?: string;
  likesCount?: number | null;
  commentsCount?: number | null;
  repostsCount?: number | null;
  companyName?: string;
  location?: string;
}

function parseInteractionCount(stats: unknown, interactionName: string): number | null {
  if (!Array.isArray(stats)) return null;
  for (const item of stats) {
    if (typeof item !== 'object' || item === null) continue;
    const record = item as Record<string, unknown>;
    const typeVal = String(record.interactionType ?? record['@type'] ?? '').toLowerCase();
    if (typeVal.includes(interactionName.toLowerCase())) {
      const count = Number(record.userInteractionCount);
      if (Number.isFinite(count)) return count;
    }
  }
  return null;
}

function extractFromLdJson($: cheerio.CheerioAPI): ParsedLdJson {
  const result: ParsedLdJson = {};

  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).text().trim();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      const items = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.['@graph'])
          ? parsed['@graph']
          : [parsed];

      for (const item of items) {
        if (typeof item !== 'object' || item === null) continue;
        const type = String(item['@type'] ?? '').toLowerCase();

        if (
          type.includes('socialmediaposting') ||
          type.includes('article') ||
          type.includes('blogposting') ||
          type.includes('newsarticle')
        ) {
          result.title = result.title || item.headline || item.name;
          result.content =
            result.content || item.articleBody || item.text || item.description;
          result.publishedAt = result.publishedAt || item.datePublished;

          if (item.author) {
            const authorObj = Array.isArray(item.author)
              ? item.author[0]
              : item.author;
            if (typeof authorObj === 'object' && authorObj !== null) {
              result.authorName = result.authorName || authorObj.name;
              result.authorUrl = result.authorUrl || authorObj.url;
            } else if (typeof authorObj === 'string') {
              result.authorName = result.authorName || authorObj;
            }
          }

          if (item.image) {
            const img = Array.isArray(item.image) ? item.image[0] : item.image;
            result.mediaUrl =
              result.mediaUrl || (typeof img === 'string' ? img : img?.url);
          }

          result.likesCount =
            result.likesCount ??
            parseInteractionCount(item.interactionStatistic, 'LikeAction');
          result.commentsCount =
            result.commentsCount ??
            parseInteractionCount(item.interactionStatistic, 'CommentAction');
          result.repostsCount =
            result.repostsCount ??
            parseInteractionCount(item.interactionStatistic, 'ShareAction');
        } else if (type.includes('jobposting')) {
          result.title = result.title || item.title;
          result.content = result.content || item.description;
          result.publishedAt = result.publishedAt || item.datePosted;
          if (item.hiringOrganization?.name) {
            result.companyName = item.hiringOrganization.name;
            result.authorName = result.authorName || item.hiringOrganization.name;
          }
          const loc = item.jobLocation?.address;
          if (loc) {
            result.location = [loc.addressLocality, loc.addressRegion, loc.addressCountry]
              .filter(Boolean)
              .join(', ');
          }
        } else if (type.includes('person')) {
          result.authorName = result.authorName || item.name;
          result.authorHeadline = result.authorHeadline || item.jobTitle;
          result.content = result.content || item.description;
        } else if (type.includes('organization')) {
          result.companyName = result.companyName || item.name;
          result.authorName = result.authorName || item.name;
          result.content = result.content || item.description;
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });

  return result;
}

export function extractStructuredDataFromHtml(
  html: string,
  url: string,
  httpStatus = 200
): LinkedInRecord {
  const $ = cheerio.load(html);
  const recordType = classifyLinkedInUrl(url);
  const ld = extractFromLdJson($);

  const metaMap: Record<string, string> = {};
  $('meta').each((_, el) => {
    const key = $(el).attr('property') || $(el).attr('name');
    const val = $(el).attr('content');
    if (key && val) {
      metaMap[key] = val.trim();
    }
  });

  const pageTitle = $('title').first().text().trim();
  const ogTitle = metaMap['og:title'] || metaMap['twitter:title'] || '';
  const ogDesc =
    metaMap['og:description'] ||
    metaMap['description'] ||
    metaMap['twitter:description'] ||
    '';
  const ogImage = metaMap['og:image'] || metaMap['twitter:image'] || '';

  // Try extracting public post / article body from LinkedIn's SSR DOM selectors
  const bodySelectors = [
    '.attributed-text-segment-list__content',
    '.feed-shared-update-v2__description',
    '.show-more-less-html__markup',
    '.article-content__body',
    'article .core-section-container__content',
    'main article',
  ];

  let domBody = '';
  for (const selector of bodySelectors) {
    const matched = $(selector)
      .map((_, el) => $(el).text().trim())
      .get()
      .filter(Boolean);
    if (matched.length > 0) {
      domBody = matched.join('\n\n').replace(/\s+\n/g, '\n').trim();
      break;
    }
  }

  // Extract author name/headline from SSR DOM if missing from LD+JSON
  const domAuthor =
    $('[data-tracking-control-name="public_post_feed-actor-name"]')
      .first()
      .text()
      .trim() ||
    $('.base-main-card__title').first().text().trim() ||
    $('h1').first().text().trim();

  const domHeadline =
    $('.base-main-card__subtitle').first().text().trim() ||
    $('[data-tracking-control-name="public_post_feed-actor-headline"]')
      .first()
      .text()
      .trim();

  // Extract social counts from public DOM if available
  const likesText = $('[data-test-id="social-actions__reaction-count"]')
    .first()
    .text()
    .replace(/,/g, '')
    .trim();
  const commentsText = $('[data-test-id="social-actions__comments"]')
    .first()
    .text()
    .replace(/[^\d]/g, '')
    .trim();

  const likesCount =
    ld.likesCount ?? (likesText && /^\d+$/.test(likesText) ? Number(likesText) : null);
  const commentsCount =
    ld.commentsCount ??
    (commentsText && /^\d+$/.test(commentsText) ? Number(commentsText) : null);

  // Extract external links mentioned in the content
  const externalLinksSet = new Set<string>();
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href');
    if (!href) return;
    if (
      href.startsWith('https://') &&
      !href.includes('linkedin.com') &&
      !href.includes('licdn.com')
    ) {
      externalLinksSet.add(href);
    }
  });

  const bestContent =
    (ld.content && ld.content.length > ogDesc.length ? ld.content : '') ||
    (domBody && domBody.length > ogDesc.length ? domBody : '') ||
    ogDesc ||
    domBody ||
    ld.content ||
    '';

  const bestTitle =
    ld.title ||
    ogTitle ||
    pageTitle.replace(/\s*\|\s*LinkedIn\s*$/i, '').trim() ||
    'Untitled LinkedIn Record';

  const bestAuthor =
    ld.authorName ||
    metaMap['author'] ||
    domAuthor ||
    (ogTitle.includes(' on LinkedIn:')
      ? ogTitle.split(' on LinkedIn:')[0].trim()
      : 'Unknown Author');

  const isAuthWallPage =
    httpStatus === 999 ||
    httpStatus === 401 ||
    httpStatus === 403 ||
    /sign in|join linkedin|security verification|authwall/i.test(pageTitle);

  let status: ExtractionStatus = 'extracted';
  let extractionNotes: string | undefined;

  if (httpStatus === 429) {
    status = 'rate_limited';
    extractionNotes =
      'LinkedIn returned HTTP 429 (rate limited). Use Search Grounding fallback or HTML paste.';
  } else if (httpStatus >= 400 && httpStatus !== 999 && httpStatus !== 403) {
    status = 'error';
    extractionNotes = `LinkedIn returned HTTP ${httpStatus}. Verify that this URL exists and is publicly accessible.`;
  } else if (isAuthWallPage && !bestContent) {
    status = 'authwalled';
    extractionNotes =
      httpStatus === 999
        ? 'LinkedIn returned HTTP 999 (unauthenticated request gate). Use Search Grounding fallback to recover indexed content.'
        : 'This LinkedIn page is gated behind login. Use Search Grounding fallback or paste HTML directly.';
  } else if (!domBody && !ld.content && ogDesc) {
    status = 'partial_metadata';
    extractionNotes =
      'Extracted public OpenGraph metadata cleanly; full body or engagement counters were not exposed without login.';
  }

  return {
    id: crypto.randomUUID(),
    url,
    recordType,
    source: 'direct_fetch',
    status,
    title: bestTitle,
    authorName: bestAuthor,
    authorHeadline: ld.authorHeadline || domHeadline || undefined,
    authorUrl: ld.authorUrl,
    publishedAt:
      ld.publishedAt ||
      metaMap['article:published_time'] ||
      $('time').first().attr('datetime') ||
      undefined,
    content: bestContent,
    hashtags: extractHashtags(`${bestContent} ${ogTitle}`),
    externalLinks: Array.from(externalLinksSet).slice(0, 12),
    mediaUrl: ld.mediaUrl || ogImage || undefined,
    likesCount,
    commentsCount,
    repostsCount: ld.repostsCount ?? null,
    companyName: ld.companyName,
    location: ld.location,
    httpStatus,
    extractionNotes,
    extractedAt: new Date().toISOString(),
    rawMeta: Object.keys(metaMap).length > 0 ? metaMap : undefined,
  };
}

export async function scrapePublicLinkedInUrl(
  rawUrl: string
): Promise<LinkedInRecord> {
  const validation = validateLinkedInUrl(rawUrl);
  if (!validation.valid || !validation.normalizedUrl) {
    throw new Error(validation.error || 'Invalid LinkedIn URL.');
  }

  const targetUrl = validation.normalizedUrl;
  const recordType = classifyLinkedInUrl(targetUrl);

  const fetched = await fetchWithSafeRedirects(targetUrl);

  if (fetched.redirectedToAuthwall) {
    return {
      id: crypto.randomUUID(),
      url: targetUrl,
      recordType,
      source: 'direct_fetch',
      status: 'authwalled',
      title: 'Authwall Encountered',
      authorName: 'Unavailable without login',
      content: '',
      hashtags: [],
      externalLinks: [],
      httpStatus: fetched.status,
      extractionNotes:
        'LinkedIn redirected this URL to the login gate. Click "Recover via Search" to retrieve publicly indexed content without logging in.',
      extractedAt: new Date().toISOString(),
    };
  }

  if (fetched.status === 999 || fetched.status === 403 || fetched.status === 429) {
    const partial = fetched.html
      ? extractStructuredDataFromHtml(fetched.html, targetUrl, fetched.status)
      : null;

    if (partial && partial.content.length > 30) {
      return partial;
    }

    return {
      id: crypto.randomUUID(),
      url: targetUrl,
      recordType,
      source: 'direct_fetch',
      status: fetched.status === 429 ? 'rate_limited' : 'authwalled',
      title:
        fetched.status === 999
          ? 'LinkedIn HTTP 999 Request Gate'
          : `LinkedIn HTTP ${fetched.status} Gate`,
      authorName: 'Unavailable via direct fetch',
      content: '',
      hashtags: [],
      externalLinks: [],
      httpStatus: fetched.status,
      extractionNotes:
        'LinkedIn blocked direct unauthenticated scraping for this page. Click "Recover via Search" to query public search-indexed data instead.',
      extractedAt: new Date().toISOString(),
    };
  }

  return extractStructuredDataFromHtml(
    fetched.html,
    targetUrl,
    fetched.status
  );
}

export function compactHtmlForAi(rawInput: string): {
  detectedFormat: 'html' | 'text';
  cleanedText: string;
} {
  const looksLikeHtml = /<[a-z][\s\S]*>/i.test(rawInput);
  if (!looksLikeHtml) {
    return {
      detectedFormat: 'text',
      cleanedText: rawInput.slice(0, 40000),
    };
  }

  const $ = cheerio.load(rawInput);
  const ldJsonBlocks: string[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    const txt = $(el).text().trim();
    if (txt) ldJsonBlocks.push(txt);
  });

  const metaLines: string[] = [];
  $('meta[property^="og:"], meta[name="description"], meta[name="author"]').each(
    (_, el) => {
      const k = $(el).attr('property') || $(el).attr('name');
      const v = $(el).attr('content');
      if (k && v) metaLines.push(`${k}: ${v}`);
    }
  );

  // Remove noisy non-content elements
  $('script, style, svg, noscript, iframe, link').remove();

  const textBody = $('body')
    .text()
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 32000);

  const combined = [
    metaLines.length ? `META:\n${metaLines.join('\n')}` : '',
    ldJsonBlocks.length ? `JSON-LD:\n${ldJsonBlocks.join('\n').slice(0, 6000)}` : '',
    `TEXT:\n${textBody}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  return {
    detectedFormat: 'html',
    cleanedText: combined,
  };
}

export function parseRawHtmlOrTextDeterministically(
  rawInput: string,
  fallbackUrl = 'https://www.linkedin.com'
): {
  detectedFormat: 'html' | 'text';
  records: LinkedInRecord[];
} {
  const looksLikeHtml = /<[a-z][\s\S]*>/i.test(rawInput);
  if (looksLikeHtml) {
    const $ = cheerio.load(rawInput);
    const containers = $('article, [data-urn*="activity"], .feed-shared-update-v2');
    if (containers.length > 0) {
      const records: LinkedInRecord[] = [];
      containers.each((_, el) => {
        const snippetHtml = $.html(el);
        const rec = extractStructuredDataFromHtml(snippetHtml, fallbackUrl, 200);
        if (rec.content || rec.title !== 'Untitled LinkedIn Record') {
          records.push({
            ...rec,
            source: 'html_parser',
            status: 'extracted',
            extractionNotes: 'Parsed deterministically from HTML markup.',
          });
        }
      });
      if (records.length > 0) {
        return { detectedFormat: 'html', records };
      }
    }

    const single = extractStructuredDataFromHtml(rawInput, fallbackUrl, 200);
    return {
      detectedFormat: 'html',
      records: single.content
        ? [
            {
              ...single,
              source: 'html_parser',
              status: 'extracted',
              extractionNotes: 'Parsed deterministically from HTML markup.',
            },
          ]
        : [],
    };
  }

  const cleaned = rawInput.trim();
  if (!cleaned) {
    return { detectedFormat: 'text', records: [] };
  }

  const lines = cleaned.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const firstLine = lines[0] || 'Copied LinkedIn Post';
  const externalLinks = Array.from(
    new Set(cleaned.match(/https?:\/\/[^\s)]+/g) ?? [])
  ).slice(0, 12);

  return {
    detectedFormat: 'text',
    records: [
      {
        id: crypto.randomUUID(),
        url: fallbackUrl,
        recordType: classifyLinkedInUrl(fallbackUrl),
        source: 'html_parser',
        status: 'extracted',
        title: firstLine.slice(0, 100),
        authorName: lines.length > 2 ? firstLine.slice(0, 60) : 'Copied Text Author',
        content: cleaned,
        hashtags: extractHashtags(cleaned),
        externalLinks,
        likesCount: null,
        commentsCount: null,
        repostsCount: null,
        extractionNotes: 'Parsed deterministically from pasted text.',
        extractedAt: new Date().toISOString(),
      },
    ],
  };
}

interface CachedCompanyPage {
  companyName: string;
  companyUrl: string;
  posts: LinkedInRecord[];
  expiresAt: number;
}

const COMPANY_CACHE_TTL_MS = 5 * 60 * 1000;
const companyPageCache = new Map<string, CachedCompanyPage>();
const inFlightCompanyRequests = new Map<
  string,
  Promise<{ companyName: string; companyUrl: string; posts: LinkedInRecord[] }>
>();

async function scrapeSingleCompanyPage(companyInput: string): Promise<{
  companyName: string;
  companyUrl: string;
  posts: LinkedInRecord[];
}> {
  const trimmed = companyInput.trim();
  if (!trimmed) {
    throw new Error('Please enter a company handle or LinkedIn company URL.');
  }

  let targetUrl: string;
  if (/^https?:\/\//i.test(trimmed) || trimmed.includes('linkedin.com')) {
    const check = validateLinkedInUrl(trimmed);
    if (!check.valid || !check.normalizedUrl) {
      throw new Error(check.error || 'Invalid LinkedIn company URL.');
    }
    targetUrl = check.normalizedUrl;
  } else {
    const slug = trimmed.replace(/^@/, '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!slug) {
      throw new Error('Invalid company handle.');
    }
    targetUrl = `https://www.linkedin.com/company/${slug}`;
  }

  const cacheKey = targetUrl.toLowerCase();
  const cached = companyPageCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      companyName: cached.companyName,
      companyUrl: cached.companyUrl,
      posts: cached.posts,
    };
  }

  const existingFlight = inFlightCompanyRequests.get(cacheKey);
  if (existingFlight) {
    return existingFlight;
  }

  const fetchPromise = (async () => {
    const fetched = await fetchWithSafeRedirects(targetUrl);
    if (fetched.redirectedToAuthwall || fetched.status === 999 || fetched.status === 403) {
      throw new Error(
        `LinkedIn gated direct access (HTTP ${fetched.status}) for ${targetUrl}.`
      );
    }
    if (fetched.status >= 400) {
      throw new Error(`LinkedIn returned HTTP ${fetched.status} for ${targetUrl}.`);
    }

    const $ = cheerio.load(fetched.html);
    const companyName =
      $('h1').first().text().trim() ||
      $('meta[property="og:title"]').attr('content')?.split('|')[0]?.trim() ||
      'LinkedIn Company';

    const posts: LinkedInRecord[] = [];
    const seenUrns = new Set<string>();
    const now = new Date().toISOString();

    $('article.main-feed-activity-card, article[data-activity-urn]').each((_, el) => {
      const card = $(el);
      const urn =
        card.attr('data-activity-urn') ||
        card.attr('data-featured-activity-urn') ||
        '';
      if (urn && seenUrns.has(urn)) return;
      if (urn) seenUrns.add(urn);

      const postText = card
        .find('.attributed-text-segment-list__content, .feed-shared-update-v2__description')
        .first()
        .text()
        .trim();

      if (!postText) return;

      const timeText = card.find('time').first().text().replace(/\s+/g, ' ').trim();
      const reactionsRaw = card
        .find('[data-test-id="social-actions__reaction-count"]')
        .first()
        .text()
        .replace(/[^\d]/g, '');
      const commentsRaw = card
        .find('[data-test-id="social-actions__comments"]')
        .first()
        .text()
        .replace(/[^\d]/g, '');

      const postLinks = new Set<string>();
      card.find('a[href]').each((__, anchor) => {
        const href = $(anchor).attr('href');
        if (
          href &&
          (href.startsWith('https://') || href.startsWith('http://')) &&
          !href.includes('linkedin.com') &&
          !href.includes('licdn.com')
        ) {
          postLinks.add(href);
        }
      });

      const permalink = urn
        ? `https://www.linkedin.com/feed/update/${urn}/`
        : targetUrl;

      const firstLine = postText.split(/\r?\n/)[0]?.trim() || `${companyName} Post`;

      posts.push({
        id: crypto.randomUUID(),
        url: permalink,
        recordType: 'post',
        source: 'direct_fetch',
        status: 'extracted',
        title: firstLine.length > 90 ? `${firstLine.slice(0, 87)}...` : firstLine,
        authorName: companyName,
        authorUrl: targetUrl,
        companyName,
        publishedAt: timeText || undefined,
        content: postText,
        hashtags: extractHashtags(postText),
        externalLinks: Array.from(postLinks).slice(0, 10),
        likesCount: reactionsRaw ? Number(reactionsRaw) : null,
        commentsCount: commentsRaw ? Number(commentsRaw) : null,
        repostsCount: null,
        httpStatus: fetched.status,
        extractionNotes: 'Extracted directly from public company feed without login.',
        extractedAt: now,
      });
    });

    companyPageCache.set(cacheKey, {
      companyName,
      companyUrl: targetUrl,
      posts,
      expiresAt: Date.now() + COMPANY_CACHE_TTL_MS,
    });

    return {
      companyName,
      companyUrl: targetUrl,
      posts,
    };
  })();

  inFlightCompanyRequests.set(cacheKey, fetchPromise);
  try {
    return await fetchPromise;
  } finally {
    inFlightCompanyRequests.delete(cacheKey);
  }
}

export async function scrapeCompanyPosts(
  companyInput: string,
  keywordFilter = ''
): Promise<{
  companyName: string;
  companyUrl: string;
  posts: LinkedInRecord[];
}> {
  const inputs = Array.from(
    new Set(
      companyInput
        .split(/[,\n]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  ).slice(0, 5);

  if (inputs.length === 0) {
    throw new Error('Please enter at least one company handle or LinkedIn URL.');
  }

  const settled = await Promise.allSettled(
    inputs.map((item) => scrapeSingleCompanyPage(item))
  );

  const successful = settled
    .filter(
      (r): r is PromiseFulfilledResult<{ companyName: string; companyUrl: string; posts: LinkedInRecord[] }> =>
        r.status === 'fulfilled'
    )
    .map((r) => r.value);

  if (successful.length === 0) {
    const firstErr = settled.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    throw new Error(firstErr?.reason?.message || 'Could not fetch company posts.');
  }

  let allPosts = successful.flatMap((s) => s.posts);
  const kw = keywordFilter.trim();
  if (kw) {
    allPosts = allPosts.filter((p) => scoreRecordAgainstQuery(p, kw) > 0);
  }

  return {
    companyName: successful.map((s) => s.companyName).join(', '),
    companyUrl: successful[0].companyUrl,
    posts: allPosts,
  };
}

export async function scrapePublicJobs(
  keywords: string,
  location = ''
): Promise<LinkedInRecord[]> {
  const q = keywords.trim();
  if (!q) {
    throw new Error('Job search keywords are required.');
  }

  const params = new URLSearchParams({
    keywords: q,
    start: '0',
  });
  if (location.trim()) {
    params.set('location', location.trim());
  }

  const primaryEndpoint = `https://www.linkedin.com/jobs/search?${params.toString()}`;
  const fallbackEndpoint = `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?${params.toString()}`;

  let fetched = await fetchWithSafeRedirects(primaryEndpoint);
  if (fetched.status >= 400 || fetched.redirectedToAuthwall) {
    fetched = await fetchWithSafeRedirects(fallbackEndpoint);
  }

  if (fetched.status >= 400) {
    throw new Error(`LinkedIn Jobs returned HTTP ${fetched.status}.`);
  }

  const $ = cheerio.load(fetched.html);
  const jobs: LinkedInRecord[] = [];
  const now = new Date().toISOString();

  $('ul.jobs-search__results-list li, li').each((_, el) => {
    const item = $(el);
    const title = item.find('.base-search-card__title').first().text().trim();
    const companyName = item.find('.base-search-card__subtitle').first().text().trim();
    const loc = item.find('.job-search-card__location').first().text().trim();
    const dateAttr = item.find('time').first().attr('datetime') || item.find('time').first().text().trim();
    const rawHref = item.find('a.base-card__full-link').first().attr('href')?.split('?')[0];

    if (!title || !rawHref) return;

    const valid = validateLinkedInUrl(rawHref);
    const jobUrl = valid.valid && valid.normalizedUrl ? valid.normalizedUrl : rawHref;

    jobs.push({
      id: crypto.randomUUID(),
      url: jobUrl,
      recordType: 'job',
      source: 'direct_fetch',
      status: 'extracted',
      title,
      authorName: companyName || 'Hiring Company',
      companyName: companyName || undefined,
      location: loc || undefined,
      publishedAt: dateAttr || undefined,
      content: `${title}${companyName ? ` at ${companyName}` : ''}${loc ? ` — ${loc}` : ''}. Click "Direct Fetch" to extract the full public job description.`,
      hashtags: [],
      externalLinks: [],
      httpStatus: fetched.status,
      extractionNotes: 'Extracted directly from LinkedIn public guest jobs feed without login.',
      extractedAt: now,
    });
  });

  return jobs;
}

const PUBLIC_FEED_SLUGS = [
  'google',
  'openai',
  'microsoft',
  'stripe',
  'nvidia',
  'meta',
  'amazon',
  'netflix',
  'vercel',
  'cloudflare',
  'shopify',
  'github',
  'figma',
  'notionhq',
  'browserstack',
  'postman',
  'atlassian',
  'datadog',
  'salesforce',
  'adobe',
  'uber',
  'oracle',
  'ibm',
  'accenture',
];

function sanitizeCompanySlug(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const companyMatch = trimmed.match(/linkedin\.com\/company\/([^/?#]+)/i);
  const raw = companyMatch ? companyMatch[1] : trimmed.replace(/^@/, '');
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-|-$/g, '');
  return slug || null;
}

export interface DirectSearchResult {
  records: LinkedInRecord[];
  feedsScanned: number;
  totalPostsScanned: number;
  jobsCount: number;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeSearchText(text: string): string {
  return text.normalize('NFKC').toLowerCase();
}

function buildTokenRegex(token: string): RegExp {
  const escaped = escapeRegExp(token);
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:s|es|ed|ing|er|ers)?(?=$|[^a-z0-9])`, 'i');
}

function scoreRecordAgainstQuery(
  post: LinkedInRecord,
  rawQuery: string
): number {
  const normalizedQuery = normalizeSearchText(rawQuery).trim();
  if (!normalizedQuery) return 1;

  const fullText = normalizeSearchText(
    `${post.authorName}\n${post.title}\n${post.content}\n${post.hashtags.join(' ')}`
  );

  const tokens = normalizedQuery
    .split(/\s+/)
    .map((t) => t.replace(/^#/, '').replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ''))
    .filter((t) => t.length >= 2);

  if (tokens.length === 0) {
    return fullText.includes(normalizedQuery) ? 1 : 0;
  }

  // Exact contiguous phrase (allowing inflections on the final word, e.g. "test engineering")
  const phraseRegex = new RegExp(
    `(?:^|[^a-z0-9])${tokens.map(escapeRegExp).join('\\s+')}(?:s|es|ed|ing|er|ers)?(?=$|[^a-z0-9])`,
    'i'
  );
  if (phraseRegex.test(fullText)) {
    return 50;
  }

  if (tokens.length === 1) {
    return buildTokenRegex(tokens[0]).test(fullText) ? 10 : 0;
  }

  // For multi-word queries (e.g. "test engineer", "SDET hiring"), require all tokens to
  // appear within the same sentence or line so unrelated paragraphs don't falsely combine.
  const segments = fullText
    .split(/[\n.!?]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const segment of segments) {
    const allInSegment = tokens.every((token) => buildTokenRegex(token).test(segment));
    if (allInSegment) {
      return 20;
    }
  }

  return 0;
}

async function mapInBatches<T, R>(
  items: T[],
  batchSize: number,
  fn: (item: T) => Promise<R>
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const chunk = items.slice(i, i + batchSize);
    const settled = await Promise.allSettled(chunk.map(fn));
    results.push(...settled);
  }
  return results;
}

export async function searchPublicLinkedInDirect(
  query: string,
  targetType: LinkedInRecordType | 'all' = 'all',
  extraCompanies: string[] = []
): Promise<DirectSearchResult> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { records: [], feedsScanned: 0, totalPostsScanned: 0, jobsCount: 0 };
  }

  if (targetType === 'job') {
    const jobs = await scrapePublicJobs(trimmed);
    return {
      records: jobs,
      feedsScanned: 0,
      totalPostsScanned: 0,
      jobsCount: jobs.length,
    };
  }

  const customSlugs = extraCompanies
    .map(sanitizeCompanySlug)
    .filter((s): s is string => Boolean(s))
    .slice(0, 10);

  const slugCandidate = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-|-$/g, '');

  const baseSlugs =
    targetType === 'company' && slugCandidate
      ? Array.from(new Set([...customSlugs, slugCandidate, ...PUBLIC_FEED_SLUGS.slice(0, 10)]))
      : slugCandidate && !PUBLIC_FEED_SLUGS.includes(slugCandidate) && !trimmed.includes(' ')
        ? Array.from(new Set([...customSlugs, slugCandidate, ...PUBLIC_FEED_SLUGS]))
        : Array.from(new Set([...customSlugs, ...PUBLIC_FEED_SLUGS]));

  const slugsToScan = baseSlugs.slice(0, 26);

  const [feedResults, jobResults] = await Promise.all([
    mapInBatches(slugsToScan, 6, (slug) => scrapeSingleCompanyPage(slug)),
    targetType === 'all'
      ? scrapePublicJobs(trimmed).catch(() => [] as LinkedInRecord[])
      : Promise.resolve([] as LinkedInRecord[]),
  ]);

  const fulfilledFeeds = feedResults.filter(
    (r): r is PromiseFulfilledResult<{ companyName: string; companyUrl: string; posts: LinkedInRecord[] }> =>
      r.status === 'fulfilled'
  );
  const allPosts = fulfilledFeeds.flatMap((r) => r.value.posts);

  const scoredPosts = allPosts
    .map((post) => ({
      post,
      score: scoreRecordAgainstQuery(post, trimmed),
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || (b.post.likesCount ?? 0) - (a.post.likesCount ?? 0))
    .map((item) => item.post);

  const combined = [...scoredPosts.slice(0, 25), ...jobResults.slice(0, 10)];
  return {
    records: combined,
    feedsScanned: fulfilledFeeds.length,
    totalPostsScanned: allPosts.length,
    jobsCount: jobResults.length,
  };
}
