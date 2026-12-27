#!/usr/bin/env node
// Writes the people out as a readable list. Usage: node list.js > PEOPLE.md
const P = new Function(require('fs').readFileSync(require('path').join(__dirname, 'people.js'), 'utf8') + 'return PEOPLE')();
const md = s => s.replace(/([*_`\[\]<>])/g, '\\$1'), url = u => u.replace(/[()]/g, c => '%' + c.charCodeAt(0).toString(16));
const year = y => y < 0 ? -y + ' BCE' : y + ' CE';
const regions = [...new Set(P.map(p => p.region))].map(r => [r, P.filter(p => p.region === r)]).sort((a, b) => b[1].length - a[1].length);
console.log(`# The people

${P.length} people who left a trace, in the order they were born. This list is made from [src/people.js](src/people.js), so correct a person there and run \`npm run build\`.

Each entry says what is known, then what is not. "Placed at" is the year of birth used to decide where the light goes. It is an estimate unless the entry says it is on record. The years of life are a guess too, unless they are on record, and only decide when the light goes out.

By place: ${regions.map(([r, l]) => `${r} ${l.length}`).join(', ')}.

${P.map(p => `## ${md(p.name)}

*${md(p.at)}. ${md(p.when)}.*

${md(p.text)}
${p.quote ? `\n> “${md(p.quote.replace(/“/g, '‘').replace(/”/g, '’'))}”\n>\n> ${md(p.by)}\n` : ''}
${md(p.doubt)}

Placed at ${year(p.y)}, with ${p.life} years of life.${p.basis ? ' ' + md(p.basis) : ''}

Sources: ${p.src.map(([t, u]) => `[${md(t)}](${url(u)})`).join(', ')}
`).join('\n')}`.trimEnd());
