import {
  Bookmark,
  Briefcase,
  Building2,
  Check,
  ExternalLink,
  Globe,
  Loader2,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  DiscoverResponse,
  LinkedInRecord,
  LinkedInRecordType,
} from '../types/scraper.ts';
import {
  formatRecordDate,
  formatRecordTypeLabel,
  safeExternalHref,
} from '../utils/exportData.ts';

interface DiscoverPanelProps {
  savedUrls: Set<string>;
  onSaveRecords: (records: LinkedInRecord[]) => void;
  onInspectRecord: (record: LinkedInRecord) => void;
  onEnrichUrl: (url: string) => Promise<LinkedInRecord | null>;
  onSwitchTab?: (tab: 'extractor' | 'parser') => void;
}

type DiscoveryMode = 'company_posts' | 'jobs' | 'web_search';

const COMPANY_PRESETS = ['google, openai', 'google', 'openai', 'microsoft', 'stripe'];
const JOB_PRESETS = [
  { label: 'Software Engineer', keywords: 'Software Engineer', location: 'United States' },
  { label: 'AI / ML Engineer', keywords: 'Machine Learning Engineer', location: 'Remote' },
  { label: 'Product Manager', keywords: 'Product Manager', location: 'San Francisco' },
];
const SEARCH_PRESETS = [
  { label: 'B2B SaaS growth posts', query: 'B2B SaaS founder growth lessons', type: 'post' as const },
  { label: 'AI engineering articles', query: 'AI agent architecture production', type: 'article' as const },
  { label: 'Developer tools companies', query: 'developer infrastructure startup', type: 'company' as const },
];

const TARGET_TYPES: Array<{ value: LinkedInRecordType | 'all'; label: string }> = [
  { value: 'all', label: 'All Types' },
  { value: 'post', label: 'Posts' },
  { value: 'article', label: 'Pulse Articles' },
  { value: 'profile', label: 'Profiles' },
  { value: 'company', label: 'Companies' },
  { value: 'job', label: 'Jobs' },
];

