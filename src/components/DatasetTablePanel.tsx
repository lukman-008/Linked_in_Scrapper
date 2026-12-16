import {
  Database,
  Download,
  ExternalLink,
  FileJson,
  Search,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { LinkedInRecord, LinkedInRecordType } from '../types/scraper.ts';
import {
  exportRecordsToCsv,
  exportRecordsToJson,
  formatRecordDate,
  formatRecordTypeLabel,
  formatSourceLabel,
  formatStatusLabel,
  safeExternalHref,
} from '../utils/exportData.ts';

interface DatasetTablePanelProps {
  records: LinkedInRecord[];
  onInspectRecord: (record: LinkedInRecord) => void;
  onRemoveRecord: (id: string) => void;
  onClearAll: () => void;
  onGoToDiscover: () => void;
}

const TYPE_FILTERS: Array<{ value: LinkedInRecordType | 'all'; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'post', label: 'Posts' },
  { value: 'article', label: 'Articles' },
  { value: 'profile', label: 'Profiles' },
  { value: 'company', label: 'Companies' },
  { value: 'job', label: 'Jobs' },
];

export function DatasetTablePanel({
  records,
  onInspectRecord,
  onRemoveRecord,
  onClearAll,
  onGoToDiscover,
}: DatasetTablePanelProps) {
  const [searchFilter, setSearchFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState<LinkedInRecordType | 'all'>('all');

  const filtered = useMemo(() => {
    const term = searchFilter.trim().toLowerCase();
    return records.filter((rec) => {
      if (typeFilter !== 'all' && rec.recordType !== typeFilter) return false;
      if (!term) return true;
      return (
        rec.title.toLowerCase().includes(term) ||
        rec.authorName.toLowerCase().includes(term) ||
        rec.content.toLowerCase().includes(term) ||
        rec.url.toLowerCase().includes(term) ||
        rec.hashtags.some((h) => h.toLowerCase().includes(term))
      );
    });
  }, [records, searchFilter, typeFilter]);

  if (records.length === 0) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white px-6 py-16 text-center">
        <Database className="mx-auto h-8 w-8 text-slate-400" />
        <h2 className="mt-3 text-base font-semibold text-slate-900">
          Your extracted dataset is empty
        </h2>
        <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-600">
          Discover public LinkedIn posts, extract specific URLs, or parse copied HTML. Saved records appear here ready for filtering and CSV/JSON export.
        </p>
        <button
          type="button"
          onClick={onGoToDiscover}
          className="mt-5 inline-flex items-center gap-2 rounded-md bg-[#0A66C2] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#004182] whitespace-nowrap shrink-0"
        >
          <Search className="h-4 w-4" />
          Discover Public Posts
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-72 max-w-full">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                placeholder="Filter by author, text, hashtag..."
                className="h-9 w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/15"
              />
            </div>

            <div className="inline-flex flex-wrap items-center gap-1 rounded-md bg-slate-100 p-1">
              {TYPE_FILTERS.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => setTypeFilter(t.value)}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    typeFilter === t.value
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => exportRecordsToCsv(filtered)}
              disabled={filtered.length === 0}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>

            <button
              type="button"
              onClick={() => exportRecordsToJson(filtered)}
              disabled={filtered.length === 0}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <FileJson className="h-3.5 w-3.5" />
              Export JSON
            </button>

            <button
              type="button"
              onClick={onClearAll}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-rose-200 bg-white px-3 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-50 whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear All
            </button>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-4 py-3 font-semibold">Title & Preview</th>
                <th className="px-4 py-3 font-semibold">Author</th>
                <th className="px-4 py-3 font-semibold">Type</th>
                <th className="px-4 py-3 font-semibold">Method</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Reactions</th>
                <th className="px-4 py-3 text-right font-semibold">Extracted</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filtered.map((rec) => {
                const validHref = safeExternalHref(rec.url);
                return (
                  <tr
                    key={rec.id}
                    className="transition-colors hover:bg-slate-50/80"
                  >
                    <td className="max-w-sm px-4 py-3">
                      <button
                        type="button"
                        onClick={() => onInspectRecord(rec)}
                        className="block w-full truncate text-left font-medium text-slate-900 hover:text-[#0A66C2]"
                      >
                        {rec.title}
                      </button>
                      <p className="mt-0.5 truncate text-slate-500">
                        {rec.content || rec.url}
                      </p>
                    </td>
                    <td className="max-w-[160px] truncate px-4 py-3 text-slate-700">
                      {rec.authorName}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                      {formatRecordTypeLabel(rec.recordType)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                      {formatSourceLabel(rec.source)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span
                        className={`font-medium ${
                          rec.status === 'extracted'
                            ? 'text-emerald-700'
                            : rec.status === 'partial_metadata'
                              ? 'text-amber-700'
                              : 'text-rose-700'
                        }`}
                      >
                        {formatStatusLabel(rec.status)}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-slate-700 tabular-nums">
                      {rec.likesCount ?? '—'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-slate-500 tabular-nums">
                      {formatRecordDate(rec.extractedAt)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        {validHref && (
                          <a
                            href={validHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-slate-500 hover:text-[#0A66C2]"
                            aria-label={`Open ${rec.title} on LinkedIn`}
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => onRemoveRecord(rec.id)}
                          className="text-slate-400 hover:text-rose-600"
                          aria-label={`Delete ${rec.title}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                    No saved records match your current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
