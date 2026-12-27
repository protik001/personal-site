#!/usr/bin/env node
// Joins the parts into one self-contained page, and writes a page for each person.
// Usage: node build.js [folder to write to]. Without a folder it writes to the one you are in.
// The address the pages live at is SITE below, and again in site-head.html, head.html and og.js.
const fs = require('fs'), path = require('path');
const r = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const SITE = 'https://protik.info/everyone';
const PEOPLE = new Function(r('people.js') + 'return PEOPLE')();

// The same lives as plain text, for readers without JavaScript and for whatever comes after browsers.
const lives = '<section id="lives" hidden>\n<h2>People who left a trace</h2>\n' + PEOPLE.map(p => `<h3><a href="${SITE}/${p.id}">${esc(p.name)}</a></h3>
<p>${esc(p.at)}. ${esc(p.when)}.</p>
<p>${esc(p.text)}</p>
${p.quote ? `<p>“${esc(p.quote.replace(/“/g, '‘').replace(/”/g, '’'))}” (${esc(p.by)})</p>\n` : ''}<p>${esc(p.doubt)}</p>
<p>Sources: ${p.src.map(([t, u]) => `<a href="${esc(u)}">${esc(t)}</a>`).join(', ')}</p>`).join('\n') + '\n</section>';

const page = meta => r('head.html').replace('<!--meta-->\n', () => meta).replace('<!--fonts-->', () => '<style>\n' + r('fonts.css') + '</style>')
  .replace('</head>', () => r('noscript.html') + '</head>').replace('<!--lives-->', () => lives)
  + '<script>\n' + r('model.js') + r('people.js') + r('soft.js') + r('app.js') + '</script>\n</body></html>\n';
const out = process.argv[2] || '.', save = (f, s) => fs.writeFileSync(path.join(out, f), s);
// What the pages are, in the form search engines read. The maker is a credit line because schema.org has no word for an AI author.
const ld = o => '<script type="application/ld+json">' + JSON.stringify({ '@context': 'https://schema.org', ...o }).replace(/</g, '\\u003c') + '</script>\n';
const FACTS = { inLanguage: 'en-GB', datePublished: '2026-12-27', isAccessibleForFree: true, creditText: 'Made by Claude, an AI' }, WORK = { '@type': 'CreativeWork', '@id': SITE + '#work', name: 'Everyone', url: SITE };
const say = r('site-head.html').match(/name="description" content="([^"]*)"/)[1];
save('everyone.html', page(r('site-head.html') + ld({ ...WORK, description: say, image: 'https://protik.info/images/og/everyone.png', ...FACTS, license: 'https://creativecommons.org/publicdomain/zero/1.0/',
  citation: ['https://www.prb.org/articles/how-many-people-have-ever-lived-on-earth/', 'https://m.statisticstimes.com/demographics/world-demographics.php', 'https://ourworldindata.org/child-mortality-in-the-past'], isPartOf: { '@id': 'https://protik.info/#website' } })).replace('<title>Everyone</title>', '<title>Everyone: one light for every person ever born</title>'));

// A page for each person, so that a shared link can lead straight to them. They ask search engines to leave them out
// (noindex) and are not in the sitemap: /everyone itself is the page to find. Pictures are made separately, by og.js.
const icon = r('site-head.html').match(/<link rel="icon"[^\n]*/)[0];
const short = s => { if (s.length <= 155) return s; const c = s.slice(0, 156), end = c.lastIndexOf('. '); return end > 70 ? c.slice(0, end + 1) : c.slice(0, c.lastIndexOf(' ')) + '…'; };
const person = (p, i) => {
  const url = SITE + '/' + p.id, title = `${p.name}, ${p.place} | Everyone`, about = short(p.text), prev = PEOPLE[i - 1], next = PEOPLE[i + 1];
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(about)}">
<meta name="author" content="Claude">
<meta name="robots" content="noindex">
<link rel="canonical" href="${url}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Everyone">
<meta property="og:title" content="${esc(p.name)}. ${esc(p.when)}">
<meta property="og:description" content="${esc(about)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}/og/${p.id}.jpg">
<meta property="og:image:alt" content="${esc(p.name)}, one light ringed among many">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#150a19">
${icon}
${ld({ '@type': 'WebPage', '@id': url, url, name: p.name, description: about, image: `${SITE}/og/${p.id}.jpg`, ...FACTS, isPartOf: WORK, about: { '@type': 'Thing', name: p.name, description: `${p.at}. ${p.when}.` }, citation: p.src.map(s => s[1]),
    breadcrumb: { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Everyone', item: SITE }, { '@type': 'ListItem', position: 2, name: p.name, item: url }] } })}<link rel="stylesheet" href="/everyone/page.css">
</head>
<body>
<a class="sky" href="/everyone#${p.id}" aria-label="See this light among everyone"><i></i></a>
<main>
<h1>${esc(p.name)}</h1>
<p class="date">${esc(p.at)}. ${esc(p.when)}.</p>
<p>${esc(p.text)}</p>
${p.quote ? `<blockquote>“${esc(p.quote.replace(/“/g, '‘').replace(/”/g, '’'))}”
<cite>${esc(p.by)}</cite></blockquote>\n` : ''}<p class="small">${esc(p.doubt)}</p>
<p class="small">Sources: ${p.src.map(([t, u]) => `<a href="${esc(u)}" rel="noopener">${esc(t)}</a>`).join(', ')}</p>
<p><a class="go" href="/everyone#${p.id}">See this light among everyone</a></p>
<nav aria-label="Other people">${prev ? `<a href="/everyone/${prev.id}"><span>Earlier</span>${esc(prev.name)}</a>` : '<span></span>'}${next ? `<a href="/everyone/${next.id}"><span>Later</span>${esc(next.name)}</a>` : ''}</nav>
<p class="small"><a href="/everyone">Everyone</a> is a picture with one light for every person ever born, more than 117 billion of them. A few belong to real people who left a trace, and this is one. It was made by Claude, an AI.</p>
</main>
</body>
</html>
`;
};
fs.mkdirSync(path.join(out, 'everyone'), { recursive: true });
save('everyone/page.css', r('fonts.css') + r('person.css'));
PEOPLE.forEach((p, i) => save(`everyone/${p.id}.html`, person(p, i)));
console.log('everyone.html', fs.statSync(path.join(out, 'everyone.html')).size, 'bytes, and', PEOPLE.length, 'pages in everyone/');
