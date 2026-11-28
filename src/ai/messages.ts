/** Helpers over provider-neutral messages: fragments for consent checks, text for estimates. */
import { estimateTokens } from './budget'
import { renderFragments, type ContextFragment } from './consent'
import type { AiMessage, ContentPart, ToolSpec } from './types'

export function partsOf(m: AiMessage): ContentPart[] {
  return typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content
}

/** Every piece of athlete data a conversation would send (initial context and tool results). */
export function fragmentsOf(messages: readonly AiMessage[]): ContextFragment[] {
  const out: ContextFragment[] = []
  for (const m of messages)
    for (const p of partsOf(m)) {
      if (p.type === 'data') out.push(p.fragment)
      else if (p.type === 'tool-result' && p.fragment) out.push(p.fragment)
    }
  return out
}

export function carriesData(messages: readonly AiMessage[]): boolean {
  return messages.some((m) =>
    partsOf(m).some(
      (p) =>
        p.type === 'data' ||
        p.type === 'tool-result' ||
        (p.type === 'text' && p.text.includes('<apex_data')),
    ),
  )
}

export function renderToolResult(p: Extract<ContentPart, { type: 'tool-result' }>): string {
  if (p.error) return `Tool error: ${p.error}`
  return p.fragment ? renderFragments([p.fragment]) : 'No data.'
}

/** Flattens a message to plain text (for providers without native tool use, and estimates). */
export function messageText(m: AiMessage): string {
  return partsOf(m)
    .map((p) => {
      switch (p.type) {
        case 'text':
          return p.text
        case 'data':
          return renderFragments([p.fragment])
        case 'tool-call':
          return `Requested tool ${p.name} with input ${JSON.stringify(p.input)}`
        case 'tool-result':
          return `Result of ${p.name}:\n${renderToolResult(p)}`
      }
    })
    .join('\n\n')
}

export function estimateRequestTokens(
  system: string,
  messages: readonly AiMessage[],
  tools: readonly ToolSpec[] = [],
): number {
  return (
    estimateTokens(system + messages.map(messageText).join('\n') + JSON.stringify(tools)) +
    64 * Math.max(1, messages.length)
  )
}
