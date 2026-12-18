// Code hidden behind a note: a line where `// ...` is followed by what looks like code (an edit that put a note in the
// middle of an existing line turns the rest of that line into part of the note, and it silently stops running; this
// broke the online count on 14 Dec 2026). Checks the lines added since a commit (default: the live branch on GitHub).
//   node tools/deploy/notes-scan.mjs [base] [head]  exit code 1 = a line to look at before deploying
import { execSync } from 'node:child_process';
const base = process.argv[2] || 'origin/live-admin', head = process.argv[3] || ''; // head: a commit to scan instead of the working files
const diff = execSync(`git diff -U0 ${base} ${head} -- '*.js' '*.mjs' '*.html'`, { encoding: 'utf8', maxBuffer: 64 << 20 });
// the note part of a line: from the first // that is not inside quotes or a regular expression's slashes
function note(line) {
  let q = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === "'" || c === '"' || c === '`') { q = c; continue; }
    if (c === '/' && line[i + 1] === '/' && line[i - 1] !== ':' && line[i - 1] !== '\\') return line.slice(i + 2);
  }
  return null;
}
const CODE = /(;\s*$|\}\s*$|\b(if|while|for)\s*\(|\b(const|let)\s+\w+\s*=|\breturn\s+[\w({]|\belse\s*(\{|if\b)|\bthis\.\w+\s*[.(=]|\w+\([^)]*\)\s*;)/;
let file = '', n = 0, hits = 0;
for (const l of diff.split('\n')) {
  if (l.startsWith('+++ ')) { file = l.slice(6); continue; }
  const h = l.match(/^@@ .*\+(\d+)/); if (h) { n = +h[1]; continue; }
  if (!l.startsWith('+') || l.startsWith('+++')) continue;
  const text = l.slice(1), c = note(text);
  if (c != null && text.trim().slice(0, 2) !== '//' && CODE.test(c)) { hits++; console.log(`${file}:${n}  code after a note? ${text.trim().slice(0, 200)}`); }
  n++;
}
console.log(hits ? `${hits} line(s) to look at` : 'no code hidden behind a note'); process.exit(hits ? 1 : 0);
