#!/usr/bin/env node
/**
 * check.js — validation gate for protik.info. Run after build.js, before pushing.
 * Exits non-zero if anything is inconsistent. Usage: node check.js
 */
const fs = require('fs');

const data = JSON.parse(fs.readFileSync('site-data.json', 'utf8'));
const SITE = data.site.url;
const issues = [];
const today = new Date().toISOString().slice(0, 10);
const PAGES = ['index.html', 'about.html', 'speaking.html', 'media.html', 'coaching.html', 'contact.html', 'working-with-me.html', 'ideas.html', 'press.html'];
const { execSync } = require('child_process');
const essayFiles = fs.readdirSync('ideas').filter(f => f.endsWith('.html'));
const BLOCK_RE = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g;

// 1. site-data <-> files parity
const dataSlugs = new Set(data.essays.map(e => e.slug));
for (const f of essayFiles) if (!dataSlugs.has(f.replace('.html', ''))) issues.push(`ideas/${f} not in site-data.json`);
for (const s of dataSlugs) if (!essayFiles.includes(s + '.html')) issues.push(`site-data essay missing file: ${s}`);

// 2. dates
for (const e of data.essays) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.datePublished) || !/^\d{4}-\d{2}-\d{2}$/.test(e.dateModified)) issues.push(`bad date format: ${e.slug}`);
  if (e.dateModified < e.datePublished) issues.push(`dateModified < datePublished: ${e.slug}`);
  if (e.datePublished > today && !e.scheduled) issues.push(`future datePublished without scheduled flag: ${e.slug} (${e.datePublished})`);
}

// 2b. every essay has keywords in site-data (the single source for BlogPosting keywords)
for (const e of data.essays) if (!Array.isArray(e.keywords) || e.keywords.length === 0) issues.push(`site-data essay has no keywords: ${e.slug}`);

// 2b2. every essay has a search title and links to other essays that exist
for (const e of data.essays) {
  if (!e.searchTitle) issues.push(`site-data essay has no searchTitle: ${e.slug}`);
  if (!Array.isArray(e.related) || e.related.length === 0) issues.push(`site-data essay has no related essays: ${e.slug}`);
  else for (const s of e.related) if (s === e.slug || !dataSlugs.has(s)) issues.push(`bad related essay in ${e.slug}: ${s}`);
}

