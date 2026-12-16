import {
  BookOpen,
  Database,
  Download,
  FileCode2,
  Link2,
  Menu,
  Search,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { DatasetTablePanel } from './components/DatasetTablePanel.tsx';
import { DiscoverPanel } from './components/DiscoverPanel.tsx';
import { HtmlParserPanel } from './components/HtmlParserPanel.tsx';
import { RecordDetailDrawer } from './components/RecordDetailDrawer.tsx';
import { SetupGuidePanel } from './components/SetupGuidePanel.tsx';
import { UrlExtractorPanel } from './components/UrlExtractorPanel.tsx';
import type { LinkedInRecord } from './types/scraper.ts';
import { exportRecordsToCsv } from './utils/exportData.ts';

type WorkspaceTab = 'discover' | 'extractor' | 'parser' | 'dataset' | 'setup';

const STORAGE_KEY = 'linkharvest_dataset_v1';

const NAV_ITEMS: Array<{
  id: WorkspaceTab;
  label: string;
  icon: typeof Search;
}> = [
  { id: 'discover', label: 'Discover Posts', icon: Search },
  { id: 'extractor', label: 'URL Extractor', icon: Link2 },
  { id: 'parser', label: 'HTML & Text Parser', icon: FileCode2 },
  { id: 'dataset', label: 'Saved Dataset', icon: Database },
  { id: 'setup', label: 'Setup & Docs', icon: BookOpen },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('discover');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [inspectedRecord, setInspectedRecord] = useState<LinkedInRecord | null>(null);

  const [savedRecords, setSavedRecords] = useState<LinkedInRecord[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(savedRecords));
    } catch {
      // Ignore storage quota errors
    }
  }, [savedRecords]);

  const savedUrls = useMemo(
    () => new Set(savedRecords.map((r) => r.url)),
    [savedRecords]
  );

  const handleSaveRecords = (incoming: LinkedInRecord[]) => {
    setSavedRecords((prev) => {
      const byUrl = new Map(prev.map((item) => [item.url, item]));
      for (const rec of incoming) {
        // Avoid collapsing distinct pasted posts that share the generic fallback URL
        if (rec.url === 'https://www.linkedin.com') {
          byUrl.set(rec.id, rec);
        } else {
          byUrl.set(rec.url, rec);
        }
      }
      return Array.from(byUrl.values());
    });
  };

  const handleRemoveRecord = (id: string) => {
    setSavedRecords((prev) => prev.filter((item) => item.id !== id));
  };

  const handleClearAll = () => {
    setSavedRecords([]);
  };

  const handleDirectFetch = async (url: string): Promise<LinkedInRecord | null> => {
    const response = await fetch('/api/extract-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, autoFallback: true }),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || 'Direct fetch failed.');
    }
    const fetched = data.record as LinkedInRecord;
    if (inspectedRecord && inspectedRecord.url === url) {
      setInspectedRecord(fetched);
    }
    if (savedUrls.has(url)) {
      handleSaveRecords([fetched]);
    }
    return fetched;
  };

  const handleRecoverSearch = async (url: string): Promise<void> => {
    const response = await fetch('/api/recover-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || 'Search recovery failed.');
    }
    const recovered = data.record as LinkedInRecord;
    setInspectedRecord(recovered);
    if (savedUrls.has(url)) {
      handleSaveRecords([recovered]);
    }
  };

  const activeNav = NAV_ITEMS.find((item) => item.id === activeTab)!;
  const isInspectedSaved = inspectedRecord
    ? savedRecords.some(
        (r) => r.id === inspectedRecord.id || (inspectedRecord.url !== 'https://www.linkedin.com' && r.url === inspectedRecord.url)
      )
    : false;

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="flex h-14 items-center border-b border-slate-200 px-6">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            LinkHarvest
          </span>
        </div>

        <nav className="flex-1 space-y-1 p-4" aria-label="Workspace navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center justify-between gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-slate-100 text-[#0A66C2]'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.id === 'dataset' && savedRecords.length > 0 && (
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    {savedRecords.length}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-700">
            Login-Free Mode
          </p>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            Uses public search grounding, OpenGraph, JSON-LD, and local browser storage. No LinkedIn credentials required.
          </p>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/30"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col border-r border-slate-200 bg-white">
            <div className="flex h-14 items-center justify-between border-b border-slate-200 px-5">
              <span className="font-display text-lg font-bold tracking-tight text-slate-900">
                LinkHarvest
              </span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100"
                aria-label="Close navigation"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-4">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-slate-100 text-[#0A66C2]'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'dataset' && savedRecords.length > 0 && (
                      <span className="font-mono text-xs text-slate-500 tabular-nums">
                        {savedRecords.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-8 border-b border-slate-200 bg-white px-4 sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-sm">
              <span className="hidden text-slate-400 sm:inline">Workspace</span>
              <span className="hidden text-slate-300 sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="truncate font-display font-semibold text-slate-900">
                {activeNav.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <span className="hidden text-xs text-slate-500 tabular-nums sm:inline">
              {savedRecords.length} saved record{savedRecords.length === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              onClick={() => exportRecordsToCsv(savedRecords)}
              disabled={savedRecords.length === 0}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#0A66C2] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[#004182] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-8">
          {activeTab === 'discover' && (
            <DiscoverPanel
              savedUrls={savedUrls}
              onSaveRecords={handleSaveRecords}
              onInspectRecord={setInspectedRecord}
              onEnrichUrl={handleDirectFetch}
              onSwitchTab={setActiveTab}
            />
          )}

          {activeTab === 'extractor' && (
            <UrlExtractorPanel
              savedUrls={savedUrls}
              onSaveRecords={handleSaveRecords}
              onInspectRecord={setInspectedRecord}
            />
          )}

          {activeTab === 'parser' && (
            <HtmlParserPanel
              savedUrls={savedUrls}
              onSaveRecords={handleSaveRecords}
              onInspectRecord={setInspectedRecord}
            />
          )}

          {activeTab === 'dataset' && (
            <DatasetTablePanel
              records={savedRecords}
              onInspectRecord={setInspectedRecord}
              onRemoveRecord={handleRemoveRecord}
              onClearAll={handleClearAll}
              onGoToDiscover={() => setActiveTab('discover')}
            />
          )}

          {activeTab === 'setup' && <SetupGuidePanel />}
        </main>
      </div>

      <RecordDetailDrawer
        record={inspectedRecord}
        isSaved={isInspectedSaved}
        onClose={() => setInspectedRecord(null)}
        onSave={(rec) => handleSaveRecords([rec])}
        onRemove={handleRemoveRecord}
        onDirectFetch={async (url) => {
          await handleDirectFetch(url);
        }}
        onRecoverSearch={handleRecoverSearch}
      />
    </div>
  );
}
