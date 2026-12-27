/**
 * Cloudflare Worker for protik.info
 *
 * 0. Forces https and the apex host (http:// and www. → https://protik.info)
 * 1. 301-redirects legacy URLs (/publications, /blog, /sitemap.xml), in the same
 *    single hop as 0, trailing slash ignored, query string kept
 * 2. Serves a clean robots.txt (bypasses Cloudflare's managed injection)
 * 3. Returns markdown when agents send Accept: text/markdown (HTML pages only; llms.txt and
 *    other files pass through untouched). HTML responses carry Vary: Accept to match.
 * 4. Passes everything else through to the ASSETS binding
 * 5. Adds security headers (HSTS, CSP, nosniff, referrer, frame, permissions) to every response
 * 6. Logs AI crawler and AI-agent fetches: structured console line + a row in D1 (METRICS_DB.ai_crawl)
 *
 * NOTE: requires "run_worker_first": true in wrangler.jsonc — without it,
 * Cloudflare serves matching static assets before this worker runs and
 * features 1–3 never execute.
 */

// Legacy URL → canonical URL (301)
const REDIRECTS = {
  '/publications': '/media',
  '/blog': '/ideas',
  '/blog/payments-at-scale-lessons-from-grab': '/ideas/payments-at-scale-lessons-from-grab',
  '/blog/marketplace-lessons-from-ola': '/ideas/marketplace-lessons-from-ola',
  '/sitemap.xml': '/sitemap.website.xml',
  // From the pre-May 2026 site; still in the search index Claude's web search uses (Sep 2026)
  '/about-me': '/about',
};

const CLEAN_ROBOTS_TXT = `# robots.txt for protik.info
# Welcome all crawlers including LLM bots

User-agent: *
Allow: /
Disallow:

Sitemap: https://protik.info/sitemap.website.xml

# LLM crawlers — explicitly welcomed
User-agent: GPTBot
Allow: /

User-agent: ChatGPT-User
Allow: /

User-agent: OAI-SearchBot
Allow: /

User-agent: ClaudeBot
Allow: /

User-agent: Claude-Web
Allow: /

User-agent: Claude-SearchBot
Allow: /

User-agent: Google-Extended
Allow: /

User-agent: Googlebot
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: Perplexity-User
Allow: /

User-agent: Bytespider
Allow: /

User-agent: CCBot
Allow: /

User-agent: Amazonbot
Allow: /

User-agent: Applebot-Extended
Allow: /

User-agent: Applebot
Allow: /

User-agent: meta-externalagent
Allow: /

User-agent: Meta-ExternalFetcher
Allow: /

User-agent: FacebookBot
Allow: /

User-agent: BingBot
Allow: /

User-agent: DuckAssistBot
Allow: /

User-agent: MistralAI-User
Allow: /

User-agent: Manus Bot
Allow: /

User-agent: PetalBot
Allow: /
`;

