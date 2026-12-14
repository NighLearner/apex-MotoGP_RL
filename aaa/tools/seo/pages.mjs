// Writes the plain pages search engines read: /how-to-play/, /circuits/, one page per circuit, sitemap.xml and
// robots.txt, all into public/ so vite copies them as they are. Run: node tools/seo/pages.mjs (the build runs it first).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NEWS } from '../../src/news.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const PUB = ROOT + 'public/';
const SITE = 'https://browsergp.com';
const DISCORD = 'https://discord.gg/GGP3eyQqHW';
const SAME_AS = [DISCORD, 'https://www.instagram.com/browsergp/', 'https://x.com/Honkpopstudio'];
const DAY = new Date().toISOString().slice(0, 10);

const index = JSON.parse(readFileSync(PUB + 'circuits/index.json', 'utf8')).circuits;
const circuits = index.map(c => ({ ...c, pts: JSON.parse(readFileSync(PUB + 'circuits/' + c.file, 'utf8')).pts }));
const teams = JSON.parse(readFileSync(PUB + 'teams.json', 'utf8'));
const real = circuits.filter(c => c.firstGrandPrix), made = circuits.filter(c => !c.firstGrandPrix);

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const km = c => c.lengthKm.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
const dir = c => c.direction === 'anticlockwise' ? 'anticlockwise' : 'clockwise';

function outline(c, w = 640, h = 420) {
  const pts = c.pts.map(p => [p[0], p[1]]);
  const minX = Math.min(...pts.map(p => p[0])), maxX = Math.max(...pts.map(p => p[0]));
  const minZ = Math.min(...pts.map(p => p[1])), maxZ = Math.max(...pts.map(p => p[1]));
  const s = Math.min((w - 40) / (maxX - minX || 1), (h - 40) / (maxZ - minZ || 1));
  const ox = (w - (maxX - minX) * s) / 2, oz = (h - (maxZ - minZ) * s) / 2;
  const step = Math.max(1, Math.floor(pts.length / 400));
  const d = pts.filter((_, i) => i % step === 0).map((p, i) => (i ? 'L' : 'M') + ((p[0] - minX) * s + ox).toFixed(1) + ' ' + ((p[1] - minZ) * s + oz).toFixed(1)).join('') + 'Z';
  return `<svg class="map" viewBox="0 0 ${w} ${h}" role="img" aria-label="Outline of ${esc(c.name)}"><path d="${d}"/></svg>`;
}

const CSS = `
  :root { color-scheme: dark; }
  body { margin: 0; background: #0a0b12; color: #f4f3ef; font: 17px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif; }
  header, main, footer { max-width: 980px; margin: 0 auto; padding: 0 24px; }
  header { display: flex; align-items: center; justify-content: space-between; padding-top: 22px; }
  .logo { font: italic 900 26px/1 Archivo, system-ui, sans-serif; letter-spacing: .01em; color: #f4f3ef; text-decoration: none; }
  .logo b { color: #e8112d; }
  header { flex-wrap: wrap; gap: 8px; }
  nav a { color: #cfcdc6; margin-left: 18px; text-decoration: none; font-size: 15px; }
  nav a:hover { color: #fff; }
  h1 { font: italic 900 clamp(34px, 6vw, 58px)/1.05 Archivo, system-ui, sans-serif; margin: 7vh 0 .35em; }
  h2 { font: 800 24px/1.2 Archivo, system-ui, sans-serif; margin: 2.2em 0 .5em; }
  p, li, td { color: #cfcdc6; }
  a { color: #f4f3ef; }
  .lead { font-size: 20px; max-width: 60ch; }
  .play { display: inline-block; margin: 18px 0 8px; padding: 14px 28px; border-radius: 10px; background: #ffd23f; color: #0a0b12; font: italic 900 20px/1 Archivo, system-ui, sans-serif; text-decoration: none; }
  .play:hover { background: #fff; }
  .map { width: 100%; max-width: 640px; height: auto; display: block; margin: 24px 0; }
  .map path { fill: none; stroke: #ffd23f; stroke-width: 6; stroke-linejoin: round; }
  table { border-collapse: collapse; margin: 12px 0; }
  td { padding: 6px 22px 6px 0; border-bottom: 1px solid #23242c; }
  td:first-child { color: #8d8b84; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 16px; padding: 0; list-style: none; }
  .grid a { display: block; text-decoration: none; background: #14151d; border: 1px solid #23242c; border-radius: 12px; overflow: hidden; }
  .grid a:hover { border-color: #ffd23f; }
  .grid img { width: 100%; height: auto; display: block; }
  .grid span { display: block; padding: 10px 14px 12px; color: #f4f3ef; font-weight: 700; }
  .grid small { display: block; color: #8d8b84; font-weight: 400; }
  kbd { background: #1c1d26; border: 1px solid #33343e; border-radius: 6px; padding: 1px 8px; font: 600 14px ui-monospace, monospace; color: #f4f3ef; }
  footer { padding: 8vh 24px 6vh; color: #8d8b84; font-size: 14px; }
  footer a { color: #8d8b84; margin-right: 16px; }
`;

