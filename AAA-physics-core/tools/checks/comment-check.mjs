// Code hidden after a // comment. A comment put in the middle of a line turns the rest of that line into comment text, so
// the code after it silently stops running (a label never filled, a lap clock never reset, a race drawn wrong). This has
// reached players more than once, so it is checked before every deploy (tools/deploy/gate.sh).
// Every // comment in the game, its servers and the room code is read; for each place in the comment's text where code
// could start, the rest of the text is parsed as JavaScript. If it parses and holds a real statement (an assignment, a
// call, a declaration, an if, a return ...) that ends with ; the comment is reported. Ordinary sentences never parse.
//   node tools/checks/comment-check.mjs           all files       node tools/checks/comment-check.mjs file.js ...   those files
// A comment that really is meant to show code: write it as /* */, or end the line with  // comment-check: ok
import fs from 'node:fs';
import path from 'node:path';
import * as acorn from 'acorn';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const DIRS = ['src', 'server', 'worker', 'tools']; // the tools too: a line lost in a check makes the check pass
const files = process.argv.length > 2 ? process.argv.slice(2).map(f => path.resolve(f)) : DIRS.flatMap(d => walk(path.join(ROOT, d)));
function walk(dir) { if (!fs.existsSync(dir)) return []; return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? (/^(node_modules|cache|out)$/.test(e.name) ? [] : walk(path.join(dir, e.name))) : /\.(m?js)$/.test(e.name) ? [path.join(dir, e.name)] : []); }

const OPTS = { ecmaVersion: 'latest', sourceType: 'module', allowAwaitOutsideFunction: true, allowReturnOutsideFunction: true, allowImportExportEverywhere: true };
const REAL = new Set(['VariableDeclaration', 'IfStatement', 'ReturnStatement', 'ForStatement', 'ForOfStatement', 'ForInStatement', 'WhileStatement', 'FunctionDeclaration', 'ClassDeclaration', 'ThrowStatement', 'TryStatement', 'SwitchStatement']);
const ACT = new Set(['AssignmentExpression', 'CallExpression', 'UpdateExpression', 'AwaitExpression', 'NewExpression']);
// a call counts only written as code is written here, f(...) with no space: "it ({ ... })" in a sentence is not code
const real = (n, t) => REAL.has(n.type) || (n.type === 'ExpressionStatement' && ACT.has(n.expression.type) && !(n.expression.type === 'CallExpression' && t[n.expression.callee.end] !== '(' && t[n.expression.callee.end] !== '?')) || (n.type === 'BlockStatement' && n.body.some(b => real(b, t)));
// the comment's text from `at` on looks like statements: parses, holds a real one, and one of them is closed by ;
function code(text) {
  let ast; try { ast = acorn.parse(text, OPTS); } catch { return false; }
  return ast.body.some(n => real(n, text) && /;\s*$/.test(text.slice(n.start, n.end)));
}
const found = [];
for (const file of files) {
  const src = fs.readFileSync(file, 'utf8'), comments = [];
  try { acorn.parse(src, { ...OPTS, onComment: (block, text, start) => { if (!block) comments.push({ text, start }); } }); }
  catch (e) { found.push(`${path.relative(ROOT, file)}: does not parse: ${e.message}`); continue; }
  for (const c of comments) {
    if (/comment-check: ok/.test(c.text)) continue;
    const t = c.text;
    for (let i = 0; i < t.length; i++) {
      if (i > 0 && !/\s/.test(t[i - 1])) continue; // code starts after a space (or at the comment's start)
      if (!/[$\w([{!'"`]/.test(t[i])) continue;
      if (t.length - i < 8 || !t.includes(';', i)) break;
      if (code(t.slice(i))) { const line = src.slice(0, c.start).split('\n').length; found.push(`${path.relative(ROOT, file)}:${line}: code after a // comment: ${t.slice(i, i + 110).trim()}`); break; }
    }
  }
}
if (found.length) { console.log(found.map(f => 'FAIL ' + f).join('\n')); console.log(found.length + ' found: that code never runs. Put the comment at the end of the line, or use /* */.'); process.exit(1); }
console.log(`ok   no code hidden after a // comment (${files.length} files)`); console.log('all passed');
