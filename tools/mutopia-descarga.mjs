// Descarga del catálogo Mutopia: solo teclado y licencias libres.
// Uso: node tools/mutopia-descarga.mjs <carpeta-de-trabajo>
// Va despacio a propósito (una petición cada vez) para no molestar al servidor.
import fs from 'node:fs'; import path from 'node:path';
const dir = process.argv[2]; if (!dir) throw new Error('Falta la carpeta de trabajo');
fs.mkdirSync(path.join(dir, 'mid'), { recursive: true });
const base = 'https://www.mutopiaproject.org/cgibin/make-table.cgi?Instrument=Piano&solo=1&startat=';
const clean = s => s.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').trim();
const items = []; const sleep = ms => new Promise(r => setTimeout(r, ms));
for (let at = 0; at < 3000; at += 10) {
  let html = '';
  for (let k = 0; k < 3; k++) try { html = await (await fetch(base + at)).text(); break; } catch { await sleep(1500); }
  const tables = html.split('<table class="table-bordered result-table">').slice(1);
  if (!tables.length) break;
  for (const t of tables) {
    const td = [...t.matchAll(/<td>([\s\S]*?)<\/td>/g)].map(m => m[1]);
    const mid = t.match(/href="([^"]+\.mid)"/)?.[1]; const id = t.match(/piece-info\.cgi\?id=(\d+)/)?.[1];
    if (!id) continue;
    items.push({ id, title: clean(td[0]), by: clean(td[1]).replace(/^by /, ''), opus: clean(td[2]), inst: clean(td[4]).replace(/^for /, ''), year: clean(td[5]), style: clean(td[6]), arr: clean(td[7]), source: clean(td[8]), lic: clean(td[9]), mid });
  }
  await sleep(120);
}
fs.writeFileSync(path.join(dir, 'indice.json'), JSON.stringify(items, null, 1));
const kb = /^(Piano|Harpsichord|Clavichord|Organ|Keyboard|Fortepiano|[ ,&]|and)+$/i;
const ok = items.filter(i => i.mid && kb.test(i.inst) && /public domain|attribution/i.test(i.lic) && !/noncommercial|no ?deriv/i.test(i.lic));
console.log('total', items.length, 'teclado libre con midi', ok.length);
let n = 0;
for (const i of ok) {
  const f = path.join(dir, 'mid', i.id + '.mid'); if (fs.existsSync(f)) { n++; continue; }
  try { const r = await fetch(i.mid); if (r.ok) { fs.writeFileSync(f, Buffer.from(await r.arrayBuffer())); n++; } } catch {}
  await sleep(120);
}
console.log('descargados', n);
