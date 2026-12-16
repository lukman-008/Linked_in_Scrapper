import {
  AlertTriangle,
  Bookmark,
  Check,
  CheckCircle2,
  ExternalLink,
  Link2,
  Loader2,
  Play,
  Search,
} from 'lucide-react';
import { useState } from 'react';
import type { LinkedInRecord } from '../types/scraper.ts';
import {
  formatRecordTypeLabel,
  formatSourceLabel,
  formatStatusLabel,
  safeExternalHref,
} from '../utils/exportData.ts';

interface UrlExtractorPanelProps {
  savedUrls: Set<string>;
  onSaveRecords: (records: LinkedInRecord[]) => void;
  onInspectRecord: (record: LinkedInRecord) => void;
}

interface QueueResult {
  url: string;
  state: 'pending' | 'running' | 'done' | 'error';
  record?: LinkedInRecord;
  error?: string;
}

const SAMPLE_URLS = [
  'https://www.linkedin.com/posts/google_today-were-introducing-gemini-titanium-activity-7538997687212199936-DXDQ',
  'https://www.linkedin.com/company/google',
].join('\n');

export function UrlExtractorPanel({
  savedUrls,
  onSaveRecords,
  onInspectRecord,
}: UrlExtractorPanelProps) {
  const [urlsInput, setUrlsInput] = useState('');
  const [autoFallback, setAutoFallback] = useState(true);
  const [isRunning, setIsRunning] = useState(false);
  const [queue, setQueue] = useState<QueueResult[]>([]);
  const [recoveringUrl, setRecoveringUrl] = useState<string | null>(null);

  const parsedUrls = Array.from(
    new Set(
      urlsInput
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
    )
  ).slice(0, 20);

  const handleRunBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedUrls.length === 0 || isRunning) return;

    setIsRunning(true);
    const initialQueue: QueueResult[] = parsedUrls.map((url) => ({
      url,
      state: 'pending',
    }));
    setQueue(initialQueue);

    for (let i = 0; i < parsedUrls.length; i++) {
      const targetUrl = parsedUrls[i];
      setQueue((prev) =>
        prev.map((item, idx) =>
          idx === i ? { ...item, state: 'running' } : item
        )
      );

      try {
        const response = await fetch('/api/extract-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: targetUrl, autoFallback }),
        });
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || 'Extraction failed.');
        }

        setQueue((prev) =>
          prev.map((item, idx) =>
            idx === i ? { ...item, state: 'done', record: data.record } : item
          )
        );
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Request failed.';
        setQueue((prev) =>
          prev.map((item, idx) =>
            idx === i ? { ...item, state: 'error', error: message } : item
          )
        );
      }
    }

    setIsRunning(false);
  };

  const handleManualRecover = async (url: string, index: number) => {
    setRecoveringUrl(url);
    try {
      const response = await fetch('/api/recover-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Search recovery failed.');
      }
      setQueue((prev) =>
        prev.map((item, idx) =>
          idx === index ? { ...item, state: 'done', record: data.record } : item
        )
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Search recovery failed.';
      setQueue((prev) =>
        prev.map((item, idx) =>
          idx === index ? { ...item, state: 'error', error: message } : item
        )
      );
    } finally {
      setRecoveringUrl(null);
    }
  };

  const completedRecords = queue
    .map((q) => q.record)
    .filter((rec): rec is LinkedInRecord => Boolean(rec));

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Public LinkedIn URL Extractor
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Paste one or up to 20 public LinkedIn URLs (posts, Pulse articles, companies, or jobs). Extracts Schema.org JSON-LD, OpenGraph tags, and public SSR content with optional Search Index recovery when LinkedIn gates a URL.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setUrlsInput(SAMPLE_URLS)}
            className="text-xs font-medium text-[#0A66C2] underline decoration-[#0A66C2]/30 underline-offset-4 hover:decoration-[#0A66C2] whitespace-nowrap shrink-0"
          >
            Load Sample URLs
          </button>
        </div>

        <form onSubmit={handleRunBatch} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="batch-urls"
              className="block text-xs font-medium text-slate-700"
            >
              LinkedIn URLs (one per line)
            </label>
            <textarea
              id="batch-urls"
              rows={4}
              value={urlsInput}
              onChange={(e) => setUrlsInput(e.target.value)}
              placeholder="https://www.linkedin.com/posts/...&#10;https://www.linkedin.com/pulse/...&#10;https://www.linkedin.com/company/..."
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white p-3 font-mono text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/15"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={autoFallback}
                onChange={(e) => setAutoFallback(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#0A66C2] focus:ring-[#0A66C2]"
              />
              <span>
                Auto-recover authwalled URLs (HTTP 999 / login gate) via public Search Index
              </span>
            </label>

            <div className="flex items-center gap-3">
              <span className="text-xs text-slate-500 tabular-nums">
                {parsedUrls.length} URL{parsedUrls.length === 1 ? '' : 's'} queued
              </span>
              <button
                type="submit"
                disabled={isRunning || parsedUrls.length === 0}
                className="inline-flex h-10 items-center gap-2 rounded-md bg-[#0A66C2] px-5 text-sm font-medium text-white transition-colors hover:bg-[#004182] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {isRunning ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Extracting Queue...
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" />
                    Extract URLs
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>

      {queue.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Extraction Results
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                {completedRecords.length} of {queue.length} processed
              </p>
            </div>

            {completedRecords.length > 0 && (
              <button
                type="button"
                onClick={() => onSaveRecords(completedRecords)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Bookmark className="h-3.5 w-3.5" />
                Save All to Dataset
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-200">
            {queue.map((item, idx) => {
              const rec = item.record;
              const isSaved = rec ? savedUrls.has(rec.url) : false;
              const validHref = safeExternalHref(rec?.url ?? item.url);

              return (
                <div key={item.url} className="px-6 py-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {item.state === 'running' && (
                          <span className="inline-flex items-center gap-1.5 font-medium text-[#0A66C2]">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Fetching public metadata...
                          </span>
                        )}
                        {item.state === 'pending' && (
                          <span className="text-slate-500">Queued</span>
                        )}
                        {item.state === 'error' && (
                          <span className="inline-flex items-center gap-1.5 font-medium text-rose-700">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            {item.error}
                          </span>
                        )}
                        {rec && (
                          <div className="flex flex-wrap items-center gap-2 text-slate-500">
                            <span
                              className={`inline-flex items-center gap-1 font-medium ${
                                rec.status === 'extracted'
                                  ? 'text-emerald-700'
                                  : rec.status === 'partial_metadata'
                                    ? 'text-amber-700'
                                    : 'text-rose-700'
                              }`}
                            >
                              {rec.status === 'extracted' ? (
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              ) : (
                                <AlertTriangle className="h-3.5 w-3.5" />
                              )}
                              {formatStatusLabel(rec.status)}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{formatRecordTypeLabel(rec.recordType)}</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatSourceLabel(rec.source)}</span>
                            {rec.httpStatus ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  HTTP {rec.httpStatus}
                                </span>
                              </>
                            ) : null}
                          </div>
                        )}
                      </div>

                      {rec ? (
                        <>
                          <button
                            type="button"
                            onClick={() => onInspectRecord(rec)}
                            className="mt-1.5 text-left text-base font-semibold text-slate-900 hover:text-[#0A66C2]"
                          >
                            {rec.title}
                          </button>
                          <p className="mt-0.5 text-xs text-slate-600">
                            By {rec.authorName}
                            {rec.authorHeadline ? ` — ${rec.authorHeadline}` : ''}
                          </p>
                          {rec.content ? (
                            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
                              {rec.content}
                            </p>
                          ) : null}
                          {rec.extractionNotes ? (
                            <p className="mt-2 text-xs text-slate-500">
                              {rec.extractionNotes}
                            </p>
                          ) : null}
                        </>
                      ) : (
                        <p className="mt-1.5 truncate font-mono text-xs text-slate-600">
                          {item.url}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {rec &&
                        (rec.status === 'authwalled' ||
                          rec.status === 'rate_limited' ||
                          rec.status === 'partial_metadata') && (
                          <button
                            type="button"
                            onClick={() => handleManualRecover(rec.url, idx)}
                            disabled={recoveringUrl === rec.url}
                            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <Search className="h-3.5 w-3.5" />
                            {recoveringUrl === rec.url
                              ? 'Recovering...'
                              : 'Recover via Search'}
                          </button>
                        )}

                      {rec && (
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
                      )}
                    </div>
                  </div>

                  {validHref && (
                    <div className="mt-2 flex items-center gap-1.5 font-mono text-xs text-slate-500">
                      <Link2 className="h-3 w-3 shrink-0" />
                      <a
                        href={validHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 truncate hover:text-[#0A66C2] hover:underline"
                      >
                        <span className="truncate">{validHref}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