// 2c. page lastmod must not predate the file's last commit (chrome changes count; content changes certainly do)
for (const p of data.pages) {
  const f = p.path === '/' ? 'index.html' : p.path.slice(1) + '.html';
  // last change = today if the file has uncommitted edits (so this catches it before the commit), else its last commit date
  let last = '';
  try {
    const dirty = execSync(`git status --porcelain -- ${f}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    last = dirty ? today : execSync(`git log -1 --format=%cs -- ${f}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {}
  if (last && p.lastmod < last) issues.push(`site-data page ${p.path} lastmod ${p.lastmod} predates last commit ${last}`);
  if (p.lastmod > today) issues.push(`site-data page ${p.path} lastmod in the future`);
}

// 3. JSON-LD validity + Person integrity
const findPersons = (o, out = []) => {
  if (Array.isArray(o)) o.forEach(x => findPersons(x, out));
  else if (o && typeof o === 'object') {
    if (o['@type'] === 'Person' && o.name === 'Protik Roychowdhury') out.push(o);
    Object.values(o).forEach(v => findPersons(v, out));
  }
  return out;
};
for (const f of [...PAGES, ...essayFiles.map(x => 'ideas/' + x)]) {
  const src = fs.readFileSync(f, 'utf8');
  let m, persons = [];
  while ((m = BLOCK_RE.exec(src))) {
    try { persons.push(...findPersons(JSON.parse(m[1]))); }
    catch (err) { issues.push(`invalid JSON-LD in ${f}: ${err.message}`); }
  }
  if (PAGES.includes(f)) {
    if (persons.length !== 1) issues.push(`${f}: ${persons.length} Protik Person nodes (want 1)`);
    else if ((persons[0].sameAs || []).length !== (data.person.sameAs || []).length) issues.push(`${f}: Person sameAs drift`);
  } else if (persons.length < 1) issues.push(`${f}: no Person stub`);
}

// 4. llms.txt / sitemap / feed parity
const llms = fs.readFileSync('llms.txt', 'utf8');
const sm = fs.readFileSync('sitemap.website.xml', 'utf8');
const feed = fs.readFileSync('feed.xml', 'utf8');
for (const e of data.essays) {
  const u = `${SITE}/ideas/${e.slug}`;
  if (!llms.includes(u)) issues.push(`llms.txt missing ${e.slug}`);
  if (!sm.includes(`<loc>${u}</loc>`)) issues.push(`sitemap missing ${e.slug}`);
  if (!feed.includes(`<id>${u}</id>`)) issues.push(`feed missing ${e.slug}`);
}
if (!llms.includes(`${data.essays.length} essays`)) issues.push('llms.txt essay count stale');
for (const p of data.pages) if (!sm.includes(`<loc>${SITE}${p.path === '/' ? '/' : p.path}</loc>`)) issues.push(`sitemap missing page ${p.path}`);

// 4b. everyone: each person in the picture has a page and a preview picture, their page is kept out of search, and no page is left over
{
  const people = new Function(fs.readFileSync('templates/everyone/people.js', 'utf8') + 'return PEOPLE')().map(p => p.id);
  for (const f of ['everyone.html', ...people.map(id => `everyone/${id}.html`)]) {
    const m = fs.existsSync(f) && fs.readFileSync(f, 'utf8').match(/<script type="application\/ld\+json">(.*?)<\/script>/s);
    try { if (JSON.parse(m[1]).url !== `${SITE}/${f.slice(0, -5)}`) issues.push(`${f}: JSON-LD url is wrong`); } catch { issues.push(`${f}: JSON-LD missing or invalid`); }
  }
  for (const id of people) {
    for (const f of [`everyone/${id}.html`, `everyone/og/${id}.jpg`]) if (!fs.existsSync(f)) issues.push(`missing ${f} (see templates/everyone/)`);
    if (sm.includes(`<loc>${SITE}/everyone/${id}</loc>`)) issues.push(`sitemap lists /everyone/${id}, which is noindex`);
    if (fs.existsSync(`everyone/${id}.html`) && !fs.readFileSync(`everyone/${id}.html`, 'utf8').includes('<meta name="robots" content="noindex">')) issues.push(`everyone/${id}.html is not noindex (run templates/everyone/build.js)`);
  }
  if (fs.readFileSync('everyone.html', 'utf8').includes('noindex')) issues.push('everyone.html is noindex: only the pages under it should be');
  for (const f of fs.readdirSync('everyone')) if (f.endsWith('.html') && !people.includes(f.slice(0, -5))) issues.push(`everyone/${f} is nobody in templates/everyone/people.js`);
}

// 5. essays: summary block, og image, alternate links
for (const e of data.essays) {
  const src = fs.readFileSync(`ideas/${e.slug}.html`, 'utf8');
  if (!src.includes('article-summary')) issues.push(`no article-summary: ${e.slug}`);
  if (!fs.existsSync(`images/og/${e.slug}.png`)) issues.push(`missing og png: ${e.slug} (run scripts/gen-og.py)`);
  if (!src.includes(`images/og/${e.slug}.png`)) issues.push(`og:image tag mismatch: ${e.slug}`);
  if (!src.includes('application/atom+xml') || !src.includes('text/markdown')) issues.push(`missing alternate links: ${e.slug}`);
}

// 6. FAQ visible == schema
for (const p of ['about.html', 'speaking.html', 'coaching.html']) {
  const src = fs.readFileSync(p, 'utf8');
  const vis = (src.match(/class="faq-question"/g) || []).length;
  let sch = 0, m;
  while ((m = BLOCK_RE.exec(src))) {
    try { for (const n of (JSON.parse(m[1])['@graph'] || [])) if (n['@type'] === 'FAQPage') sch += n.mainEntity.length; } catch {}
  }
  if (vis !== sch) issues.push(`${p}: visible FAQs (${vis}) != schema (${sch})`);
}

// 7. internal links resolve
const allHtml = [...PAGES, ...essayFiles.map(x => 'ideas/' + x)];
for (const f of allHtml) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m2 of src.matchAll(/href="(\/[a-z0-9-]+(?:\.[a-z]+)?(?:\/[a-z0-9-]+)?)"/g)) {
    const p = m2[1].slice(1);
    if (m2[1] === '/') continue;
    if (!fs.existsSync(p + '.html') && !fs.existsSync(p)) issues.push(`broken link ${m2[1]} in ${f}`);
  }
}