function page({ path, title, desc, body, ld }) {
  const url = SITE + path;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<meta name="theme-color" content="#0a0b12">
<link rel="icon" type="image/png" href="/favicon.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Browser GP">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}/og.jpg">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${SITE}/og.jpg">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:ital,wght@0,800;1,900&display=swap">
<style>${CSS}</style>
<script type="application/ld+json">${JSON.stringify(ld)}</script>
</head>
<body>
<header><a class="logo" href="/">BROWSER <b>GP</b></a><nav><a href="/circuits/">Circuits</a><a href="/multiplayer/">Multiplayer</a><a href="/how-to-play/">How to play</a><a href="/leaderboard">Leaderboards</a><a href="/news/">Updates</a></nav></header>
<main>
${body}
</main>
<footer><a href="/">Play Browser GP</a><a href="/f1-game-online/">F1 game online</a><a href="/multiplayer/">Multiplayer</a><a href="/circuits/">All circuits</a><a href="/how-to-play/">How to play</a><a href="/leaderboard">Leaderboards</a><a href="/news/">Updates</a><a href="/press/">Press kit</a><a href="${DISCORD}">Discord</a><a href="/privacy">Privacy</a><br>Browser GP is a free racing game made by an independent developer at browsergp.com. It is not an official Formula 1 product.</footer>
</body>
</html>
`;
}

const crumbs = list => ({ '@type': 'BreadcrumbList', itemListElement: list.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + path })) });
const write = (path, html) => { const dir = PUB + path.replace(/^\//, ''); mkdirSync(dir, { recursive: true }); writeFileSync(dir + 'index.html', html); };

function card(c) {
  return `<li><a href="/circuits/${c.id}/"><img src="/tracks/${c.id}.webp" alt="${esc(c.name)} in Browser GP" width="360" height="240" loading="lazy"><span>${esc(c.name)}<small>${esc(c.country === 'Speedway' || !c.firstGrandPrix ? 'Made for Browser GP' : c.country)} · ${km(c)} km</small></span></a></li>`;
}

// one page per circuit
for (const c of circuits) {
  const isReal = !!c.firstGrandPrix;
  const others = circuits.filter(o => o.id !== c.id && !!o.firstGrandPrix === isReal).slice(0, 6);
  const rows = [['Circuit', c.fullName || c.name], isReal && ['Place', `${c.city ? c.city + ', ' : ''}${c.country}`], ['Length', km(c) + ' km'],
    c.turns && ['Corners', c.turns], ['Direction', dir(c)], isReal && ['First Grand Prix', c.firstGrandPrix]].filter(Boolean);
  const about = isReal
    ? `${esc(c.fullName || c.name)} is a ${km(c)} km ${dir(c)} circuit${c.turns ? ` with ${c.turns} corners` : ''} in ${c.city ? esc(c.city) + ', ' : ''}${esc(c.country)}. It first held a Grand Prix in ${c.firstGrandPrix}. In Browser GP you can race it against AI cars, set a time on its leaderboard or open a room and race your friends on it, free and with nothing to install.`
    : `${esc(c.name)} is a ${km(c)} km circuit made for Browser GP, built to be quick and easy to learn. Race it against AI cars, chase a time on its leaderboard or race your friends on it in a room, free and with nothing to install.`;
  write(`/circuits/${c.id}/`, page({
    path: `/circuits/${c.id}/`,
    title: `${c.name} in Browser GP: race it free in your browser`,
    desc: isReal ? `Race ${c.fullName || c.name} (${c.country}, ${km(c)} km) in Browser GP, the free 3D racing game in your browser. AI opponents, leaderboards and rooms with friends.`
                 : `Race ${c.name} (${km(c)} km) in Browser GP, the free 3D racing game in your browser. AI opponents, leaderboards and rooms with friends.`,
    ld: { '@context': 'https://schema.org', '@graph': [crumbs([['Browser GP', '/'], ['Circuits', '/circuits/'], [c.name, `/circuits/${c.id}/`]])] },
    body: `<h1>${esc(c.name)}</h1>
