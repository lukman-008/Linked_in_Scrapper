import type { LinkedInRecord } from '../types/scraper.ts';

function escapeCsvField(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = Array.isArray(value) ? value.join('; ') : String(value);
  const sanitized = str.replace(/\r?\n/g, ' ');
  if (/[",]/.test(sanitized)) {
    return `"${sanitized.replace(/"/g, '""')}"`;
  }
  return sanitized;
}

export function exportRecordsToCsv(records: LinkedInRecord[]): void {
  if (records.length === 0) return;

  const headers = [
    'id',
    'recordType',
    'source',
    'status',
    'title',
    'authorName',
    'authorHeadline',
    'companyName',
    'location',
    'publishedAt',
    'url',
    'content',
    'hashtags',
    'externalLinks',
    'likesCount',
    'commentsCount',
    'repostsCount',
    'extractedAt',
  ];

  const rows = records.map((rec) =>
    [
      rec.id,
      rec.recordType,
      rec.source,
      rec.status,
      rec.title,
      rec.authorName,
      rec.authorHeadline ?? '',
      rec.companyName ?? '',
      rec.location ?? '',
      rec.publishedAt ?? '',
      rec.url,
      rec.content,
      rec.hashtags,
      rec.externalLinks,
      rec.likesCount ?? '',
      rec.commentsCount ?? '',
      rec.repostsCount ?? '',
      rec.extractedAt,
    ]
      .map(escapeCsvField)
      .join(',')
  );

  const csvContent = [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, `linkharvest-export-${dateStamp()}.csv`);
}

export function exportRecordsToJson(records: LinkedInRecord[]): void {
  if (records.length === 0) return;
  const blob = new Blob([JSON.stringify(records, null, 2)], {
    type: 'application/json;charset=utf-8;',
  });
  triggerDownload(blob, `linkharvest-export-${dateStamp()}.json`);
}

function dateStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function safeExternalHref(rawUrl?: string): string | undefined {
  if (!rawUrl) return undefined;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function formatRecordDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatRecordTypeLabel(type: LinkedInRecord['recordType']): string {
  const labels: Record<LinkedInRecord['recordType'], string> = {
    post: 'Post',
    article: 'Pulse Article',
    profile: 'Profile',
    company: 'Company',
    job: 'Job',
    other: 'Page',
  };
  return labels[type] ?? 'Page';
}

export function formatSourceLabel(source: LinkedInRecord['source']): string {
  const labels: Record<LinkedInRecord['source'], string> = {
    direct_fetch: 'Direct Fetch',
    search_grounding: 'Search Index',
    html_parser: 'HTML Parser',
  };
  return labels[source];
}

export function formatStatusLabel(status: LinkedInRecord['status']): string {
  const labels: Record<LinkedInRecord['status'], string> = {
    extracted: 'Extracted',
    partial_metadata: 'Partial Metadata',
    authwalled: 'Authwalled',
    rate_limited: 'Rate Limited',
    error: 'Error',
  };
  return labels[status];
}
