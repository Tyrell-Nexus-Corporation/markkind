// Loopback-only fixtures. Logs record credential presence, never credential values.
import { createServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { readFile, symlink } from 'node:fs/promises';

// Trust a fresh loopback issuer only in disposable browser stores.
async function loopbackTLS(directory) {
  const run = (command, ...args) => execFileSync(command, args, { cwd: directory });
  const key = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-noenc'];
  run('openssl', 'req', '-x509', ...key, '-days', '1', '-subj', '/CN=Markkind fixture CA',
    '-addext', 'basicConstraints=critical,CA:TRUE,pathlen:0', '-keyout', 'ca.key', '-out', 'ca.pem');
  run('openssl', 'req', '-new', ...key, '-subj', '/CN=localhost', '-keyout', 'server.key', '-out', 'server.csr');
  await writeFile(join(directory, 'extensions'), 'subjectAltName=DNS:localhost,IP:127.0.0.1\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n');
  run('openssl', 'x509', '-req', '-in', 'server.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key',
    '-days', '1', '-extfile', 'extensions', '-out', 'server.pem');
  await rm(join(directory, 'ca.key'));
  const store = join(directory, '.pki/nssdb');
  await mkdir(store, { recursive: true });
  await mkdir(join(directory, '.local/share'), { recursive: true });
  await symlink(join(directory, '.pki'), join(directory, '.local/share/pki'));
  run('certutil', '-N', '-d', `sql:${store}`, '--empty-password');
  run('certutil', '-A', '-d', `sql:${store}`, '-n', 'Markkind fixture CA', '-t', 'C,,', '-i', 'ca.pem');
  return { key: await readFile(join(directory, 'server.key')), cert: await readFile(join(directory, 'server.pem')) };
}
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { corpus } from './fixtures/recognition.mjs';
export const publicReadmeURL = 'https://raw.githubusercontent.com/markedjs/marked/master/README.md';
function pixelPNG(width, height) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const size = Buffer.alloc(4), checksum = Buffer.alloc(4);
    size.writeUInt32BE(data.length); checksum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, checksum]);
  };
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 6;
  const row = Buffer.alloc(1 + 4*width); row.fill(Buffer.from([0,150,220,255]),1);
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.alloc(row.length*height,row))), chunk('IEND', Buffer.alloc(0))]);
}
export async function fixtures({imageWidth=1,imageHeight=1,secure=false} = {}) {
  const requests = [];
  const png = pixelPNG(imageWidth,imageHeight);
  let base, other;
  let content = () => `# Authenticated synthetic document\n\nCafé 日本語\n\n![approved](image.png?version=1)\n![query differs](image.png?version=2)\n![redirect](redirect.png)\n![denied](denied.png)\n![slow](slow.png)\n![cross origin](${other}/cross.png)\n\n<script>fetch('${base}/html-leak')</script>\n<style>@import '${base}/css-leak';</style>\n<img src="${base}/html-image">\n<svg><image href="${base}/svg-leak"/></svg>\n\n[unsafe](javascript:alert(1))\n`;
  const home = secure ? await mkdtemp(join(tmpdir(), 'markkind-tls-')) : undefined;
  let server;
  try { server = home ? createSecureServer(await loopbackTLS(home)) : createServer(); }
  catch (error) {
    if (home) await rm(home, { recursive: true, force: true });
    throw error;
  }
  server.on('request', (req, res) => {
    const url = new URL(req.url, 'http://fixture');
    requests.push({ method: req.method, path: req.url, host: req.headers.host, cookie: !!req.headers.cookie, authorization: !!req.headers.authorization, referer: req.headers.referer ?? null });
    res.setHeader('Cache-Control', 'no-store');
    if (url.pathname === '/raw/README') { res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.end('# Trail notes\n\n![Map](map.png)\n'); return; }
    if (url.pathname === '/locked.md') { res.writeHead(200, {'Content-Type':'text/plain', 'Content-Security-Policy':"frame-src 'none'"}); res.end('# Restricted\n\n- Raw text\n'); return; }
    if (url.pathname === '/logout') { res.writeHead(200, {'Set-Cookie':'markkind_fixture=; Max-Age=0; Path=/', 'Content-Type':'text/html'}); res.end('<form>Sign in again</form>'); return; }
    const sample = corpus.find(entry => url.pathname === `/recognition/${entry.name}`);
    if (sample) { res.setHeader('Content-Type', sample.mime + '; charset=utf-8'); res.end(sample.text); return; }
    if (url.pathname === '/download') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><title>Walking notes</title><a href="/attached" download="walk.tripnote">Download walk.tripnote</a>'); return;
    }
    if (url.pathname === '/attached') {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="walk.tripnote"' });
      res.end('# Downloaded walk\n\n- North\n'); return;
    }
    if (url.pathname === '/login') { res.setHeader('Set-Cookie', 'markkind_fixture=synthetic; HttpOnly; SameSite=Lax; Path=/'); res.end('Synthetic login established'); }
    else if (url.pathname === '/doc.md' || url.pathname === '/harbor/log/entry.md') {
      if (!req.headers.cookie?.includes('markkind_fixture=synthetic')) { res.writeHead(401); res.end('No synthetic session'); return; }
      res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.end(content());
    } else if (url.pathname === '/harbor/guide.md') { res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.end('# Landing\n\nTie up at the stone steps.\n'); }
    else if (url.pathname === '/latin.md') { res.setHeader('Content-Type', 'text/plain; charset=windows-1252'); res.end(Buffer.from('# Caf\xe9', 'latin1')); }
    else if (url.pathname === '/app') { res.setHeader('Content-Type', 'text/html'); res.end('<h1>Not raw Markdown</h1>'); }
    else if (url.pathname === '/redirect.png') { res.writeHead(302, { Location: `${other}/unapproved.png` }); res.end(); }
    else if (url.pathname === '/denied.png') { res.writeHead(401, { 'Content-Type': 'text/plain' }); res.end('No anonymous access'); }
    else if (url.pathname.endsWith('.png')) {
      if (req.headers.cookie || req.headers.authorization) { res.writeHead(403); res.end('Credentials must not accompany resource requests'); return; }
      res.setHeader('Content-Type', 'image/png');
      if (url.pathname === '/slow.png') { const timer = setTimeout(() => res.end(png), 1200); res.on('close', () => clearTimeout(timer)); }
      else res.end(png);
    } else { res.writeHead(404); res.end('Unapproved fixture endpoint'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const scheme = secure ? 'https' : 'http';
  base = `${scheme}://127.0.0.1:${server.address().port}`;
  other = `${scheme}://localhost:${server.address().port}`;
  const directory = await mkdtemp(join(tmpdir(), 'markkind-fixtures-'));
  await mkdir(join(directory, 'sub'));
  const file = join(directory, 'sub', '日本語.md');
  const localText = '# Local revision one\n\nCafé 日本語\n\n![sibling](sibling.png)\n![parent](../parent.png)\n';
  await writeFile(file, localText);
  await writeFile(join(directory, 'sub', 'sibling.png'), png);
  await writeFile(join(directory, 'parent.png'), png);
  return { home, base, other, requests, file, fileURL: pathToFileURL(file).href, localText, content: () => content(), setContent: fn => { content = fn; }, close: async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); if (home) await rm(home, { recursive: true, force: true }); await rm(directory, { recursive: true, force: true }); } };
}
