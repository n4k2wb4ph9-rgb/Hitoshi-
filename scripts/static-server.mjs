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

// Same-origin proxy for MAL in the browser web fork. Browsers (notably
// iOS Safari) reject the cross-origin fetch to MAL's token/API hosts
// before any HTTP response ("Load failed"), even when the OAuth callback
// itself succeeded. The client only calls the allowlisted routes below;
// everything else stays static-file handling.
const MAL_TOKEN_URL = 'https://myanimelist.net/v1/oauth2/token'
const MAL_API_BASE = 'https://api.myanimelist.net/v2'
const MAL_PROXY_METHODS = new Set(['GET', 'POST', 'PATCH', 'DELETE'])

function malProxyTarget(requestUrl) {
  try {
    const url = new URL(requestUrl || '/', 'http://localhost')
    if (url.pathname === '/__mal/token') return MAL_TOKEN_URL
    if (url.pathname === '/__mal/v2' || url.pathname.startsWith('/__mal/v2/')) {
      return `${MAL_API_BASE}${url.pathname.slice('/__mal/v2'.length)}${url.search}`
    }
    return null
  } catch {
    return null
  }
}

async function handleMALProxy(req, res, target) {
  const method = req.method || 'GET'
  if (!MAL_PROXY_METHODS.has(method)) {
    return send(res, 405, JSON.stringify({ error: 'Method not allowed' }), { 'Content-Type': 'application/json' })
  }

  try {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks)

    const headers = {}
    for (const key of ['authorization', 'content-type', 'accept', 'x-mal-client-id']) {
      const value = req.headers[key]
      if (typeof value === 'string') headers[key] = value
    }

    // MAL clients must authenticate at the token endpoint
    // (authorization_code and refresh_token grants). Use MAL authorization
    // Scheme 1 (HTTP Basic: client_id as username, client_secret as
    // password — empty when the app has no secret) server-side, so the
    // browser never holds the secret. MAL_CLIENT_SECRET comes from the
    // server environment (Render Environment; never committed, sent to the
    // browser, or logged). Scheme 1 requests must not include client_secret
    // in the body, so strip it if present.
    let forwardedBody = body
    if (target === MAL_TOKEN_URL) {
      try {
        const params = new URLSearchParams(body.toString('utf8'))
        const clientId = params.get('client_id') || process.env.MAL_CLIENT_ID || ''
        params.delete('client_secret')
        forwardedBody = Buffer.from(params.toString())
        const secret = process.env.MAL_CLIENT_SECRET || ''
        headers.authorization = `Basic ${Buffer.from(`${clientId}:${secret}`).toString('base64')}`
        headers['content-type'] = headers['content-type'] || 'application/x-www-form-urlencoded'
        console.info('MAL proxy: applied client authentication (Basic) for token request')
      } catch {
        // fall through with the original body
      }
    }

    const init = { method, headers, redirect: 'follow' }
    if (forwardedBody.length > 0 && method !== 'GET' && method !== 'HEAD') init.body = forwardedBody

    const upstream = await fetch(target, init)
    const data = Buffer.from(await upstream.arrayBuffer())
    send(res, upstream.status, data, {
      'Content-Type': upstream.headers.get('content-type') || 'application/octet-stream',
      'Cache-Control': 'no-store',
      'Content-Length': data.length,
    })
  } catch (error) {
    console.error('MAL proxy failed:', error)
    send(res, 502, JSON.stringify({ error: 'MAL proxy request failed' }), { 'Content-Type': 'application/json' })
  }
}

const server = http.createServer((req, res) => {
  const proxyTarget = malProxyTarget(req.url)
  if (proxyTarget) {
    handleMALProxy(req, res, proxyTarget)
    return
  }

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
