#!/usr/bin/env node
// Joins the parts into one self-contained page. Usage: node build.js [folder to write everyone.html to]
const fs = require('fs'), path = require('path');
const r = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const PEOPLE = new Function(r('people.js') + 'return PEOPLE')();

// The same lives as plain text, for readers without JavaScript and for whatever comes after browsers.
const lives = '<section id="lives" hidden>\n<h2>People who left a trace</h2>\n' + PEOPLE.map(p => `<h3>${esc(p.name)}</h3>
<p>${esc(p.at)}. ${esc(p.when)}.</p>
<p>${esc(p.text)}</p>
${p.quote ? `<p>“${esc(p.quote.replace(/“/g, '‘').replace(/”/g, '’'))}” (${esc(p.by)})</p>\n` : ''}<p>${esc(p.doubt)}</p>
<p>Sources: ${p.src.map(([t, u]) => `<a href="${esc(u)}">${esc(t)}</a>`).join(', ')}</p>`).join('\n') + '\n</section>';

const page = (meta, tail) => r('head.html').replace('<!--meta-->\n', () => meta).replace('<!--fonts-->', () => '<style>\n' + r('fonts.css') + '</style>')
  .replace('</head>', () => r('noscript.html') + '</head>').replace('<!--lives-->', () => lives)
  + '<script>\n' + r('model.js') + r('people.js') + r('app.js') + '</script>\n' + tail + '</body></html>\n';
const out = process.argv[2] || __dirname, save = (f, s) => { fs.writeFileSync(path.join(out, f), s); console.log(f, Buffer.byteLength(s), 'bytes'); };
save('everyone.html', page(r('site-head.html'), ''));
if (!process.argv[2]) save('index.html', page(r('artifact-head.html'), r('hot.html')).replace(' download="everyone.html"', ' target="_blank" rel="noopener"')); // the private viewer blocks downloads
