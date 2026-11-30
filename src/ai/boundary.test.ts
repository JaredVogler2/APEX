import { describe, expect, it } from 'vitest'
import { boundaryFetch } from './boundary'
import { fakeFetch, jsonResponse } from './testing'

describe('AI request boundary', () => {
  it.each(['https://gateway.example', 'http://localhost:11434'])(
    'does not send Anthropic workspace routing to %s',
    async (origin) => {
      const outbound = fakeFetch(() => jsonResponse(200, {}))
      const token = 'apex_client_' + 'a'.repeat(24)
      const workspaceId = 'wrkspc_' + 'a'.repeat(24)
      const request = boundaryFetch({
        origin,
        secret: () => token,
        workspaceId,
        fetchImpl: outbound.fn,
      })

      await request(`${origin}/v1/models`, {
        headers: { 'anthropic-workspace-id': workspaceId },
      })

      expect(outbound.calls[0]!.headers.get('authorization')).toBe(`Bearer ${token}`)
      expect(outbound.calls[0]!.headers.get('anthropic-workspace-id')).toBeNull()
    },
  )
})
