import { useId, useState } from 'react'
import { DecryptError } from '../../../data/crypto'
import { checkEndpoint } from '../../../ai/origins'
import type { AiConfig } from '../../../ai/store'
import { credentialProblem, MIN_PASSPHRASE, vault, type VaultState } from '../../../ai/vault'
import { Button } from '../../../ui/Button'
import { Banner, Card, Field, SectionTitle, Segmented, TextInput } from '../../../ui/primitives'
import { ConfirmSheet } from '../../../ui/Sheet'
import { useToast } from '../../../ui/Toast'
import { endpointCtx, useAiSave } from './shared'

const LOCK_OPTIONS = [
  { value: '5', label: '5 min' },
  { value: '15', label: '15 min' },
  { value: '30', label: '30 min' },
  { value: '60', label: '1 hour' },
  { value: '0', label: 'Until closed' },
]

function credentialLabel(c: AiConfig): string {
  if (c.mode === 'direct') return 'Anthropic API key'
  if (c.mode === 'loopback') return 'Token (optional)'
  return 'Gateway client token'
}

export function AiCredential({ config, state }: { config: AiConfig; state: VaultState }) {
  const save = useAiSave()
  const toast = useToast()
  const check = checkEndpoint(config.endpoint, config.mode, config.provider, endpointCtx())
  const origin = check.ok ? check.origin : null
  const [replacing, setReplacing] = useState(false)
  const [confirmForget, setConfirmForget] = useState(false)
  const hasSecret = state.state === 'memory' || state.state === 'unlocked'
  const mismatch = hasSecret && origin !== null && state.origin !== origin
  const showForm = state.state === 'empty' || replacing || mismatch

  return (
    <>
      <SectionTitle>Credential</SectionTitle>
      <Card className="space-y-3">
        <div className="flex items-center gap-2" data-testid="vault-status">
          <span className="text-[15px] font-semibold">
            {state.state === 'empty'
              ? 'No credential'
              : state.state === 'memory'
                ? `In memory only · ${state.hint}`
                : state.state === 'locked'
                  ? `Saved encrypted · locked · ${state.hint}`
                  : `Saved encrypted · unlocked · ${state.hint}`}
          </span>
        </div>
        <p className="text-[13px] text-text-2">
          {state.state === 'memory'
            ? 'Forgotten when you close or reload APEX, or after the auto-lock time.'
            : state.state === 'locked'
              ? 'Enter your passphrase to use it. The passphrase is never stored.'
              : state.state === 'unlocked'
                ? 'Usable until the auto-lock time or until you lock it.'
                : config.mode === 'loopback'
                  ? 'Most local servers need no token.'
                  : 'Kept in memory by default, so it disappears when you close APEX.'}
        </p>
        {mismatch ? (
          <Banner tone="warn" title="Credential is for another address">
            It was entered for {hasSecret ? state.origin : ''}. Enter it again for {origin}.
          </Banner>
        ) : null}
        {state.state === 'locked' ? <UnlockForm /> : null}
        {showForm ? (
          <CredentialForm
            config={config}
            origin={origin}
            onDone={() => {
              setReplacing(false)
              toast({ message: 'Credential saved.', tone: 'good' })
            }}
          />
        ) : null}
        <div className="flex flex-wrap gap-2">
          {state.state === 'unlocked' ? (
            <Button size="sm" icon="lock" onClick={() => vault().lock()}>
              Lock now
            </Button>
          ) : null}
          {state.state !== 'empty' && !showForm ? (
            <Button size="sm" icon="refreshCw" onClick={() => setReplacing(true)}>
              Replace
            </Button>
          ) : null}
          {state.state !== 'empty' ? (
            <Button size="sm" variant="ghost" icon="trash" onClick={() => setConfirmForget(true)}>
              Forget credential
            </Button>
          ) : null}
        </div>
        <div>
          <p className="mb-1.5 text-[14px] font-semibold">Auto-lock after inactivity</p>
          <Segmented
            size="sm"
            label="Auto-lock"
            value={String(config.autoLockMinutes)}
            onChange={(v) => void save({ autoLockMinutes: Number(v) })}
            options={LOCK_OPTIONS}
          />
        </div>
      </Card>
      <ConfirmSheet
        open={confirmForget}
        title="Forget the credential?"
        tone="danger"
        confirmLabel="Forget it"
        body="Removes it from memory and from this device. Revoke it with your provider or gateway too if you no longer use it."
        onCancel={() => setConfirmForget(false)}
        onConfirm={async () => {
          await vault().forget()
          setConfirmForget(false)
          setReplacing(false)
        }}
      />
    </>
  )
}