<p class="lead">${about}</p>
<a class="play" href="/?circuit=${c.id}">Race ${esc(c.name)} now</a>
${outline(c)}
<table>${rows.map(([k, v]) => `<tr><td>${k}</td><td>${esc(v)}</td></tr>`).join('')}</table>
<p><a href="/leaderboard?c=${c.id}">Fastest laps on ${esc(c.name)}</a></p>
<h2>More circuits</h2>
<ul class="grid">${others.map(card).join('')}</ul>
<p><a href="/circuits/">See all ${circuits.length} circuits</a></p>`
  }));
}

// the list of circuits
write('/circuits/', page({
  path: '/circuits/',
  title: `All ${circuits.length} circuits in Browser GP: free racing in your browser`,
  desc: `Every circuit in Browser GP: ${real.length} real-world circuits such as ${real.slice(0, 4).map(c => c.name).join(', ')} and ${made.length} made for the game. Free, nothing to install.`,
  ld: { '@context': 'https://schema.org', '@graph': [crumbs([['Browser GP', '/'], ['Circuits', '/circuits/']]),
    { '@type': 'ItemList', itemListElement: circuits.map((c, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}/circuits/${c.id}/`, name: c.name })) }] },
  body: `<h1>Circuits</h1>
<p class="lead">Browser GP has ${circuits.length} circuits: ${real.length} real-world Grand Prix circuits drawn from map data, and ${made.length} made for the game. Pick one to see it, then race it in your browser.</p>
<a class="play" href="/">Play Browser GP</a>
<h2>Real-world circuits</h2>
<ul class="grid">${real.map(card).join('')}</ul>
<h2>Made for Browser GP</h2>
<ul class="grid">${made.map(card).join('')}</ul>`
}));

// how to play
const FAQ = [
  ['Is Browser GP free?', 'Yes. Browser GP is free to play at browsergp.com. There is nothing to buy and no account is needed.'],
  ['Do I need to download anything?', 'No. The game runs in your web browser. Open browsergp.com in a current desktop browser such as Chrome or Edge and press Enter.'],
  ['How do I race my friends?', 'Open Multiplayer, make a room and send your friends the room code or the invite link. Quick Match puts you in a public room with other players.'],
  ['Can I play with a controller?', 'Yes. Plug in or connect a gamepad and the game picks it up. The triggers are throttle and brake, and the left stick steers.'],
  ['Can I play on my phone?', 'Yes. On a phone or tablet the game shows touch buttons for steering, throttle and brake. A computer with a keyboard or a controller gives the best experience.'],
  ['Is Browser GP an official Formula 1 game?', 'No. Browser GP is an independent game made by one developer. It is not connected to Formula 1 or any team.'],
  ['What is the official Browser GP website?', 'The game is at browsergp.com. Other sites that copy or embed the game are not run by us.']
];
const KEYS = [['Throttle', 'W or Up arrow'], ['Brake', 'S or Down arrow'], ['Steer', 'A / D or Left / Right arrows'], ['Back on the road', 'R'],
  ['Next camera', 'C'], ['Track map', 'N'], ['Driving line', 'L'], ['Look back (hold)', 'Q'], ['Sound', 'M'], ['Pause', 'Esc']];
