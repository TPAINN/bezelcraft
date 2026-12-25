import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.glb': 'model/gltf-binary' };

/** Serves a built folder on this computer only, the way a static host would. */
export async function serve(folder: string, port = 0) {
  const root = path.resolve(folder);
  const server = createServer(async (req, res) => {
    let file = path.resolve(root, `.${decodeURIComponent(new URL(req.url!, 'http://x').pathname)}`);
    if (file !== root && !file.startsWith(root + path.sep)) return void res.writeHead(403).end();
    try {
      if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
      await stat(file);
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    } catch {
      file = path.join(root, '404.html');
      res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
    }
    createReadStream(file).pipe(res);
  });
  await new Promise<void>((ok) => server.listen(port, '127.0.0.1', ok));
  const { port: actual } = server.address() as { port: number };
  return { url: `http://127.0.0.1:${actual}`, close: () => new Promise((ok) => (server.closeAllConnections(), server.close(ok))) };
}
