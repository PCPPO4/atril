// Sube dist/ a la rama gh-pages del repositorio "origin", con un único commit.
import { execFileSync } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
if (!fs.existsSync('dist/index.html')) { console.error('Primero compila la app: npm run build'); process.exit(1); }
const url = git('.', 'remote', 'get-url', 'origin'), name = git('.', 'config', 'user.name'), mail = git('.', 'config', 'user.email'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atril-web-'));
fs.cpSync('dist', dir, { recursive: true }); fs.writeFileSync(path.join(dir, '.nojekyll'), '');
git(dir, 'init', '-q', '-b', 'gh-pages'); git(dir, 'config', 'user.name', name); git(dir, 'config', 'user.email', mail); git(dir, 'config', 'core.autocrlf', 'false'); git(dir, 'add', '-A');
git(dir, 'commit', '-q', '-m', process.env.MENSAJE ?? 'Publicar la app'); git(dir, 'push', '-q', '--force', url, 'gh-pages'); fs.rmSync(dir, { recursive: true, force: true }); console.log('Publicado en la rama gh-pages.');
