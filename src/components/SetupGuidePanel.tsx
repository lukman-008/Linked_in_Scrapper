import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

const CURL_EXTRACT = `curl -X POST http://localhost:3000/api/extract-url \\
  -H "Content-Type: application/json" \\
  -d '{"url": "https://www.linkedin.com/posts/google_today-were-introducing-gemini-titanium-activity-7538997687212199936-DXDQ", "autoFallback": true}'`;

const CURL_DISCOVER = `curl -X POST http://localhost:3000/api/company-posts \\
  -H "Content-Type: application/json" \\
  -d '{"company": "google"}'`;

const NODE_BATCH_SCRIPT = `// batch-extract.mjs — Run automated login-free LinkedIn extraction via LinkHarvest API
const companies = ["google", "openai", "stripe"];

const allPosts = [];
for (const company of companies) {
  const res = await fetch("http://localhost:3000/api/company-posts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ company })
  });
  const data = await res.json();
  if (Array.isArray(data.posts)) allPosts.push(...data.posts);
  await new Promise((r) => setTimeout(r, 1200)); // Polite pacing
}

console.log(JSON.stringify(allPosts, null, 2));`;

export function SetupGuidePanel() {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = async (key: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-semibold text-slate-900">
          Why Traditional LinkedIn Scrapers Fail — And How This Setup Solves It
        </h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600">
          Most LinkedIn scrapers fail because they rely on headless browsers with stored session cookies or direct HTML scraping of gated feeds. LinkedIn responds with HTTP 999 rate gates, login redirects, and frequent DOM class churn, which also risks account restrictions. LinkHarvest avoids login automation completely by combining three compliant, login-free extraction paths.
        </p>

        <div className="mt-6 grid gap-6 border-t border-slate-200 pt-6 md:grid-cols-3">
          <div>
            <p className="text-xs font-semibold text-[#0A66C2]">
              01. Search-Indexed Discovery
            </p>
            <h3 className="mt-1 text-sm font-semibold text-slate-900">
              Query Without Touching Authwalls
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Instead of logging in to search LinkedIn feeds, the Discover engine uses Google Search grounding scoped to public LinkedIn URLs (/posts, /pulse, /in, /company, /jobs) to return real, verified citations and summaries.
            </p>
          </div>

          <div>
            <p className="text-xs font-semibold text-[#0A66C2]">
              02. Structured Permalink Extraction
            </p>
            <h3 className="mt-1 text-sm font-semibold text-slate-900">
              JSON-LD, OpenGraph, and Auto-Fallback
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Public Pulse articles, company pages, and shared posts expose Schema.org JSON-LD and OpenGraph tags. When LinkedIn returns HTTP 999 or an authwall redirect, Auto-Fallback recovers publicly indexed details seamlessly.
            </p>
          </div>

          <div>
            <p className="text-xs font-semibold text-[#0A66C2]">
              03. Raw HTML & Text Normalizer
            </p>
            <h3 className="mt-1 text-sm font-semibold text-slate-900">
              Zero-Cookie Browser Companion
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              For pages you are already reading in your own browser, copy the HTML or post text and paste it into the parser. Server-side DOM cleaning and schema extraction turn messy markup into clean CSV/JSON rows.
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-6 space-y-6">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            Backend API Endpoints
          </h3>
          <p className="mt-1 text-xs text-slate-600">
            All extraction runs through your Express backend routes so you can automate batch jobs or integrate with downstream pipelines.
          </p>
        </div>

        <div className="space-y-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold text-slate-800">
                POST /api/extract-url
              </span>
              <button
                type="button"
                onClick={() => handleCopy('extract', CURL_EXTRACT)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                {copiedKey === 'extract' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy cURL
                  </>
                )}
              </button>
            </div>
            <pre className="mt-1.5 overflow-x-auto rounded-md border border-slate-200 bg-slate-900 p-3.5 font-mono text-xs leading-relaxed text-slate-100">
              {CURL_EXTRACT}
            </pre>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold text-slate-800">
                POST /api/discover
              </span>
              <button
                type="button"
                onClick={() => handleCopy('discover', CURL_DISCOVER)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                {copiedKey === 'discover' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy cURL
                  </>
                )}
              </button>
            </div>
            <pre className="mt-1.5 overflow-x-auto rounded-md border border-slate-200 bg-slate-900 p-3.5 font-mono text-xs leading-relaxed text-slate-100">
              {CURL_DISCOVER}
            </pre>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold text-slate-800">
                Node.js Batch Automation Script
              </span>
              <button
                type="button"
                onClick={() => handleCopy('node', NODE_BATCH_SCRIPT)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                {copiedKey === 'node' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Script
                  </>
                )}
              </button>
            </div>
            <pre className="mt-1.5 overflow-x-auto rounded-md border border-slate-200 bg-slate-900 p-3.5 font-mono text-xs leading-relaxed text-slate-100">
              {NODE_BATCH_SCRIPT}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