// AI crawlers and AI-agent fetchers we want to count. Matched case-insensitively against the UA.
// The CPO's leading indicator: hits per bot per week (see ops/metrics.md).
const AI_BOTS = [
  'GPTBot', 'ChatGPT-User', 'OAI-SearchBot', 'ClaudeBot', 'Claude-User', 'Claude-SearchBot', 'anthropic-ai',
  'PerplexityBot', 'Perplexity-User', 'Google-Extended', 'GoogleOther', 'Bytespider', 'CCBot', 'Amazonbot',
  'Applebot-Extended', 'meta-externalagent', 'Meta-ExternalFetcher', 'DuckAssistBot', 'MistralAI-User',
  'cohere-ai', 'YouBot', 'PetalBot',
];
const AI_BOT_RE = new RegExp(AI_BOTS.map(b => b.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&')).join('|'), 'i');

function logAiCrawl(request, env, ctx, status, kind) {
  const ua = request.headers.get('User-Agent') || '';
  const m = ua.match(AI_BOT_RE);
  if (!m) return;
  const bot = AI_BOTS.find(b => b.toLowerCase() === m[0].toLowerCase()) || m[0];
  const path = new URL(request.url).pathname;
  const ts = new Date().toISOString();
  console.log(JSON.stringify({ event: 'ai-crawl', ts, bot, path, status, kind, ua: ua.slice(0, 200) }));
  // Queryable record: D1 (binding METRICS_DB, table ai_crawl). Written after the response is sent.
  if (env.METRICS_DB && ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(
      env.METRICS_DB.prepare('INSERT INTO ai_crawl (ts, bot, path, status, kind, ua) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
        .bind(ts, bot, path, status, kind, ua.slice(0, 200)).run().catch(() => {})
    );
  }
  // Analytics Engine, if the account ever enables it (binding AI_CRAWL).
  if (env.AI_CRAWL && typeof env.AI_CRAWL.writeDataPoint === 'function') {
    try { env.AI_CRAWL.writeDataPoint({ blobs: [bot, path, kind], doubles: [status], indexes: [bot] }); } catch {}
  }
}

// CSP: everything the pages load. 'unsafe-inline' for scripts covers the shared inline script and
// the onclick FAQ toggles; it still blocks script from any other origin. Add a host here before
// embedding anything new (check.js fails on an external script, frame or font host missing from it).
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self' https://cloudflareinsights.com",
  "frame-src https://calendly.com https://www.youtube.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
  'upgrade-insecure-requests',
].join('; ');

// /everyone is a single self-contained file: its fonts are data: URLs and its background worker is
// built from a blob. The pages under it share those fonts. Only they get the two extra sources.
const CSP_EVERYONE = CSP.replace("font-src 'self'", "font-src 'self' data:") + '; worker-src blob:';

const SECURITY_HEADERS = {
  'Strict-Transport-Security': 'max-age=31536000',
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

function withSecurityHeaders(response, pathname = '') {
  const r = new Response(response.body, response);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) r.headers.set(k, v);
  if (pathname === '/everyone' || pathname.startsWith('/everyone/')) r.headers.set('Content-Security-Policy', CSP_EVERYONE);
  return r;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // 0. One 301 to the canonical URL: https, apex host, legacy path mapped (so
    //    http://www.protik.info/blog/ lands on /ideas in a single hop)
    const legacy = REDIRECTS[url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname];
    if (legacy || url.protocol === 'http:' || url.hostname === 'www.protik.info') {
      return withSecurityHeaders(Response.redirect('https://protik.info' + (legacy || url.pathname) + url.search, 301));
    }

    // 1. Serve clean robots.txt
    if (url.pathname === '/robots.txt') {
      return withSecurityHeaders(new Response(CLEAN_ROBOTS_TXT, {
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
        },
      }));
    }

    // 2. Check if the request wants markdown
    const accept = request.headers.get('Accept') || '';
    const wantsMarkdown = accept.includes('text/markdown');

    if (wantsMarkdown) {
      const md = withSecurityHeaders(await handleMarkdownRequest(url, env));
      logAiCrawl(request, env, ctx, md.status, 'markdown');
      return md;
    }

    // 3. Pass everything else through via ASSETS binding (not fetch, which loops through Cloudflare)
    const res = withSecurityHeaders(await env.ASSETS.fetch(request), url.pathname);
    // Every HTML page has a markdown twin at the same URL, so caches must key on Accept
    if ((res.headers.get('Content-Type') || '').includes('text/html')) res.headers.append('Vary', 'Accept');
    logAiCrawl(request, env, ctx, res.status, 'html');
    return res;
  },
};

