#!/usr/bin/env node
// Mints a short-lived APEX client token signed with APEX_TOKEN_SECRET.
// Usage: APEX_TOKEN_SECRET=… node gateway/mint-token.mjs [--days 30] [--label phone]
// Paste the printed token into APEX → Settings → AI coach → Gateway client token.
import { mintToken } from './apex-gateway.mjs'

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}
const days = Number(opt('days', '30'))
const label = opt('label', 'apex')
if (!Number.isFinite(days) || days <= 0 || days > 365) {
  console.error('--days must be between 1 and 365')
  process.exit(1)
}
try {
  const token = await mintToken(process.env.APEX_TOKEN_SECRET ?? '', { days, label })
  console.log(token)
  console.error(`Expires in ${days} day(s). Rotate APEX_TOKEN_SECRET to revoke every token.`)
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e))
  process.exit(1)
}
