/**
 * Minimal Server-Sent Events reader (WHATWG event-stream framing): handles chunk boundaries
 * anywhere (including inside multi-byte UTF-8 characters), CRLF, comments and multi-line data.
 */
export async function readSse(
  body: ReadableStream<Uint8Array>,
  onEvent: (data: string, event: string) => void | 'stop',
  signal?: AbortSignal,
): Promise<void> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  let data: string[] = []
  let event = 'message'
  const dispatch = (): boolean => {
    if (!data.length) {
      event = 'message'
      return false
    }
    const r = onEvent(data.join('\n'), event)
    data = []
    event = 'message'
    return r === 'stop'
  }
  const line = (l: string): boolean => {
    if (l === '') return dispatch()
    if (l.startsWith(':')) return false
    const i = l.indexOf(':')
    const field = i === -1 ? l : l.slice(0, i)
    let value = i === -1 ? '' : l.slice(i + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'data') data.push(value)
    else if (field === 'event') event = value
    return false
  }
  try {
    for (;;) {
      if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError')
      const { done, value } = await reader.read()
      if (done) break
      buf += decoder.decode(value, { stream: true })
      let nl: number
      while ((nl = buf.search(/\r\n|\r|\n/)) !== -1) {
        const l = buf.slice(0, nl)
        buf = buf.slice(nl + (buf[nl] === '\r' && buf[nl + 1] === '\n' ? 2 : 1))
        if (line(l)) {
          await reader.cancel().catch(() => undefined)
          return
        }
      }
    }
    buf += decoder.decode()
    if (buf) line(buf)
    dispatch()
  } finally {
    reader.releaseLock()
  }
}
