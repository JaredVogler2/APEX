import { useId, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb } from '../../app/db-context'
import { addMemory, deleteMemory, listMemories, updateMemory } from '../../data/repositories/coach'
import { ctxFor } from '../../data/repo'
import { RepoError } from '../../data/errors'
import type { CoachMemory } from '../../data/records'
import { Button, IconButton } from '../../ui/Button'
import { Card, Segmented, TextInput } from '../../ui/primitives'
import { useToast } from '../../ui/Toast'

/** What APEX remembers: only what the athlete adds here. View, edit and delete any time. */
export function MemoryCard() {
  const { db } = useDb()
  const toast = useToast()
  const memories = useLiveQuery(() => listMemories(db), [db])
  const [kind, setKind] = useState<CoachMemory['kind']>('preference')
  const [text, setText] = useState('')
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null)
  const id = useId()
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
    } catch (e) {
      toast({ message: e instanceof RepoError ? e.userMessage : 'Could not save.', tone: 'bad' })
    }
  }
  return (
    <Card className="space-y-3" data-testid="memory-card">
      <p className="text-[14px] text-text-2">
        Only what you add here is remembered — the coach never saves things on its own. It is shared
        with the AI only if “Free-text notes” is allowed.
      </p>
      {memories?.length ? (
        <ul className="divide-y divide-[var(--line)]">
          {memories.map((m) => (
            <li key={m.id} className="flex items-center gap-2 py-2">
              {editing?.id === m.id ? (
                <>
                  <TextInput
                    aria-label="Edit memory"
                    value={editing.text}
                    maxLength={280}
                    onChange={(e) => setEditing({ id: m.id, text: e.target.value })}
                  />
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={!editing.text.trim()}
                    onClick={() =>
                      void run(async () => {
                        await updateMemory(ctxFor(db, 'user'), m.id, editing.text)
                        setEditing(null)
                      })
                    }
                  >
                    Save
                  </Button>
                </>
              ) : (
                <>
                  <span className="min-w-0 flex-1 text-[15px]">
                    <span className="mr-1.5 text-[12px] font-semibold uppercase tracking-wide text-text-3">
                      {m.kind === 'preference' ? 'Preference' : 'Note'}
                    </span>
                    {m.text}
                  </span>
                  <IconButton
                    icon="pencil"
                    label={`Edit “${m.text}”`}
                    onClick={() => setEditing({ id: m.id, text: m.text })}
                  />
                  <IconButton
                    icon="trash"
                    label={`Delete “${m.text}”`}
                    onClick={() => void run(() => deleteMemory(ctxFor(db, 'user'), m.id))}
                  />
                </>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[14px] text-text-3">Nothing remembered yet.</p>
      )}
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (!text.trim()) return
          void run(async () => {
            await addMemory(ctxFor(db, 'user'), { kind, text })
            setText('')
          })
        }}
      >
        <Segmented
          size="sm"
          label="Memory type"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'preference', label: 'Preference' },
            { value: 'note', label: 'Note' },
          ]}
        />
        <label htmlFor={id} className="sr-only">
          Something to remember
        </label>
        <TextInput
          id={id}
          placeholder="e.g. No training on Saturdays"
          value={text}
          maxLength={280}
          onChange={(e) => setText(e.target.value)}
        />
        <Button type="submit" size="sm" icon="plus" disabled={!text.trim()}>
          Remember
        </Button>
      </form>
    </Card>
  )
}
