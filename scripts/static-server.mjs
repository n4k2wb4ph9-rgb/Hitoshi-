#!/usr/bin/env node
/**
 * Minimal static file server for SvelteKit adapter-static output (build/).
 * Used as `yarn start` / `npm start` on Render Web Services.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..', 'build')
const port = Number(process.env.PORT) || 3000
const host = '0.0.0.0'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, headers)
  res.end(body)
}

function safeJoin(base, reqPath) {
  const decoded = decodeURIComponent((reqPath || '/').split('?')[0])
  const joined = path.normalize(path.join(base, decoded))
  if (!joined.startsWith(base)) return null
  return joined
}

const server = http.createServer((req, res) => {
  if (!fs.existsSync(root)) {
    return send(res, 500, 'Build output missing. Run yarn build first.')
  }

  let filePath = safeJoin(root, req.url || '/')
  if (!filePath) return send(res, 400, 'Bad request')

  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html')
  }

  // SPA / SvelteKit fallback for client routes
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    const fallback = path.join(root, 'index.html')
    if (fs.existsSync(fallback)) {
      filePath = fallback
    } else {
      return send(res, 404, 'Not found')
    }
  }

  const ext = path.extname(filePath).toLowerCase()
  const type = MIME[ext] || 'application/octet-stream'
  const data = fs.readFileSync(filePath)
  send(res, 200, data, {
    'Content-Type': type,
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
  })
})

server.listen(port, host, () => {
  console.log(`Static server listening on http://${host}:${port} (root=${root})`)
})

process.on('SIGTERM', () => {
  console.warn('received SIGTERM — shutting down')
  server.close(() => process.exit(0))
})
