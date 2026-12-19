// After a deploy: tells Bing, Yandex and the other IndexNow engines that every page in the sitemap changed, so they
// fetch them now instead of on their next visit. Google does not use IndexNow (submit the sitemap in Search Console).
// Run: node tools/seo/indexnow.mjs
import { readFileSync } from 'node:fs';
const KEY = '35af42fc12c5701bd955c7189383eae5';
const xml = readFileSync(new URL('../../public/sitemap.xml', import.meta.url), 'utf8');
const urlList = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
const r = await fetch('https://api.indexnow.org/indexnow', { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: 'browsergp.com', key: KEY, keyLocation: 'https://browsergp.com/' + KEY + '.txt', urlList }) });
console.log('IndexNow', r.status, urlList.length, 'urls');