async function handleMarkdownRequest(url, env) {
  // Fetch the original HTML from local assets (not external fetch). A clean GET: the client's
  // If-None-Match or Range would get a 304 or 206 from ASSETS instead of the whole page.
  const response = await env.ASSETS.fetch(new Request(url.toString()));

  // Only HTML is converted; llms.txt (already markdown), CSS, feeds and images pass through
  if (!response.ok || !(response.headers.get('Content-Type') || '').includes('text/html')) {
    return response;
  }

  const html = await response.text();

  // Extract metadata from HTML
  const title = extractMeta(html, 'title');
  const description = extractMeta(html, 'description');
  const canonical = extractMeta(html, 'canonical');
  const author = extractMeta(html, 'author');

  // Extract JSON-LD structured data
  const jsonLd = extractJsonLd(html);

  // Extract main content (strip nav, footer, scripts, styles)
  const mainContent = htmlToMarkdown(html);

  // Build the markdown response
  const parts = [];

  // YAML frontmatter
  parts.push('---');
  const y = s => decodeEntities(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  if (title) parts.push(`title: "${y(title)}"`);
  if (description) parts.push(`description: "${y(description)}"`);
  if (canonical) parts.push(`url: "${canonical}"`);
  if (author) parts.push(`author: "${y(author)}"`);
  parts.push(`source: "https://protik.info${url.pathname}"`);
  parts.push('---');
  parts.push('');

  // Main content
  parts.push(mainContent);

  // JSON-LD as fenced code block
  if (jsonLd) {
    parts.push('');
    parts.push('## Structured Data');
    parts.push('');
    parts.push('```json');
    parts.push(jsonLd);
    parts.push('```');
  }

  // Navigation links
  parts.push('');
  parts.push('## Site Navigation');
  parts.push('');
  // BUILD:WORKER-NAV (generated by build.js from site-data.json pages — do not edit by hand)
  parts.push('- [Home](https://protik.info/)');
  parts.push('- [About](https://protik.info/about)');
  parts.push('- [Ideas](https://protik.info/ideas)');
  parts.push('- [Speaking](https://protik.info/speaking)');
  parts.push('- [Media (Research, Writing & Press)](https://protik.info/media)');
  parts.push('- [How I work](https://protik.info/working-with-me)');
  parts.push('- [Contact](https://protik.info/contact)');
  parts.push('- [Press Kit](https://protik.info/press)');
  parts.push('- [Coaching](https://protik.info/coaching)');
  parts.push('- [Everyone (one light for every person ever born)](https://protik.info/everyone)');
  parts.push('- [LLM Context](https://protik.info/llms.txt)');
  // /BUILD:WORKER-NAV

  const markdown = parts.join('\n');

  return new Response(markdown, {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'x-markdown-tokens': String(estimateTokens(markdown)),
      'Content-Signal': 'ai-train=yes, search=yes, ai-input=yes',
      'Cache-Control': 'public, max-age=3600',
      'Vary': 'Accept',
    },
  });
}

/**
 * Extract metadata from HTML. Attribute values run to their own closing quote, so an
 * apostrophe inside content="..." does not cut the value short.
 */
function extractMeta(html, type) {
  if (type === 'title') {
    const match = html.match(/<title[^>]*>(.*?)<\/title>/is);
    return match ? match[1].trim() : '';
  }
  if (type === 'description') {
    const match = html.match(/<meta\s+name=["']description["']\s+content=(["'])(.*?)\1/is);
    return match ? match[2].trim() : '';
  }
  if (type === 'canonical') {
    const match = html.match(/<link\s+rel=["']canonical["']\s+href=(["'])(.*?)\1/is);
    return match ? match[2].trim() : '';
  }
  if (type === 'author') {
    const match = html.match(/<meta\s+name=["']author["']\s+content=(["'])(.*?)\1/is);
    return match ? match[2].trim() : '';
  }
  return '';
}

/**
 * Extract JSON-LD from HTML
 */
function extractJsonLd(html) {
  const match = html.match(/<script\s+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!match) return '';
  try {
    const parsed = JSON.parse(match[1]);
    return JSON.stringify(parsed, null, 2);
  } catch {
    return match[1].trim();
  }
}

/**
 * Convert HTML to markdown by stripping non-content elements
 * and converting common HTML tags to markdown equivalents
 */