function UnlockForm() {
  const [pass, setPass] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const id = useId()
  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setError(null)
        try {
          await vault().unlock(pass)
          setPass('')
        } catch (err) {
          setError(err instanceof DecryptError ? 'Wrong passphrase.' : 'Could not unlock.')
        } finally {
          setBusy(false)
        }
      }}
    >
      <Field label="Passphrase" htmlFor={id} error={error ?? undefined}>
        <TextInput
          id={id}
          type="password"
          autoComplete="current-password"
          value={pass}
          onChange={(e) => setPass(e.target.value)}
        />
      </Field>
      <Button
        type="submit"
        size="sm"
        variant="primary"
        icon="lockOpen"
        loading={busy}
        disabled={!pass}
      >
        Unlock
      </Button>
    </form>
  )
}

function CredentialForm({
  config,
  origin,
  onDone,
}: {
  config: AiConfig
  origin: string | null
  onDone: () => void
}) {
  const [secret, setSecret] = useState('')
  const [store, setStore] = useState<'memory' | 'encrypted'>('memory')
  const [pass, setPass] = useState('')
  const [pass2, setPass2] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const secretId = useId()
  const passId = useId()
  const pass2Id = useId()
  const problem = secret ? credentialProblem(secret, config.mode) : null
  const passProblem =
    store === 'encrypted' && pass && pass.length < MIN_PASSPHRASE
      ? `At least ${MIN_PASSPHRASE} characters.`
      : store === 'encrypted' && pass2 && pass !== pass2
        ? 'Passphrases don’t match.'
        : null
  const canSave =
    !!origin &&
    !!secret &&
    !problem &&
    (store === 'memory' || (pass.length >= MIN_PASSPHRASE && pass === pass2))

  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!canSave || !origin) return
        setBusy(true)
        setError(null)
        try {
          if (store === 'memory') await vault().storeInMemory(secret, origin)
          else await vault().storeEncrypted(secret, origin, pass)
          setSecret('')
          setPass('')
          setPass2('')
          onDone()
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Could not save.')
        } finally {
          setBusy(false)
        }
      }}
    >
      {!origin ? (
        <Banner tone="info">Save an allowed address first; the credential is tied to it.</Banner>
      ) : null}
      <Field
        label={credentialLabel(config)}
        htmlFor={secretId}
        error={problem ?? undefined}
        hint={
          config.mode === 'direct'
            ? 'Paste a Personal, Service account, or legacy API key from the Claude Console.'
            : 'An opaque token issued by your gateway — never a provider API key.'
        }
      >
        <TextInput
          id={secretId}
          type="password"
          aria-invalid={problem ? true : undefined}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
        />
      </Field>
      <div>
        <p className="mb-1.5 text-[14px] font-semibold">Where to keep it</p>
        <Segmented
          label="Where to keep it"
          value={store}
          onChange={setStore}
          options={[
            { value: 'memory', label: 'Memory only' },
            { value: 'encrypted', label: 'Save encrypted' },
          ]}
        />
        <p className="mt-1.5 text-[13px] text-text-2">
          {store === 'memory'
            ? 'Safest: nothing is written to this device.'
            : 'Encrypted on this device with your passphrase (AES-GCM, PBKDF2 600,000 rounds). If you forget the passphrase, enter the credential again.'}
        </p>
      </div>
      {store === 'encrypted' ? (
        <>
          <Field
            label="Passphrase"
            htmlFor={passId}
            error={passProblem ?? undefined}
            hint={`At least ${MIN_PASSPHRASE} characters. It is never stored and can’t be recovered.`}
          >
            <TextInput
              id={passId}
              type="password"
              autoComplete="new-password"
              value={pass}
              onChange={(e) => setPass(e.target.value)}
            />
          </Field>
          <Field label="Repeat passphrase" htmlFor={pass2Id}>
            <TextInput
              id={pass2Id}
              type="password"
              autoComplete="new-password"
              value={pass2}
              onChange={(e) => setPass2(e.target.value)}
            />
          </Field>
        </>
      ) : null}
      {error ? <Banner tone="bad">{error}</Banner> : null}
      <Button type="submit" variant="primary" icon="keyRound" loading={busy} disabled={!canSave}>
        {store === 'memory' ? 'Use for this session' : 'Encrypt and save'}
      </Button>
    </form>
  )
}