export function DiscoverPanel({
  savedUrls,
  onSaveRecords,
  onInspectRecord,
  onEnrichUrl,
  onSwitchTab,
}: DiscoverPanelProps) {
  const [mode, setMode] = useState<DiscoveryMode>('company_posts');

  // Company Posts state
  const [companyInput, setCompanyInput] = useState('google, openai');
  const [postKeyword, setPostKeyword] = useState('');

  // Jobs state
  const [jobKeywords, setJobKeywords] = useState('');
  const [jobLocation, setJobLocation] = useState('');

  // Gemini Web Search state
  const [query, setQuery] = useState('');
  const [targetType, setTargetType] = useState<LinkedInRecordType | 'all'>('post');
  const [extraCompanies, setExtraCompanies] = useState('');
  const [useAiSearch, setUseAiSearch] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [records, setRecords] = useState<LinkedInRecord[] | null>(null);
  const [resultHeader, setResultHeader] = useState<string>('');
  const [resultNote, setResultNote] = useState<string>('');
  const [enrichingId, setEnrichingId] = useState<string | null>(null);

  const runCompanyPosts = async (company: string, keyword = postKeyword) => {
    const trimmed = company.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    setResultNote('');
    try {
      const response = await fetch('/api/company-posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company: trimmed, keyword: keyword.trim() }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to fetch company posts.');
      }
      setRecords(data.posts ?? []);
      setResultHeader(
        `Recent Public Posts from ${data.companyName}${keyword.trim() ? ` matching "${keyword.trim()}"` : ''}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch company posts.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runCompanyPosts('google, openai', '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runJobSearch = async (keywords: string, location: string) => {
    const trimmed = keywords.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    setResultNote('');
    try {
      const response = await fetch('/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keywords: trimmed, location: location.trim() }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to search public jobs.');
      }
      setRecords(data.jobs ?? []);
      setResultHeader(
        `Public Job Listings for "${trimmed}"${location.trim() ? ` in ${location.trim()}` : ''}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to search public jobs.');
    } finally {
      setLoading(false);
    }
  };

  const runWebSearch = async (
    searchQuery: string,
    typeOverride?: LinkedInRecordType | 'all'
  ) => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return;
    const activeType = typeOverride ?? targetType;
    setLoading(true);
    setError(null);
    setResultNote('');

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 20000);

    try {
      const response = await fetch('/api/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: trimmed,
          targetType: activeType,
          extraCompanies: extraCompanies.trim(),
          useAiSearch,
        }),
        signal: controller.signal,
      });
      const data = (await response.json()) as DiscoverResponse & { error?: string };
      if (!response.ok) {
        throw new Error(data.error || 'Discovery request failed.');
      }
      setRecords(data.records ?? []);
      setResultHeader(`Topic Search Results for "${data.query}"`);
      setResultNote(data.overview || '');
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        setError(
          'Search request timed out. Try Company Posts or Public Jobs modes — they scrape LinkedIn directly with zero login and zero API quota.'
        );
      } else {
        setError(err instanceof Error ? err.message : 'Discovery failed.');
      }
    } finally {
      window.clearTimeout(timeoutId);
      setLoading(false);
    }
  };

  const handleEnrich = async (rec: LinkedInRecord) => {
    setEnrichingId(rec.id);
    try {
      const enriched = await onEnrichUrl(rec.url);
      if (enriched && records) {
        setRecords(
          records.map((item) =>
            item.id === rec.id
              ? {
                  ...enriched,
                  id: rec.id,
                  content:
                    enriched.content.length > item.content.length
                      ? enriched.content
                      : item.content,
                }
              : item
          )
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Direct fetch failed.');
    } finally {
      setEnrichingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Login-Free LinkedIn Discovery
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Scrape live public company posts and job listings directly without login or API quota, or query the web search index.
            </p>
          </div>

          <div className="inline-flex flex-wrap items-center gap-1 rounded-md bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => {
                setMode('company_posts');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === 'company_posts'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 className="h-3.5 w-3.5" />
              Company Posts
            </button>

            <button
              type="button"
              onClick={() => {
                setMode('jobs');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === 'jobs'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Briefcase className="h-3.5 w-3.5" />
              Public Jobs
            </button>

            <button
              type="button"
              onClick={() => {
                setMode('web_search');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === 'web_search'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              Topic Search
            </button>
          </div>
        </div>

        {mode === 'company_posts' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runCompanyPosts(companyInput);
            }}
            className="mt-5 space-y-4"
          >
            <div className="flex flex-col gap-3 sm:flex-row">
              <div className="relative flex-1">
                <Building2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={companyInput}
                  onChange={(e) => setCompanyInput(e.target.value)}
                  placeholder="Company handles or URLs (e.g. google, openai, stripe)"
                  className="h-11 w-full rounded-md border border-slate-300 bg-white pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/15"
                />
              </div>

              <input
                type="text"
                value={postKeyword}
                onChange={(e) => setPostKeyword(e.target.value)}
                placeholder="Filter by keyword (optional)"
                className="h-11 w-full rounded-md border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/15 sm:w-52"
              />

              <button
                type="submit"
                disabled={loading || !companyInput.trim()}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-[#0A66C2] px-5 text-sm font-medium text-white transition-colors hover:bg-[#004182] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Fetching Posts...
                  </>
                ) : (
                  <>
                    <Search className="h-4 w-4" />
                    Scrape Company Posts
                  </>
                )}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>Quick handles:</span>
              {COMPANY_PRESETS.map((slug) => (
                <button
                  key={slug}
                  type="button"
                  onClick={() => {
                    setCompanyInput(slug);
                    runCompanyPosts(slug, postKeyword);
                  }}
                  className="font-mono text-slate-700 underline decoration-slate-300 underline-offset-4 transition-colors hover:text-[#0A66C2] hover:decoration-[#0A66C2] whitespace-nowrap shrink-0"
                >
                  {slug}
                </button>
              ))}
            </div>
          </form>
        )}

        {mode === 'jobs' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runJobSearch(jobKeywords, jobLocation);
            }}
            className="mt-5 space-y-4"
          >
            <div className="flex flex-col gap-3 sm:flex-row">
              <div className="relative flex-1">
                <Briefcase className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={jobKeywords}
                  onChange={(e) => setJobKeywords(e.target.value)}
                  placeholder="Job title or skill (e.g. Software Engineer, Data Analyst)"
                  className="h-11 w-full rounded-md border border-slate-300 bg-white pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/15"
                />
              </div>

              <input
                type="text"
                value={jobLocation}
                onChange={(e) => setJobLocation(e.target.value)}
                placeholder="Location (optional)"
                className="h-11 w-full rounded-md border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/15 sm:w-52"
              />

              <button
                type="submit"
                disabled={loading || !jobKeywords.trim()}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-[#0A66C2] px-5 text-sm font-medium text-white transition-colors hover:bg-[#004182] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Scraping Jobs...
                  </>
                ) : (
                  <>
                    <Search className="h-4 w-4" />
                    Scrape Public Jobs
                  </>
                )}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>Examples:</span>
              {JOB_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setJobKeywords(preset.keywords);
                    setJobLocation(preset.location);
                    runJobSearch(preset.keywords, preset.location);
                  }}
                  className="text-slate-700 underline decoration-slate-300 underline-offset-4 transition-colors hover:text-[#0A66C2] hover:decoration-[#0A66C2] whitespace-nowrap shrink-0"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </form>
        )}

        {mode === 'web_search' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runWebSearch(query);
            }}
            className="mt-5 space-y-4"
          >
            <div className="flex flex-col gap-3 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search public LinkedIn posts, companies, and jobs by topic (e.g. AI, security, SDET)"
                  className="h-11 w-full rounded-md border border-slate-300 bg-white pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/15"
                />
              </div>

              <input
                type="text"
                value={extraCompanies}
                onChange={(e) => setExtraCompanies(e.target.value)}
                placeholder="Extra company handles (optional)"
                className="h-11 w-full rounded-md border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/15 sm:w-64"
              />

              <button
                type="submit"
                disabled={loading || !query.trim()}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-[#0A66C2] px-5 text-sm font-medium text-white transition-colors hover:bg-[#004182] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Scanning Feeds...
                  </>
                ) : (
                  <>
                    <Search className="h-4 w-4" />
                    Search Topics
                  </>
                )}
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex flex-wrap items-center gap-1 rounded-md bg-slate-100 p-1">
                {TARGET_TYPES.map((t) => (
                  <button
                    key={t.value}
                    type="button"
                    onClick={() => setTargetType(t.value)}
                    className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      targetType === t.value
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>Examples:</span>
                {SEARCH_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setQuery(preset.query);
                      setTargetType(preset.type);
                      runWebSearch(preset.query, preset.type);
                    }}
                    className="text-slate-700 underline decoration-slate-300 underline-offset-4 transition-colors hover:text-[#0A66C2] hover:decoration-[#0A66C2] whitespace-nowrap shrink-0"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs text-slate-500">
              <label className="flex cursor-pointer items-center gap-2 text-slate-700">
                <input
                  type="checkbox"
                  checked={useAiSearch}
                  onChange={(e) => setUseAiSearch(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-[#0A66C2] focus:ring-[#0A66C2]"
                />
                <span>Include Google Search Index for individual user posts (requires billed Gemini key)</span>
              </label>
              <span>
                Without login, LinkedIn gates global personal-feed search; direct mode scans 24+ public company feeds & jobs.
              </span>
            </div>
          </form>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <p className="flex-1 text-xs leading-relaxed">{error}</p>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {mode === 'web_search' && (
              <button
                type="button"
                onClick={() => {
                  setMode('company_posts');
                  setError(null);
                  runCompanyPosts(companyInput || 'google');
                }}
                className="rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-800 hover:bg-rose-100 whitespace-nowrap shrink-0"
              >
                Try Company Posts (No Key Needed)
              </button>
            )}
            {onSwitchTab && (
              <>
                <button
                  type="button"
                  onClick={() => onSwitchTab('extractor')}
                  className="rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-800 hover:bg-rose-100 whitespace-nowrap shrink-0"
                >
                  URL Extractor
                </button>
                <button
                  type="button"
                  onClick={() => onSwitchTab('parser')}
                  className="rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-800 hover:bg-rose-100 whitespace-nowrap shrink-0"
                >
                  HTML Parser
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {loading && (
        <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-6">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="animate-pulse space-y-2 border-b border-slate-100 pb-4 last:border-b-0 last:pb-0"
            >
              <div className="h-4 w-1/3 rounded bg-slate-200" />
              <div className="h-5 w-2/3 rounded bg-slate-200" />
              <div className="h-12 w-full rounded bg-slate-100" />
            </div>
          ))}
        </div>
      )}

      {!loading && records !== null && (
        <div className="rounded-lg border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                {resultHeader}
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                {resultNote || `${records.length} record${records.length === 1 ? '' : 's'} extracted`}
              </p>
            </div>

            {records.length > 0 && (
              <button
                type="button"
                onClick={() => onSaveRecords(records)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Bookmark className="h-3.5 w-3.5" />
                Save All to Dataset
              </button>
            )}
          </div>

          {mode === 'web_search' && records.length <= 2 && query.trim() && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-6 py-3 text-xs text-slate-600">
              <span>
                Need individual recruiter/personal posts? LinkedIn locks global post search behind login — search Public Jobs directly, add target company handles above, or paste results from your browser into HTML Parser.
              </span>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setMode('jobs');
                    setJobKeywords(query.trim());
                    runJobSearch(query.trim(), '');
                  }}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap shrink-0"
                >
                  Search in Public Jobs
                </button>
                {targetType === 'post' && (
                  <button
                    type="button"
                    onClick={() => {
                      setTargetType('all');
                      runWebSearch(query, 'all');
                    }}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap shrink-0"
                  >
                    Include Jobs (All Types)
                  </button>
                )}
                {onSwitchTab && (
                  <button
                    type="button"
                    onClick={() => onSwitchTab('parser')}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap shrink-0"
                  >
                    Open HTML Parser
                  </button>
                )}
              </div>
            </div>
          )}

          {records.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-medium text-slate-800">
                No public items were returned for this query.
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Try broader keywords, add extra company handles, switch to Public Jobs, or paste a URL directly in URL Extractor.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {records.map((rec) => {
                const isSaved = savedUrls.has(rec.url);
                const validHref = safeExternalHref(rec.url);
                return (
                  <div
                    key={rec.id}
                    className="flex flex-col gap-3 px-6 py-5 transition-colors hover:bg-slate-50/70"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className="font-medium text-slate-700">
                            {formatRecordTypeLabel(rec.recordType)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{rec.authorName}</span>
                          {rec.location ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{rec.location}</span>
                            </>
                          ) : null}
                          {rec.publishedAt ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{formatRecordDate(rec.publishedAt)}</span>
                            </>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          onClick={() => onInspectRecord(rec)}
                          className="mt-1 text-left text-base font-semibold text-slate-900 hover:text-[#0A66C2]"
                        >
                          {rec.title}
                        </button>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {validHref && (
                          <button
                            type="button"
                            onClick={() => handleEnrich(rec)}
                            disabled={enrichingId === rec.id}
                            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 ${
                                enrichingId === rec.id ? 'animate-spin' : ''
                              }`}
                            />
                            {enrichingId === rec.id ? 'Fetching...' : 'Direct Fetch'}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => onSaveRecords([rec])}
                          disabled={isSaved}
                          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            isSaved
                              ? 'border border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'bg-[#0A66C2] text-white hover:bg-[#004182]'
                          }`}
                        >
                          {isSaved ? (
                            <>
                              <Check className="h-3.5 w-3.5" />
                              Saved
                            </>
                          ) : (
                            <>
                              <Bookmark className="h-3.5 w-3.5" />
                              Save
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
                      {rec.content || rec.summary}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <div className="flex flex-wrap items-center gap-3 truncate">
                        {validHref ? (
                          <a
                            href={validHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 truncate font-mono text-xs text-[#0A66C2] hover:underline"
                          >
                            <ExternalLink className="h-3 w-3 shrink-0" />
                            <span className="truncate">{validHref}</span>
                          </a>
                        ) : null}
                        {rec.likesCount != null && (
                          <span className="tabular-nums">{rec.likesCount} reactions</span>
                        )}
                        {rec.commentsCount != null && (
                          <span className="tabular-nums">{rec.commentsCount} comments</span>
                        )}
                      </div>

                      {rec.hashtags.length > 0 && (
                        <span className="text-slate-500">
                          {rec.hashtags.slice(0, 5).join(' · ')}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
