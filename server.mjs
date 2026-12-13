import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exec } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname);

const HOST = '127.0.0.1';
const DEFAULT_PORT = 5179;
const MAX_PORT_ATTEMPTS = 50;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

const PHOTO_DIR = path.join(ROOT_DIR, 'photos');
const PHOTO_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.avif']);
const NATURAL_COLLATOR = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });

const args = process.argv.slice(2);
const noOpen = args.includes('--no-open');
let startPort = DEFAULT_PORT;

for (const arg of args) {
  if (arg.startsWith('--port=')) {
    const parsed = Number.parseInt(arg.slice('--port='.length), 10);
    if (Number.isInteger(parsed) && parsed > 0 && parsed < 65536) {
      startPort = parsed;
    }
  }
}

function safeResolvePath(requestUrl) {
  let pathname;
  try {
    const urlObj = new URL(requestUrl, `http://${HOST}`);
    pathname = decodeURIComponent(urlObj.pathname);
  } catch {
    return { error: 400 };
  }

  if (pathname.includes('\0')) {
    return { error: 400 };
  }

  // Strip leading slashes so path.resolve treats it as relative to ROOT_DIR
  const relativePath = pathname.replace(/^[/\\]+/, '');
  const candidate = path.resolve(ROOT_DIR, relativePath || 'index.html');

  // Strict directory traversal guard
  const normalizedRoot = ROOT_DIR.endsWith(path.sep) ? ROOT_DIR : ROOT_DIR + path.sep;
  if (candidate !== ROOT_DIR && !candidate.startsWith(normalizedRoot)) {
    return { error: 403 };
  }

  return { filePath: candidate };
}

function sendError(res, statusCode, message) {
  res.writeHead(statusCode, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(message);
}

function sendJson(req, res, statusCode, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(body);
}

function handlePhotosApi(req, res) {
  fs.readdir(PHOTO_DIR, { withFileTypes: true }, (err, entries) => {
    if (err) {
      sendJson(req, res, 200, { files: [] });
      return;
    }
    const files = entries
      .filter((entry) => {
        if (!entry.isFile()) return false;
        if (entry.name.startsWith('.')) return false;
        if (entry.name.includes('/') || entry.name.includes('\\') || entry.name.includes('\0')) return false;
        const ext = path.extname(entry.name).toLowerCase();
        return PHOTO_EXTENSIONS.has(ext);
      })
      .map((entry) => entry.name)
      .sort((a, b) => NATURAL_COLLATOR.compare(a, b))
      .slice(0, 36)
      .map((name) => ({
        name,
        url: `./photos/${encodeURIComponent(name)}`,
      }));

    sendJson(req, res, 200, { files });
  });
}

function handleRequest(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendError(res, 405, 'Method Not Allowed');
    return;
  }

  let reqPathname = '';
  try {
    reqPathname = new URL(req.url || '/', `http://${HOST}`).pathname;
  } catch {
    sendError(res, 400, 'Bad Request');
    return;
  }

  if (reqPathname === '/api/photos') {
    handlePhotosApi(req, res);
    return;
  }

  const resolved = safeResolvePath(req.url || '/');
  if (resolved.error) {
    sendError(res, resolved.error, resolved.error === 403 ? 'Forbidden' : 'Bad Request');
    return;
  }
  let targetPath = resolved.filePath;

  fs.stat(targetPath, (statErr, stats) => {
    if (statErr) {
      sendError(res, 404, 'Not Found');
      return;
    }

    if (stats.isDirectory()) {
      targetPath = path.join(targetPath, 'index.html');
      fs.stat(targetPath, (indexErr, indexStats) => {
        if (indexErr || !indexStats.isFile()) {
          sendError(res, 404, 'Not Found');
          return;
        }
        streamFile(req, res, targetPath, indexStats);
      });
      return;
    }

    if (!stats.isFile()) {
      sendError(res, 404, 'Not Found');
      return;
    }

    streamFile(req, res, targetPath, stats);
  });
}

function streamFile(req, res, filePath, stats) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': stats.size,
    'Cache-Control': ext === '.wasm' || ext === '.task' ? 'public, max-age=3600' : 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) {
      sendError(res, 500, 'Internal Server Error');
    } else {
      res.destroy();
    }
  });
  stream.pipe(res);
}

function openBrowser(targetUrl) {
  const platform = process.platform;
  let cmd;
  if (platform === 'win32') {
    cmd = `cmd /c start "" "${targetUrl}"`;
  } else if (platform === 'darwin') {
    cmd = `open "${targetUrl}"`;
  } else {
    cmd = `xdg-open "${targetUrl}"`;
  }

  exec(cmd, (err) => {
    if (err) {
      console.log(`未能自动打开浏览器，请手动访问：${targetUrl}`);
    }
  });
}

function startServer(port, attempt = 0) {
  const server = http.createServer(handleRequest);

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE' && attempt < MAX_PORT_ATTEMPTS) {
      const nextPort = port + 1;
      console.log(`端口 ${port} 已被占用，正在尝试端口 ${nextPort}...`);
      startServer(nextPort, attempt + 1);
      return;
    }
    console.error('本地服务启动失败：', err.message);
    process.exit(1);
  });

  server.listen(port, HOST, () => {
    const localUrl = `http://localhost:${port}`;
    console.log('');
    console.log('======================================================');
    console.log('  手势捕捉 3D 正方体拆解 Demo - 本地服务已启动');
    console.log('======================================================');
    console.log(`  访问地址：${localUrl}`);
    console.log(`  服务目录：${ROOT_DIR}`);
    console.log('  退出方式：按 Ctrl + C 或直接关闭此窗口');
    console.log('======================================================');
    console.log('');

    if (!noOpen) {
      openBrowser(localUrl);
    }
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1000).unref();
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

startServer(startPort);