write('/how-to-play/', page({
  path: '/how-to-play/',
  title: 'How to play Browser GP: controls, modes and tips',
  desc: 'Browser GP controls for keyboard, controller and phone, the game modes (Grand Prix, Multiplayer, time trial, today\'s track) and answers to common questions.',
  ld: { '@context': 'https://schema.org', '@graph': [crumbs([['Browser GP', '/'], ['How to play', '/how-to-play/']]),
    { '@type': 'FAQPage', mainEntity: FAQ.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }] },
  body: `<h1>How to play Browser GP</h1>
<p class="lead">Browser GP is a free 3D racing game you play in your browser at browsergp.com. Pick a team, pick a circuit and race AI cars or real players. There is nothing to install.</p>
<a class="play" href="/">Play now</a>
<h2>Keyboard controls</h2>
<table>${KEYS.map(([a, k]) => `<tr><td>${a}</td><td>${k.split(' or ').map(x => `<kbd>${esc(x)}</kbd>`).join(' or ')}</td></tr>`).join('')}</table>
<p>You can change every driving key in Settings, under Keys.</p>
<h2>Controller and phone</h2>
<p>A gamepad works as soon as you connect it: the triggers are throttle and brake, and the left stick steers. On a phone or tablet the game shows touch buttons for steering, throttle and brake.</p>
<h2>Game modes</h2>
<ul>
<li><b>Grand Prix</b>: race AI cars on any circuit. You choose the circuit, the team and how many laps.</li>
<li><b>Multiplayer</b>: Quick Match, open races that start on a timer, or a private room with a code for your friends. <a href="/multiplayer/">How multiplayer works</a>.</li>
<li><b>Time trial</b>: you against the clock with your best lap as a ghost car. Clean laps go on the circuit's leaderboard.</li>
<li><b>Today's track</b>: one circuit for everyone each day, with its own leaderboard and weekly points.</li>
<li><b>Leaderboards</b>: the fastest clean lap of every driver on each circuit. <a href="/leaderboard">See them here</a>.</li>
</ul>
<h2>Driving levels</h2>
<p>Settings has three driving levels. Beginner helps with braking and steering and puts you back on the road if you go off. Standard gives less help. Pro gives none. Start on Beginner, then move up as your laps get cleaner.</p>
<h2>Teams</h2>
<p>There are ${teams.length} teams to drive for: ${teams.map(t => esc(t.name)).join(', ')}. You can also change your car's colours in the team screen.</p>
<h2>Questions</h2>
${FAQ.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('\n')}
<h2>Circuits</h2>
<ul class="grid">${real.slice(0, 6).map(card).join('')}</ul>
<p><a href="/circuits/">See all ${circuits.length} circuits</a></p>`
}));


const faqHtml = list => list.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('\n');
const faqLd = list => ({ '@type': 'FAQPage', mainEntity: list.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) });