// 8. shared chrome: every page carries all four BUILD zones, no page-level CSS
const ZONES = ['FONTS', 'NAV', 'FOOTER', 'SCRIPTS'];
const chromePages = [...PAGES, '404.html', ...essayFiles.map(x => 'ideas/' + x)];
for (const f of chromePages) {
  const src = fs.readFileSync(f, 'utf8');
  for (const z of ZONES) {
    if (!src.includes(`<!-- BUILD:${z} `) || !src.includes(`<!-- /BUILD:${z} -->`)) issues.push(`${f}: missing BUILD:${z} zone`);
  }
  if (src.includes('<style>')) issues.push(`${f}: page-level <style> block — move it into a named section of styles.css`);
  if (!src.includes('fonts.googleapis.com/css2')) issues.push(`${f}: no font stylesheet link in head`);
  if (!src.includes('rel="preconnect"')) issues.push(`${f}: no font preconnect in head`);
  if (!src.includes('static.cloudflareinsights.com/beacon.min.js')) issues.push(`${f}: analytics beacon missing (run build.js)`);
  const thirdParty = [...src.matchAll(/<script[^>]+src="(https?:\/\/[^"]+)"/g)].map(m => m[1]).filter(u => !u.startsWith('https://static.cloudflareinsights.com/'));
  if (thirdParty.length) issues.push(`${f}: unsanctioned third-party script: ${thirdParty.join(', ')}`);
}

// 8b. the worker's nav list is generated, and the essay BlogPosting matches site-data
const worker = fs.readFileSync('_worker.js', 'utf8');
if (!worker.includes('// BUILD:WORKER-NAV')) issues.push('_worker.js: BUILD:WORKER-NAV markers missing');
for (const p of data.pages) if (!worker.includes(`[${p.title}](${SITE}${p.path === '/' ? '/' : p.path})`)) issues.push(`_worker.js nav missing ${p.path} (run build.js)`);
for (const e of data.essays) {
  const src = fs.readFileSync(`ideas/${e.slug}.html`, 'utf8');
  if (!src.includes(`"dateModified": "${e.dateModified}"`)) issues.push(`essay dateModified drift: ${e.slug} (run build.js)`);
}

// 8c. every class used in the markup has a rule in styles.css (catches CSS dropped in a consolidation)
{
  const cssText = fs.readFileSync('styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const defined = new Set([...cssText.matchAll(/\.([a-zA-Z][\w-]*)/g)].map(m => m[1]));
  const STATE = new Set(['open', 'active']);
  const missing = new Set();
  for (const f of chromePages) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/class="([^"]*)"/g)) for (const c of m[1].split(/\s+/)) if (c && !defined.has(c) && !STATE.has(c) && !c.startsWith('is-')) missing.add(`${c} (${f})`);
  }
  if (missing.size) issues.push(`classes without a rule in styles.css: ${[...missing].slice(0, 8).join(', ')}`);
}

