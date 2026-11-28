#!/usr/bin/env node
// Runs the APEX gateway on Node 22+ behind your own HTTPS reverse proxy (Caddy, nginx, a PaaS).
// Usage: ANTHROPIC_API_KEY=… APEX_ALLOWED_ORIGIN=https://apex.example.com APEX_TOKEN_SECRET=… \
//        PORT=8787 node gateway/node-server.mjs
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { createGateway } from './apex-gateway.mjs'

const gateway = createGateway(process.env)
const port = Number(process.env.PORT ?? 8787)

createServer(async (req, res) => {
  try {
    const url = `http://${req.headers.host ?? 'localhost'}${req.url ?? '/'}`
    const headers = new Headers()
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v)
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS'
    const controller = new AbortController()
    res.on('close', () => controller.abort())
    const request = new Request(url, {
      method: req.method,
      headers,
      body: hasBody ? Readable.toWeb(req) : undefined,
      duplex: hasBody ? 'half' : undefined,
      signal: controller.signal,
    })
    const response = await gateway.fetch(request)
    res.writeHead(response.status, Object.fromEntries(response.headers))
    if (response.body) Readable.fromWeb(response.body).pipe(res)
    else res.end()
  } catch {
    // Never echo internals (or anything secret) to the client.
    res.writeHead(500, { 'content-type': 'application/json' })
    res.end('{"type":"error","error":{"type":"api_error","message":"Gateway error."}}')
  }
}).listen(port, () => {
  console.log(`APEX gateway listening on :${port} (put HTTPS in front of it)`)
})
