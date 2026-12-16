import { Bookmark, Check, FileCode2, Loader2, Sparkles } from 'lucide-react';
import { useState } from 'react';
import type { LinkedInRecord, ParseHtmlResponse } from '../types/scraper.ts';
import { formatRecordTypeLabel } from '../utils/exportData.ts';

interface HtmlParserPanelProps {
  savedUrls: Set<string>;
  onSaveRecords: (records: LinkedInRecord[]) => void;
  onInspectRecord: (record: LinkedInRecord) => void;
}

const SAMPLE_HTML = `<article data-urn="urn:li:activity:7294810293847123456">
  <div class="update-components-actor">
    <span class="update-components-actor__name">Elena Rostova</span>
    <span class="update-components-actor__description">VP of Platform Engineering at Northstar Cloud</span>
    <span class="update-components-actor__sub-description">2d</span>
  </div>
  <div class="feed-shared-update-v2__description">
    We cut our CI/CD queue times from 28 minutes down to 4 minutes after moving integration tests to ephemeral sandboxes.
    Three changes made the biggest difference:
    1. Deterministic artifact caching keyed by lockfile hash.
    2. Splitting unit suites from browser end-to-end shards.
    3. Eliminating shared staging database bottlenecks.
    Read our architecture notes: https://northstar.example.com/blog/ephemeral-ci
    #platformengineering #devops #softwarearchitecture
  </div>
  <div class="social-details-social-counts">
    <span>412 reactions</span>
    <span>38 comments</span>
    <span>19 reposts</span>
  </div>
</article>`;

export function HtmlParserPanel({
  savedUrls,
  onSaveRecords,
  onInspectRecord,
}: HtmlParserPanelProps) {
  const [sourceUrl, setSourceUrl] = useState('');
  const [rawInput, setRawInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [parsedResult, setParsedResult] = useState<ParseHtmlResponse | null>(null);

  const handleParse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawInput.trim() || loading) return;

    setLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/parse-html', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawInput,
          sourceUrl: sourceUrl.trim() || undefined,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to parse pasted content.');
      }
      setParsedResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Parsing failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              HTML & Copied Feed Parser
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Need to extract posts from a page you already have open in your browser without automating logins? Paste copied page HTML (<code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-xs">outerHTML</code> / View Source) or copied text to normalize it into structured JSON and CSV rows.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setSourceUrl('https://www.linkedin.com/posts/elena-rostova_platformengineering-activity-7294810293847123456');
              setRawInput(SAMPLE_HTML);
            }}
            className="text-xs font-medium text-[#0A66C2] underline decoration-[#0A66C2]/30 underline-offset-4 hover:decoration-[#0A66C2] whitespace-nowrap shrink-0"
          >
            Load Sample HTML
          </button>
        </div>

        <form onSubmit={handleParse} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="parser-source-url"
              className="block text-xs font-medium text-slate-700"
            >
              Source LinkedIn URL (optional)
            </label>
            <input
              id="parser-source-url"
              type="url"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="https://www.linkedin.com/feed/..."
              className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/15"
            />
          </div>

          <div>
            <label
              htmlFor="parser-raw-input"
              className="block text-xs font-medium text-slate-700"
            >
              Raw HTML or Copied Text
            </label>
            <textarea
              id="parser-raw-input"
              rows={8}
              value={rawInput}
              onChange={(e) => setRawInput(e.target.value)}
              placeholder="Paste LinkedIn HTML markup or copied post text here..."
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white p-3 font-mono text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/15"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <span className="text-xs text-slate-500 tabular-nums">
              {rawInput.length.toLocaleString()} characters
            </span>

            <button
              type="submit"
              disabled={loading || !rawInput.trim()}
              className="inline-flex h-10 items-center gap-2 rounded-md bg-[#0A66C2] px-5 text-sm font-medium text-white transition-colors hover:bg-[#004182] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Normalizing Content...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Parse into Structured Records
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}

      {parsedResult && (
        <div className="rounded-lg border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Extracted Output
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                {parsedResult.records.length} record{parsedResult.records.length === 1 ? '' : 's'} detected · {parsedResult.detectedFormat.toUpperCase()} input
              </p>
            </div>

            {parsedResult.records.length > 0 && (
              <button
                type="button"
                onClick={() => onSaveRecords(parsedResult.records)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Bookmark className="h-3.5 w-3.5" />
                Save All to Dataset
              </button>
            )}
          </div>

          {parsedResult.records.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <FileCode2 className="mx-auto h-6 w-6 text-slate-400" />
              <p className="mt-2 text-sm font-medium text-slate-800">
                No LinkedIn items could be identified in the pasted snippet.
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Include the post container text or author details and try again.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {parsedResult.records.map((rec) => {
                const isSaved = savedUrls.has(rec.url) && rec.url !== 'https://www.linkedin.com';
                return (
                  <div key={rec.id} className="px-6 py-5">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className="font-medium text-slate-700">
                            {formatRecordTypeLabel(rec.recordType)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{rec.authorName}</span>
                          {rec.authorHeadline ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{rec.authorHeadline}</span>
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

                    <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
                      {rec.content}
                    </p>

                    <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-500 tabular-nums">
                      {rec.likesCount != null && <span>{rec.likesCount} reactions</span>}
                      {rec.commentsCount != null && <span>{rec.commentsCount} comments</span>}
                      {rec.repostsCount != null && <span>{rec.repostsCount} reposts</span>}
                      {rec.hashtags.length > 0 && (
                        <span>{rec.hashtags.join(' · ')}</span>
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