// F1-style racing in the browser: the page for people searching for an F1 game they can play online
const F1_FAQ = [
  ['Is there a free F1 game I can play in my browser?', 'Yes. Browser GP is a free 3D Formula-style racing game that runs in your browser at browsergp.com. There is no download, no account and nothing to pay.'],
  ['Does Browser GP have real F1 circuits?', `Yes. It has ${real.length} real-world Grand Prix circuits, including ${real.slice(0, 6).map(c => c.name).join(', ')}, drawn from map data, plus ${made.length} circuits made for the game.`],
  ['Can I race my friends online?', 'Yes. Make a room in Multiplayer and send your friends the code or the invite link, or use Quick Match to race other players.'],
  ['Is it an official Formula 1 game?', 'No. Browser GP is an independent game made by one developer and is not connected to Formula 1.'],
  ['Does it work on a phone?', 'Yes, with touch buttons for steering, throttle and brake. It plays best on a computer with a keyboard or a controller.']
];
write('/f1-game-online/', page({
  path: '/f1-game-online/',
  title: 'Free F1 racing game online: play in your browser, no download | Browser GP',
  desc: `Play a free Formula-style racing game online. ${real.length} real circuits, ${teams.length} teams, AI opponents and multiplayer rooms, straight in your browser with no download.`,
  ld: { '@context': 'https://schema.org', '@graph': [crumbs([['Browser GP', '/'], ['F1 game online', '/f1-game-online/']]), faqLd(F1_FAQ)] },
  body: `<h1>A free F1 racing game you play in your browser</h1>
<p class="lead">Browser GP puts open-wheel racing in a browser tab: ${real.length} real Grand Prix circuits, ${teams.length} teams, AI opponents that race each other, and rooms to race your friends. Open the page and drive. No download, no account, no cost.</p>
<a class="play" href="/">Play Browser GP free</a>
<h2>What you get</h2>
<ul>
<li><b>Real circuits</b>: ${real.map(c => `<a href="/circuits/${c.id}/">${esc(c.name)}</a>`).join(', ')}.</li>
<li><b>Racing against AI</b>: Easy, Normal, Hard and Pro opponents, from one car to a full grid.</li>
<li><b>Multiplayer</b>: Quick Match, open races on a timer, and private rooms with a code. <a href="/multiplayer/">How it works</a>.</li>
<li><b>Leaderboards</b>: the fastest clean lap on every circuit, plus one track for everyone each day. <a href="/leaderboard">See the times</a>.</li>
<li><b>Your way to drive</b>: keyboard, controller or touch, three driving levels and assists you can switch on and off. <a href="/how-to-play/">Controls</a>.</li>
<li><b>Replays and your own paint</b>: watch races again and change your car's colours.</li>
</ul>
<h2>Start in three steps</h2>
<ol><li>Open <a href="/">browsergp.com</a> and press Enter.</li><li>Pick Grand Prix, a circuit and a team.</li><li>Hold W or the Up arrow to go, steer with A and D, and brake with S.</li></ol>
<h2>Circuits to try first</h2>
<ul class="grid">${real.slice(0, 8).map(card).join('')}</ul>
<h2>Questions</h2>
${faqHtml(F1_FAQ)}`
}));

// multiplayer
const MP_FAQ = [
  ['How do I play Browser GP with friends?', 'Open Multiplayer and make a room. Send your friends the four-letter room code or the invite link. When everyone is in, the room leader starts the race.'],
  ['Is multiplayer free?', 'Yes. Rooms, Quick Match and open races are all free, with no account needed. You can choose a name in the room.'],
  ['How many players fit in a room?', 'Up to eight players. The room leader can add AI cars to fill the grid.'],
  ['Can I race strangers?', 'Yes. Quick Match puts you in a public race with other players, and open races start on a timer for anyone who joins.'],
  ['Can I talk to the other players?', 'Every room has a chat. Rude words are masked.']
];
write('/multiplayer/', page({
  path: '/multiplayer/',
  title: 'Multiplayer racing game in your browser: race friends free | Browser GP',
  desc: 'Race your friends online for free in Browser GP: make a room, share the code or link, add AI cars, chat, and race on real circuits. Quick Match for public races. No download.',
  ld: { '@context': 'https://schema.org', '@graph': [crumbs([['Browser GP', '/'], ['Multiplayer', '/multiplayer/']]), faqLd(MP_FAQ)] },
  body: `<h1>Race your friends in your browser</h1>
<p class="lead">Browser GP has free online multiplayer with nothing to install. Make a room, send the link, and race on real circuits in a minute.</p>
<a class="play" href="/">Open Browser GP</a>
<h2>Three ways to race people</h2>
<ul>
<li><b>Private room</b>: make a room, share its code or invite link, pick the circuit, the laps and the AI cars, then start when everyone is ready. Everyone drives freely while the others load, then the lights come on together.</li>
<li><b>Quick Match</b>: one button puts you in a public race with other players, or starts right away with AI cars.</li>
<li><b>Open races</b>: public races that start on a timer. Join the next one from the main menu.</li>
</ul>
<h2>In the room</h2>
<ul><li>Up to eight players, with AI cars to fill the grid.</li><li>Chat with everyone in the room.</li><li>The room leader picks the circuit, the race length and the rules, and can remove a player before the race.</li><li>Cars touch and slipstream each other, with your ping shown beside each name.</li></ul>
<h2>Questions</h2>
${faqHtml(MP_FAQ)}`
}));

