// The stylesheet parses as written: braces balance, so no rule swallows the ones after it.
// (A misplaced brace once left the iPad block open and unstyled the sheets; browsers don't complain.)
const fs = require('fs');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const css = fs.readFileSync(__dirname + '/../src/app.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""');
let depth = 0, line = 1, neg = 0, maxDepth = 0;
for (const ch of css) {
  if (ch === '\n') line++;
  else if (ch === '{') maxDepth = Math.max(maxDepth, ++depth);
  else if (ch === '}' && --depth < 0 && !neg) neg = line;
}
ok(!neg, neg ? `a closing brace with nothing to close near line ${neg}` : 'no stray closing braces');
ok(depth === 0, `every block is closed (depth at the end: ${depth})`);
ok(maxDepth <= 2, `nothing nests deeper than a rule inside @media (deepest: ${maxDepth})`);
console.log(fails ? `${fails} FAILED` : 'ALL PASSED'); process.exit(fails ? 1 : 0);
