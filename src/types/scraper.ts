export type LinkedInRecordType =
  | 'post'
  | 'article'
  | 'profile'
  | 'company'
  | 'job'
  | 'other';

export type ExtractionSource =
  | 'direct_fetch'
  | 'search_grounding'
  | 'html_parser';

export type ExtractionStatus =
  | 'extracted'
  | 'partial_metadata'
  | 'authwalled'
  | 'rate_limited'
  | 'error';

export interface LinkedInRecord {
  id: string;
  url: string;
  recordType: LinkedInRecordType;
  source: ExtractionSource;
  status: ExtractionStatus;
  title: string;
  authorName: string;
  authorHeadline?: string;
  authorUrl?: string;
  publishedAt?: string;
  content: string;
  summary?: string;
  hashtags: string[];
  externalLinks: string[];
  mediaUrl?: string;
  likesCount?: number | null;
  commentsCount?: number | null;
  repostsCount?: number | null;
  companyName?: string;
  location?: string;
  httpStatus?: number;
  extractionNotes?: string;
  extractedAt: string;
  rawMeta?: Record<string, string>;
}

export interface DiscoverResponse {
  query: string;
  targetType: LinkedInRecordType | 'all';
  records: LinkedInRecord[];
  citations: Array<{ url: string; title?: string }>;
  overview: string;
}

export interface ExtractUrlResponse {
  record: LinkedInRecord;
}

export interface ParseHtmlResponse {
  records: LinkedInRecord[];
  detectedFormat: 'html' | 'text';
}