// updates, from the game's own What's new list
write('/news/', page({
  path: '/news/',
  title: 'Browser GP updates: what is new in the game',
  desc: `The latest changes in Browser GP: ${NEWS.slice(0, 3).map(n => n.title.toLowerCase()).join(', ')} and more.`,
  ld: { '@context': 'https://schema.org', '@graph': [crumbs([['Browser GP', '/'], ['Updates', '/news/']])] },
  body: `<h1>Updates</h1>
<p class="lead">What has changed in Browser GP lately, newest first.</p>
${NEWS.map(n => `<h2>${esc(n.title)}</h2><p><small>${esc(n.date)} 2026</small></p>${n.img ? `<img src="/news/${n.img}-s.webp" alt="${esc(n.title)} in Browser GP" width="480" loading="lazy" style="max-width:100%;border-radius:12px">` : ''}<p>${esc(n.text)}</p>`).join('\n')}
<a class="play" href="/">Play the latest version</a>`
}));

// press kit
write('/press/', page({
  path: '/press/',
  title: 'Browser GP press kit: facts, pictures and contact',
  desc: 'Facts, pictures and contact details for writing about Browser GP, the free 3D racing game that runs in your browser.',
  ld: { '@context': 'https://schema.org', '@graph': [crumbs([['Browser GP', '/'], ['Press kit', '/press/']])] },
  body: `<h1>Press kit</h1>
<p class="lead">Browser GP is a free 3D racing game that runs in a web browser at browsergp.com. It was built by one independent developer and first went online in November 2026.</p>
<h2>Facts</h2>
<table>
<tr><td>Name</td><td>Browser GP</td></tr>
<tr><td>Website</td><td><a href="/">browsergp.com</a> (the only official address)</td></tr>
<tr><td>Price</td><td>Free, no account needed</td></tr>
<tr><td>Plays on</td><td>Desktop browsers (keyboard or controller), phones and tablets (touch)</td></tr>
<tr><td>Circuits</td><td>${real.length} real-world Grand Prix circuits and ${made.length} made for the game</td></tr>
<tr><td>Teams</td><td>${teams.length}</td></tr>
<tr><td>Modes</td><td>Grand Prix against AI, multiplayer rooms, Quick Match, time trial, today's track, leaderboards, replays</td></tr>
<tr><td>Players</td><td>More than 200,000 people opened the game in its first weeks (as of 14 December 2026)</td></tr>
</table>
<h2>Pictures</h2>
<p>Free to use when writing about the game.</p>
<ul class="grid">${['og', ...NEWS.filter(n => n.img).slice(0, 7).map(n => n.img)].map(i => i === 'og'
  ? `<li><a href="/og.jpg"><img src="/og.jpg" alt="Browser GP" loading="lazy"><span>Browser GP<small>1200 x 630</small></span></a></li>`
  : `<li><a href="/news/${i}.webp"><img src="/news/${i}-s.webp" alt="Browser GP: ${esc(i)}" loading="lazy"><span>${esc(NEWS.find(n => n.img === i).title)}<small>Full size picture</small></span></a></li>`).join('')}</ul>
<h2>Contact</h2>
<p>Message us on <a href="https://x.com/Honkpopstudio">X (@Honkpopstudio)</a> or <a href="https://www.instagram.com/browsergp/">Instagram (@browsergp)</a>, or join the <a href="${DISCORD}">Browser GP Discord</a>.</p>
<p>Browser GP is not an official Formula 1 product and is not connected to Formula 1 or any team. Other sites using the name Browser GP are not run by us.</p>`
}));

// sitemap + robots
const urls = ['/', '/f1-game-online/', '/multiplayer/', '/how-to-play/', '/circuits/', '/leaderboard', '/news/', '/press/', ...circuits.map(c => `/circuits/${c.id}/`)];
writeFileSync(PUB + 'sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url><loc>${SITE}${u}</loc><lastmod>${DAY}</lastmod></url>`).join('\n')}
</urlset>
`);
writeFileSync(PUB + 'robots.txt', `User-agent: *
Allow: /
Disallow: /admin
Disallow: /api/

Sitemap: ${SITE}/sitemap.xml
`);
console.log(`wrote ${circuits.length} circuit pages, /circuits/, /how-to-play/, sitemap.xml (${urls.length} urls), robots.txt`);
