// Sirve la app compilada por HTTPS en la red de casa, para abrirla desde el iPad o el iPhone.
import https from 'node:https'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import selfsigned from 'selfsigned'; import QR from 'qrcode';
const root = path.resolve('dist'), port = +(process.argv[2] ?? 8443); if (!fs.existsSync(root)) { console.error('Primero compila la app: npm run build'); process.exit(1); }
const ips = Object.entries(os.networkInterfaces()).flatMap(([n, a]) => (a ?? []).filter(x => x.family === 'IPv4' && !x.internal && !x.address.startsWith('169.254') && !x.address.startsWith('192.168.56.')).map(x => ({ n, ip: x.address })));
const virt = /virtual|vmware|vethernet|wsl|docker|zerotier|hyper|loopback|tailscale/i, good = ips.filter(x => !virt.test(x.n)), use = good.length ? good : ips;
const dir = path.resolve('.certificado'), kf = path.join(dir, 'clave.pem'), cf = path.join(dir, 'cert.pem'), sf = path.join(dir, 'ips.txt'), sig = ips.map(x => x.ip).join();
if (!fs.existsSync(kf) || fs.readFileSync(sf, 'utf8') !== sig) {
  const end = new Date(Date.now() + 397 * 864e5), p = await selfsigned.generate([{ name: 'commonName', value: 'Atril en casa' }], { keySize: 2048, algorithm: 'sha256', days: 397, notAfterDate: end, extensions: [{ name: 'basicConstraints', cA: false }, { name: 'extKeyUsage', serverAuth: true }, { name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }, { type: 7, ip: '127.0.0.1' }, ...ips.map(x => ({ type: 7, ip: x.ip }))] }] });
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(kf, p.private); fs.writeFileSync(cf, p.cert); fs.writeFileSync(sf, sig);
}
const T = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
https.createServer({ key: fs.readFileSync(kf), cert: fs.readFileSync(cf) }, (q, s) => {
  let p; try { p = decodeURIComponent(new URL(q.url, 'https://x').pathname); } catch { s.writeHead(400).end(); return; } let f = path.join(root, p.endsWith('/') ? p + 'index.html' : p);
  if (!f.startsWith(root + path.sep)) { s.writeHead(403).end(); return; }
  fs.stat(f, (e, st) => { if (e || !st.isFile()) { s.writeHead(404).end('No encontrado'); return; } s.writeHead(200, { 'Content-Type': T[path.extname(f)] ?? 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'no-cache' }); if (q.method === 'HEAD') s.end(); else fs.createReadStream(f).pipe(s); });
}).listen(port, '0.0.0.0', async () => {
  console.log('\nAtril está disponible en tu red. Abre en Safari del iPad:\n'); for (const x of use) { const u = `https://${x.ip}:${port}/`; console.log(`  ${u}   (${x.n})\n`); console.log(await QR.toString(u, { type: 'terminal', small: true })); }
  console.log('Safari avisará de que la conexión no es privada, porque el certificado es de tu propio PC.\nPulsa «Mostrar detalles» y «visitar este sitio web». Para cerrar: Ctrl+C.\n');
});