// 9. first paint: nothing rests hidden, fonts are not chained through the CSS
const css = fs.readFileSync('styles.css', 'utf8');
if (/@import/.test(css)) issues.push('styles.css: @import — fonts must load via <link> in the page head');
if (/\.fade-in[^{]*\{[^}]*opacity:\s*0/.test(css)) issues.push('styles.css: .fade-in rests at opacity 0 — content must be visible at first paint');
const cssKb = Buffer.byteLength(css) / 1024;
if (cssKb > 40) issues.push(`styles.css is ${cssKb.toFixed(1)} KB (budget 40 KB)`);
const homeKb = fs.statSync('index.html').size / 1024;
if (homeKb > 40) issues.push(`index.html is ${homeKb.toFixed(1)} KB (budget 40 KB)`);

// 9b. the speaker one-pager is built from current site-data, and the press kit carries that same PDF
{
  const crypto = require('crypto');
  const digest = crypto.createHash('sha256').update(data.person.description + '\n' + JSON.stringify(data.onepager)).digest('hex').slice(0, 16);
  const pdf = fs.readFileSync('protik-roychowdhury-onepager.pdf');
  if (!pdf.includes(`protik.info one-pager ${digest}`)) issues.push('one-pager PDF is stale against site-data.json (run: python3 scripts/gen-onepager.py)');
  if (!fs.readFileSync('press-kit.zip').includes(pdf)) issues.push('press-kit.zip holds a different one-pager PDF (run: python3 scripts/gen-onepager.py)');
}

// 10. the worker, run against the files here: each markdown twin keeps its whole description and
//     has no raw entities, only HTML is converted, HTML varies on Accept, legacy URLs 301 in one hop
async function checkWorker() {
  const { default: worker } = await import('data:text/javascript;base64,' + fs.readFileSync('_worker.js').toString('base64'));
  const TYPES = { html: 'text/html; charset=utf-8', txt: 'text/plain; charset=utf-8', css: 'text/css; charset=utf-8' };
  const ASSETS = { fetch: async req => {
    if (req.headers.has('If-None-Match')) return new Response(null, { status: 304 }); // as ASSETS would, for a cached page
    const p = new URL(req.url).pathname.slice(1);
    const f = [p ? p + '.html' : 'index.html', p].find(x => x && fs.existsSync(x) && fs.statSync(x).isFile());
    return f ? new Response(fs.readFileSync(f), { headers: { 'Content-Type': TYPES[f.split('.').pop()] || 'application/octet-stream' } }) : new Response('not found', { status: 404 });
  } };
  const get = (u, headers = {}) => worker.fetch(new Request(u.startsWith('http') ? u : SITE + u, { headers }), { ASSETS }, { waitUntil() {} });
  const MD = { Accept: 'text/markdown', 'If-None-Match': '"cached-html"' };
  const tail = s => s.replace(/&[#a-z0-9]+;/gi, '').replace(/[^a-z0-9]/gi, '').slice(-16);
  for (const f of allHtml) {
    const path = f === 'index.html' ? '/' : '/' + f.replace(/\.html$/, '');
    const meta = (fs.readFileSync(f, 'utf8').match(/<meta name="description" content="([^"]*)"/) || [])[1] || '';
    const r = await get(path, MD);
    const md = (await r.text()).split('\n## Structured Data')[0];
    const desc = (md.match(/^description: "(.*)"$/m) || [])[1] || '';
    if (r.status !== 200 || !String(r.headers.get('Content-Type')).startsWith('text/markdown')) issues.push(`_worker.js: ${path} as markdown gave ${r.status} ${r.headers.get('Content-Type')}`);
    else if (tail(desc) !== tail(meta)) issues.push(`_worker.js: markdown description cut short on ${path}`);
    const raw = [...new Set(md.match(/&(#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);/gi) || [])];
    if (raw.length) issues.push(`_worker.js: ${path} markdown has raw entities ${raw.join(' ')} (use the character, or add it to ENTITIES)`);
    if (!String((await get(path)).headers.get('Vary')).includes('Accept')) issues.push(`_worker.js: ${path} HTML lacks Vary: Accept`);
  }
  if (await (await get('/llms.txt', MD)).text() !== llms) issues.push('_worker.js: llms.txt is altered when fetched as markdown');
  if (String((await get('/styles.css', MD)).headers.get('Content-Type')).includes('markdown')) issues.push('_worker.js: styles.css converted to markdown');
  // CSP: every external host a page loads (script, frame, stylesheet) is allowed by the worker's policy
  const csp = String((await get('/')).headers.get('Content-Security-Policy') || '');
  if (!csp.includes("object-src 'none'")) issues.push('_worker.js: Content-Security-Policy header missing');
  const directive = d => (csp.split(';').map(s => s.trim()).find(s => s.startsWith(d + ' ')) || '').split(' ');
  for (const f of chromePages) {
    const src = fs.readFileSync(f, 'utf8');
    const loads = [
      ['script-src', /<script[^>]+src="(https?:\/\/[^/"]+)/g],
      ['frame-src', /<iframe[^>]+src="(https?:\/\/[^/"]+)/g],
      ['style-src', /<link rel="stylesheet" href="(https?:\/\/[^/"]+)/g],
    ];
    for (const [d, re] of loads) for (const m of src.matchAll(re)) {
      if (!directive(d).includes(m[1])) issues.push(`${f}: ${m[1]} is not in the CSP ${d} (add it in _worker.js)`);
    }
  }
  // /everyone carries its fonts and its worker inside itself, so it alone needs two more sources
  const own = String((await get('/everyone')).headers.get('Content-Security-Policy') || '');
  if (own !== String((await get('/everyone/onfim')).headers.get('Content-Security-Policy') || '')) issues.push('_worker.js: pages under /everyone/ need the /everyone CSP');
  if (!/font-src [^;]*data:/.test(own) || !own.includes('worker-src blob:')) issues.push('_worker.js: /everyone needs font-src data: and worker-src blob:');
  if (/font-src [^;]*data:/.test(csp)) issues.push('_worker.js: the /everyone CSP leaks onto other pages');
  for (const [from, to] of [['http://www.protik.info/blog/?ref=x', `${SITE}/ideas?ref=x`], ['/publications', `${SITE}/media`], ['/about-me', `${SITE}/about`], ['http://protik.info/about', `${SITE}/about`]]) {
    const r = await get(from);
    if (r.status !== 301 || r.headers.get('Location') !== to) issues.push(`_worker.js: ${from} gave ${r.status} ${r.headers.get('Location')} (want 301 ${to})`);
  }
}

checkWorker().catch(err => issues.push(`_worker.js: check crashed (${err.message})`)).then(() => {
  if (issues.length) {
    console.error(`CHECK FAILED — ${issues.length} issue(s):`);
    [...new Set(issues)].forEach(i => console.error(' - ' + i));
    process.exit(1);
  }
  console.log(`ALL CHECKS PASS ✓  (${data.essays.length} essays, ${allHtml.length} HTML files)`);
});
