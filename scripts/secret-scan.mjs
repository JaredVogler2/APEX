#!/usr/bin/env node
// Scans tracked source files and the production build for credential patterns and personal-data
// markers. Exits non-zero on any finding. Intentionally conservative patterns (long key bodies) so
// obviously fake short test strings do not trigger.
import { execSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const PATTERNS = [
  ['Anthropic API key', /sk-ant-[A-Za-z0-9_-]{32,}/],
  ['OpenAI-style secret key', /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{40,}/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{20,}/],
  ['Private key block', /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
  ['Bearer token literal', /Bearer\s+[A-Za-z0-9._-]{40,}/],
]
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
const EMAIL_ALLOW = [
  /@example\.(com|org|net|test)$/i,
  /@anthropic\.com$/i,
  /@users\.noreply\.github\.com$/i,
]
const SKIP = [/^package-lock\.json$/, /\.png$/, /\.ico$/, /^public\/icons\//]

function tracked() {
  try {
    // Tracked files plus new files not yet committed (but not ignored), so local runs catch
    // problems before they are committed.
    return execSync('git ls-files --cached --others --exclude-standard', { encoding: 'utf8' })
      .split('\n')
      .filter(Boolean)
  } catch {
    return []
  }
}
function walk(dir) {
  const out = []
  if (!existsSync(dir)) return out
  for (const n of readdirSync(dir)) {
    const f = join(dir, n)
    if (statSync(f).isDirectory()) out.push(...walk(f))
    else out.push(f)
  }
  return out
}

function scanText(path) {
  const data = readFileSync(path)
  const isWebP = path.endsWith('.webp') && data.length >= 12 &&
    data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP' &&
    data.readUInt32LE(4) + 8 === data.length
  if (!isWebP) return data.toString('utf8')

  // Compressed picture bytes can resemble text by chance. Scan metadata and
  // any unknown chunks. Fall back to the full file if the container is damaged.
  const metadata = []
  for (let offset = 12; offset < data.length;) {
    if (offset + 8 > data.length) return data.toString('utf8')
    const type = data.toString('ascii', offset, offset + 4)
    const length = data.readUInt32LE(offset + 4)
    const start = offset + 8
    const end = start + length
    offset = end + (length % 2)
    if (offset > data.length) return data.toString('utf8')
    const lossy = type === 'VP8 ' && length >= 10 && data.subarray(start + 3, start + 6).equals(Buffer.from([0x9d, 0x01, 0x2a]))
    const lossless = type === 'VP8L' && length >= 5 && data[start] === 0x2f
    if (!lossy && !lossless) metadata.push(data.toString('utf8', start, end))
  }
  return metadata.join('\n')
}

const files = [...new Set([...tracked(), ...walk('dist')])].filter(
  (f) => existsSync(f) && !SKIP.some((re) => re.test(f)),
)
const findings = []
for (const f of files) {
  let text
  try {
    text = scanText(f)
  } catch {
    continue
  }
  for (const [name, re] of PATTERNS) if (re.test(text)) findings.push(`${f}: ${name}`)
  for (const m of text.match(EMAIL) ?? []) {
    if (!EMAIL_ALLOW.some((re) => re.test(m)) && !/\.(png|svg|js|css)$/.test(m))
      findings.push(`${f}: email address (${m.replace(/^(.).*@/, '$1***@')})`)
  }
}
if (findings.length) {
  console.error('Secret/personal-data scan FAILED:\n' + findings.map((x) => `  - ${x}`).join('\n'))
  process.exit(1)
}
console.log(`Secret scan passed (${files.length} files).`)
