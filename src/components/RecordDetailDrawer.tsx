import {
  Bookmark,
  Check,
  Copy,
  ExternalLink,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { LinkedInRecord } from '../types/scraper.ts';
import {
  formatRecordDate,
  formatRecordTypeLabel,
  formatSourceLabel,
  formatStatusLabel,
  safeExternalHref,
} from '../utils/exportData.ts';

interface RecordDetailDrawerProps {
  record: LinkedInRecord | null;
  isSaved: boolean;
  onClose: () => void;
  onSave: (record: LinkedInRecord) => void;
  onRemove: (id: string) => void;
  onDirectFetch?: (url: string) => Promise<void>;
  onRecoverSearch?: (url: string) => Promise<void>;
}

export function RecordDetailDrawer({
  record,
  isSaved,
  onClose,
  onSave,
  onRemove,
  onDirectFetch,
  onRecoverSearch,
}: RecordDetailDrawerProps) {
  const [copiedMode, setCopiedMode] = useState<'json' | 'text' | null>(null);
  const [busyAction, setBusyAction] = useState<'fetch' | 'search' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    setActionError(null);
  }, [record?.id]);

  if (!record) return null;

  const safeUrl = safeExternalHref(record.url);

  const handleCopy = async (mode: 'json' | 'text') => {
    const payload =
      mode === 'json'
        ? JSON.stringify(record, null, 2)
        : `${record.title}\nBy ${record.authorName}${record.authorHeadline ? ` (${record.authorHeadline})` : ''}\n${record.url}\n\n${record.content}`;
    await navigator.clipboard.writeText(payload);
    setCopiedMode(mode);
    setTimeout(() => setCopiedMode(null), 1800);
  };

  const handleDirectFetch = async () => {
    if (!onDirectFetch || !safeUrl) return;
    setBusyAction('fetch');
    setActionError(null);
    try {
      await onDirectFetch(safeUrl);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Direct fetch failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRecoverSearch = async () => {
    if (!onRecoverSearch || !safeUrl) return;
    setBusyAction('search');
    setActionError(null);
    try {
      await onRecoverSearch(safeUrl);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Search recovery failed.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/30"
      role="dialog"
      aria-modal="true"
      aria-label="Record details"
    >
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>{formatRecordTypeLabel(record.recordType)}</span>
              <span aria-hidden="true">·</span>
              <span>{formatSourceLabel(record.source)}</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  record.status === 'extracted'
                    ? 'font-medium text-emerald-700'
                    : record.status === 'partial_metadata'
                      ? 'font-medium text-amber-700'
                      : 'font-medium text-rose-700'
                }
              >
                {formatStatusLabel(record.status)}
              </span>
              {record.httpStatus ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">HTTP {record.httpStatus}</span>
                </>
              ) : null}
            </div>
            <h2 className="mt-1 truncate text-lg font-semibold text-slate-900">
              {record.title}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-slate-200 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
            aria-label="Close detail panel"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-6">
          {actionError && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs leading-relaxed text-rose-800"
            >
              {actionError}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-5">
            <div>
              <p className="text-sm font-semibold text-slate-900">{record.authorName}</p>
              {record.authorHeadline ? (
                <p className="mt-0.5 text-xs text-slate-600">{record.authorHeadline}</p>
              ) : null}
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>Published: {formatRecordDate(record.publishedAt)}</span>
                <span aria-hidden="true">·</span>
                <span>Extracted: {formatRecordDate(record.extractedAt)}</span>
                {record.location ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{record.location}</span>
                  </>
                ) : null}
              </div>
            </div>

            {safeUrl ? (
              <a
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open on LinkedIn
              </a>
            ) : null}
          </div>

          {record.extractionNotes ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-700">
              {record.extractionNotes}
            </div>
          ) : null}

          {(record.likesCount != null ||
            record.commentsCount != null ||
            record.repostsCount != null) && (
            <div className="grid grid-cols-3 gap-4 border-b border-slate-100 pb-5">
              <div>
                <p className="text-xs text-slate-500">Reactions</p>
                <p className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                  {record.likesCount ?? '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Comments</p>
                <p className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                  {record.commentsCount ?? '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Reposts</p>
                <p className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                  {record.repostsCount ?? '—'}
                </p>
              </div>
            </div>
          )}

          <div>
            <h3 className="text-xs font-semibold tracking-wide text-slate-500">
              Extracted Content
            </h3>
            <div className="mt-2 whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-4 text-sm leading-relaxed text-slate-800">
              {record.content || 'No body text was exposed for this page.'}
            </div>
          </div>

          {record.hashtags.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold tracking-wide text-slate-500">
                Hashtags
              </h3>
              <p className="mt-1.5 text-sm text-slate-700">
                {record.hashtags.join(' · ')}
              </p>
            </div>
          )}

          {record.externalLinks.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold tracking-wide text-slate-500">
                Referenced External Links
              </h3>
              <ul className="mt-2 space-y-1.5">
                {record.externalLinks.map((link) => {
                  const validHref = safeExternalHref(link);
                  if (!validHref) return null;
                  return (
                    <li key={validHref}>
                      <a
                        href={validHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex max-w-full items-center gap-1.5 truncate font-mono text-xs text-[#0A66C2] hover:underline"
                      >
                        <ExternalLink className="h-3 w-3 shrink-0" />
                        <span className="truncate">{validHref}</span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div>
            <h3 className="text-xs font-semibold tracking-wide text-slate-500">
              Structured JSON Payload
            </h3>
            <pre className="mt-2 max-h-60 overflow-auto rounded-lg border border-slate-200 bg-slate-900 p-4 font-mono text-xs leading-relaxed text-slate-100">
              {JSON.stringify(record, null, 2)}
            </pre>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleCopy('json')}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              {copiedMode === 'json' ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedMode === 'json' ? 'Copied JSON' : 'Copy JSON'}
            </button>

            <button
              type="button"
              onClick={() => handleCopy('text')}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              {copiedMode === 'text' ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedMode === 'text' ? 'Copied Text' : 'Copy Text'}
            </button>

            {onDirectFetch && safeUrl && (
              <button
                type="button"
                onClick={handleDirectFetch}
                disabled={busyAction !== null}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${busyAction === 'fetch' ? 'animate-spin' : ''}`}
                />
                Direct Fetch
              </button>
            )}

            {onRecoverSearch && safeUrl && (
              <button
                type="button"
                onClick={handleRecoverSearch}
                disabled={busyAction !== null}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Search className="h-3.5 w-3.5" />
                {busyAction === 'search' ? 'Recovering...' : 'Recover via Search'}
              </button>
            )}
          </div>

          {isSaved ? (
            <button
              type="button"
              onClick={() => {
                onRemove(record.id);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-rose-200 bg-white px-3.5 py-1.5 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-50 whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Remove from Dataset
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onSave(record)}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#0A66C2] px-4 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#004182] whitespace-nowrap shrink-0"
            >
              <Bookmark className="h-3.5 w-3.5" />
              Save to Dataset
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