function htmlToMarkdown(html) {
  let content = html;

  // Remove everything before <body>
  content = content.replace(/[\s\S]*?<body[^>]*>/i, '');
  // Remove everything after </body>
  content = content.replace(/<\/body>[\s\S]*/i, '');

  // Remove nav, footer, script, style, noscript elements
  content = content.replace(/<nav[\s\S]*?<\/nav>/gi, '');
  content = content.replace(/<footer[\s\S]*?<\/footer>/gi, '');
  content = content.replace(/<script[\s\S]*?<\/script>/gi, '');
  content = content.replace(/<style[\s\S]*?<\/style>/gi, '');
  content = content.replace(/<noscript[\s\S]*?<\/noscript>/gi, '');
  content = content.replace(/<iframe[\s\S]*?<\/iframe>/gi, '');
  content = content.replace(/<iframe[^>]*\/>/gi, '');

  // Remove HTML comments
  content = content.replace(/<!--[\s\S]*?-->/g, '');

  // Convert headings
  content = content.replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, (_, inner) => `# ${stripTags(inner).trim()}\n\n`);
  content = content.replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, (_, inner) => `## ${stripTags(inner).trim()}\n\n`);
  content = content.replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, (_, inner) => `### ${stripTags(inner).trim()}\n\n`);
  content = content.replace(/<h4[^>]*>([\s\S]*?)<\/h4>/gi, (_, inner) => `#### ${stripTags(inner).trim()}\n\n`);

  // Convert links
  content = content.replace(/<a\s+[^>]*href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, text) => {
    const cleanText = stripTags(text).trim();
    if (!cleanText) return '';
    // Make relative URLs absolute
    const fullHref = href.startsWith('/') ? `https://protik.info${href}` : href;
    return `[${cleanText}](${fullHref})`;
  });

  // Convert images
  content = content.replace(/<img\s+[^>]*alt=["']([^"']*)["'][^>]*src=["']([^"']*)["'][^>]*\/?>/gi, (_, alt, src) => {
    const fullSrc = src.startsWith('/') ? `https://protik.info${src}` : src;
    return `![${alt}](${fullSrc})`;
  });
  content = content.replace(/<img\s+[^>]*src=["']([^"']*)["'][^>]*alt=["']([^"']*)["'][^>]*\/?>/gi, (_, src, alt) => {
    const fullSrc = src.startsWith('/') ? `https://protik.info${src}` : src;
    return `![${alt}](${fullSrc})`;
  });

  // Convert strong/bold
  content = content.replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, (_, tag, inner) => `**${stripTags(inner).trim()}**`);

  // Convert em/italic
  content = content.replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, (_, tag, inner) => `*${stripTags(inner).trim()}*`);

  // Convert list items
  content = content.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, inner) => `- ${stripTags(inner).trim()}\n`);

  // Convert paragraphs
  content = content.replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, (_, inner) => `${inner.trim()}\n\n`);

  // Convert blockquotes
  content = content.replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, inner) => {
    return stripTags(inner).trim().split('\n').map(line => `> ${line.trim()}`).join('\n') + '\n\n';
  });

  // Convert br tags
  content = content.replace(/<br\s*\/?>/gi, '\n');

  // Remove remaining HTML tags
  content = stripTags(content);

  // Decode HTML entities
  content = decodeEntities(content);

  // Clean up whitespace
  content = content.replace(/\n{3,}/g, '\n\n');
  content = content.replace(/^\s+/gm, '');
  content = content.trim();

  return content;
}

/**
 * Strip all HTML tags from a string
 */
function stripTags(str) {
  return str.replace(/<[^>]*>/g, '');
}

/**
 * Decode HTML entities: numeric ones in full, named ones from the list below (check.js fails
 * if a page uses a named entity missing from it). One pass, so &amp;lt; stays &lt;.
 */
const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', mdash: '—', ndash: '–', hellip: '…',
  rarr: '→', larr: '←', darr: '↓', nearr: '↗', bull: '•', middot: '·', copy: '©', uuml: 'ü',
};
function decodeEntities(str) {
  return str.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z][a-z0-9]*));/gi, (m, dec, hex, name) => {
    const cp = dec ? parseInt(dec, 10) : hex ? parseInt(hex, 16) : -1;
    if (cp >= 0) return cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : m;
  });
}

/**
 * Estimate token count (rough: ~4 chars per token)
 */
function estimateTokens(text) {
  return Math.ceil(text.length / 4);
}
