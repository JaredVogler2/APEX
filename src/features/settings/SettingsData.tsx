import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useSetting } from '../../app/db-context'
import { navigate } from '../../app/router'
import { RepoError } from '../../data/errors'
import {
  MAX_IMPORT_BYTES,
  applyImport,
  bodyMassToCsv,
  buildEncryptedBackup,
  buildExport,
  decryptBackup,
  parseImportText,
  previewImport,
  setsToCsv,
  type ImportPreview,
  type ImportStrategy,
} from '../../data/exportImport'
import { DecryptError } from '../../data/crypto'
import { SETTINGS } from '../../data/settings'
import {
  deleteEverything,
  formatBytes,
  getStorageHealth,
  requestPersistence,
  type StorageHealth,
} from '../../data/storage'
import { postTabMessage } from '../../data/tabs'
import { closeAiDb } from '../../ai/store'
import { vault } from '../../ai/vault'
import { setSetting } from '../../data/repositories/settings'
import { exerciseName } from '../../domain/catalog/catalog'
import { formatLocalDate, localDateOf } from '../../domain/time/time'
import { Button } from '../../ui/Button'
import { dateStamp, readFileText, saveFile } from '../../ui/download'
import { Banner, Card, Field, SectionTitle, Segmented, TextInput } from '../../ui/primitives'
import { ConfirmSheet, Sheet } from '../../ui/Sheet'
import { useToast } from '../../ui/Toast'
import { SettingsPage } from './SettingsPage'

export function SettingsData() {
  const { db, ctx, mode } = useDb()
  const toast = useToast()
  const [lastExportAt] = useSetting(SETTINGS.lastExportAt)
  const [health, setHealth] = useState<StorageHealth | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [backupOpen, setBackupOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const profile = useLiveQuery(() => db.profiles.get('primary'), [db])
  const unit = profile?.unitSystem ?? 'lb'

  useEffect(() => {
    void getStorageHealth().then(setHealth)
  }, [])

  async function markExported() {
    await setSetting(ctx('system'), SETTINGS.lastExportAt, Date.now())
  }

  async function exportJson() {
    setBusy('json')
    try {
      const data = await buildExport(db, __APP_VERSION__)
      await saveFile(
        `apex-export-${mode === 'demo' ? 'DEMO-' : ''}${dateStamp()}.json`,
        JSON.stringify(data, null, 1),
        'application/json',
      )
      await markExported()
      toast({
        message: 'Export saved. It is not encrypted — store it somewhere private.',
        tone: 'good',
      })
    } catch {
      toast({ message: 'Export failed.', tone: 'bad' })
    } finally {
      setBusy(null)
    }
  }

  async function exportCsv(kind: 'sets' | 'body') {
    setBusy(kind)
    try {
      if (kind === 'sets') {
        const sets = await db.sets.toArray()
        await saveFile(
          `apex-sets-${dateStamp()}.csv`,
          setsToCsv(sets, exerciseName, unit),
          'text/csv',
        )
      } else {
        await saveFile(
          `apex-body-mass-${dateStamp()}.csv`,
          bodyMassToCsv(await db.bodyMetrics.toArray()),
          'text/csv',
        )
      }
    } finally {
      setBusy(null)
    }
  }

  return (
    <SettingsPage
      title="Data & backup"
      subtitle="Everything is stored in this browser on this device."
    >
      {mode === 'demo' ? (
        <Banner tone="warn" title="You are in demo mode">
          Exports and imports here affect the demo database only.
        </Banner>
      ) : null}

      <SectionTitle>Storage</SectionTitle>
      <Card>
        {health === null ? (
          <p className="text-text-2">Checking storage…</p>
        ) : !health.supported ? (
          <p className="text-text-2">This browser does not report storage details.</p>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[15px]">Protected from automatic cleanup</span>
              <span
                className={health.persisted ? 'font-semibold text-good' : 'font-semibold text-warn'}
              >
                {health.persisted ? 'Yes' : health.persisted === false ? 'Not yet' : 'Unknown'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[15px]">Space used</span>
              <span className="num font-semibold">
                {formatBytes(health.usageBytes)}
                {health.quotaBytes ? ` of ${formatBytes(health.quotaBytes)}` : ''}
              </span>
            </div>
            {!health.persisted ? (
              <Button
                variant="secondary"
                block
                onClick={async () => {
                  const r = await requestPersistence()
                  setHealth(await getStorageHealth())
                  toast({
                    message: r
                      ? 'Storage protection granted.'
                      : 'The browser declined. Installing APEX to your home screen and exporting backups helps.',
                    tone: r ? 'good' : 'warn',
                  })
                }}
              >
                Ask the browser to keep my data
              </Button>
            ) : null}
            <p className="text-[13px] text-text-2">
              Even protected storage can be lost if you clear browsing data, use private mode, or
              the browser removes data for an unused site. Regular backups are the only reliable
              protection.
            </p>
          </div>
        )}
      </Card>

      <SectionTitle>Back up</SectionTitle>
      <Card className="space-y-3">
        <p className="text-[15px] text-text-2">
          Last export:{' '}
          <span className="font-semibold text-text">
            {lastExportAt
              ? formatLocalDate(
                  localDateOf(lastExportAt, Intl.DateTimeFormat().resolvedOptions().timeZone),
                  { withYear: true },
                )
              : 'never'}
          </span>
        </p>
        <Button variant="primary" block icon="lock" onClick={() => setBackupOpen(true)}>
          Encrypted backup (recommended)
        </Button>
        <Button
          variant="secondary"
          block
          icon="download"
          loading={busy === 'json'}
          onClick={() => void exportJson()}
        >
          Export all data (JSON)
        </Button>
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="secondary"
            size="sm"
            loading={busy === 'sets'}
            onClick={() => void exportCsv('sets')}
          >
            Sets (CSV)
          </Button>
          <Button
            variant="secondary"
            size="sm"
            loading={busy === 'body'}
            onClick={() => void exportCsv('body')}
          >
            Body mass (CSV)
          </Button>
        </div>
        <p className="text-[13px] text-text-2">
          Exports never include AI credentials. JSON and CSV files are readable by anyone who gets
          them.
        </p>
      </Card>

      <SectionTitle>Restore</SectionTitle>
      <ImportCard />

      <SectionTitle>Delete</SectionTitle>
      <Card className="space-y-3">
        <p className="text-[15px] text-text-2">
          Permanently removes all APEX data on this device: training history, demo data, settings
          and any saved AI credentials.
        </p>
        <Button variant="danger" block icon="trash" onClick={() => setDeleteOpen(true)}>
          Delete all data
        </Button>
      </Card>

      <BackupSheet
        open={backupOpen}
        onClose={() => setBackupOpen(false)}
        onDone={() => void markExported()}
      />
      <DeleteAllSheet open={deleteOpen} onClose={() => setDeleteOpen(false)} />
    </SettingsPage>
  )
}

function BackupSheet({
  open,
  onClose,
  onDone,
}: {
  open: boolean
  onClose: () => void
  onDone: () => void
}) {
  const { db, mode } = useDb()
  const toast = useToast()
  const [pass, setPass] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const tooShort = pass.length > 0 && pass.length < 10
  const mismatch = confirm.length > 0 && pass !== confirm
  return (
    <Sheet open={open} onClose={onClose} title="Encrypted backup">
      <div className="space-y-4">
        <p className="text-[15px] text-text-2">
          The backup is encrypted on this device with AES-256 using a key derived from your
          passphrase. APEX never stores the passphrase — if you forget it, the backup cannot be
          opened.
        </p>
        <Field
          label="Passphrase"
          hint="At least 10 characters. A few random words work well."
          error={tooShort ? 'Use at least 10 characters.' : undefined}
          htmlFor="bk-pass"
        >
          <TextInput
            id="bk-pass"
            type="password"
            autoComplete="new-password"
            value={pass}
            onChange={(e) => setPass(e.target.value)}
          />
        </Field>
        <Field
          label="Repeat passphrase"
          error={mismatch ? 'Passphrases do not match.' : undefined}
          htmlFor="bk-pass2"
        >
          <TextInput
            id="bk-pass2"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </Field>
        <Button
          variant="primary"
          block
          size="lg"
          loading={busy}
          disabled={pass.length < 10 || pass !== confirm}
          onClick={async () => {
            setBusy(true)
            try {
              const env = await buildEncryptedBackup(db, __APP_VERSION__, pass)
              await saveFile(
                `apex-backup-${mode === 'demo' ? 'DEMO-' : ''}${dateStamp()}.apexbackup`,
                JSON.stringify(env),
                'application/octet-stream',
              )
              onDone()
              toast({ message: 'Encrypted backup saved.', tone: 'good' })
              setPass('')
              setConfirm('')
              onClose()
            } catch {
              toast({ message: 'Backup failed.', tone: 'bad' })
            } finally {
              setBusy(false)
            }
          }}
        >
          Create backup
        </Button>
      </div>
    </Sheet>
  )
}

function ImportCard() {
  const { db, ctx, mode } = useDb()
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [needPass, setNeedPass] = useState<unknown>(null)
  const [pass, setPass] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [strategy, setStrategy] = useState<ImportStrategy>('merge')
  const [busy, setBusy] = useState(false)

  async function onFile(file: File) {
    setError(null)
    setPreview(null)
    try {
      const text = await readFileText(file, MAX_IMPORT_BYTES)
      const parsed = parseImportText(text)
      if (parsed.kind === 'encrypted') {
        setNeedPass(parsed.envelope)
        return
      }
      setPreview(await previewImport(db, parsed.data))
    } catch (e) {
      setError(
        e instanceof RepoError
          ? `${e.userMessage}${e.issues?.length ? ` First issue: ${e.issues[0]}` : ''}`
          : e instanceof Error
            ? e.message
            : 'Could not read the file.',
      )
    }
  }

  return (
    <Card className="space-y-3">
      <p className="text-[15px] text-text-2">
        Import a JSON export or an encrypted backup. You'll see exactly what changes before anything
        is written, and a failed import changes nothing.
      </p>
      <input
        ref={input}
        type="file"
        accept=".json,.apexbackup,application/json,application/octet-stream"
        className="sr-only"
        aria-label="Choose backup file"
        data-testid="import-file"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void onFile(f)
        }}
      />
      <Button variant="secondary" block icon="upload" onClick={() => input.current?.click()}>
        Choose file…
      </Button>
      {error ? (
        <Banner tone="bad" role="alert" title="Import rejected">
          {error}
        </Banner>
      ) : null}

      <Sheet
        open={needPass !== null}
        onClose={() => {
          setNeedPass(null)
          setPass('')
        }}
        title="Unlock backup"
      >
        <div className="space-y-3">
          <Field label="Backup passphrase" htmlFor="imp-pass">
            <TextInput
              id="imp-pass"
              type="password"
              autoComplete="current-password"
              value={pass}
              onChange={(e) => setPass(e.target.value)}
            />
          </Field>
          <Button
            variant="primary"
            block
            loading={busy}
            disabled={!pass}
            onClick={async () => {
              setBusy(true)
              try {
                const data = await decryptBackup(needPass, pass)
                setNeedPass(null)
                setPass('')
                setPreview(await previewImport(db, data))
              } catch (e) {
                setError(
                  e instanceof DecryptError
                    ? e.message
                    : e instanceof RepoError
                      ? e.userMessage
                      : 'Could not open the backup.',
                )
                setNeedPass(null)
                setPass('')
              } finally {
                setBusy(false)
              }
            }}
          >
            Decrypt and preview
          </Button>
        </div>
      </Sheet>

      <Sheet
        open={preview !== null}
        onClose={() => setPreview(null)}
        title="Review import"
        size="tall"
      >
        {preview ? (
          <div className="space-y-4" data-testid="import-preview">
            {preview.fileMode === 'demo' && mode === 'real' ? (
              <Banner tone="bad" title="This file contains demo data">
                Demo data can't be imported into your real records.
              </Banner>
            ) : null}
            <p className="text-[15px] text-text-2">
              Exported{' '}
              {formatLocalDate(new Date(preview.exportedAt).toISOString().slice(0, 10), {
                withYear: true,
              })}{' '}
              · APEX {preview.appVersion} · {preview.totals.incoming} records
            </p>
            <table className="w-full text-[14px]">
              <caption className="sr-only">Changes by table</caption>
              <thead>
                <tr className="text-left text-text-2">
                  <th className="py-1 font-semibold">Data</th>
                  <th className="py-1 text-right font-semibold">New</th>
                  <th className="py-1 text-right font-semibold">Newer</th>
                  <th className="py-1 text-right font-semibold">Same</th>
                </tr>
              </thead>
              <tbody>
                {preview.tables
                  .filter((t) => t.incoming > 0)
                  .map((t) => (
                    <tr key={t.table} className="border-t border-line">
                      <td className="py-1.5">{t.table}</td>
                      <td className="num py-1.5 text-right">{t.added}</td>
                      <td className="num py-1.5 text-right">{t.updated}</td>
                      <td className="num py-1.5 text-right">{t.identical}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
            <Segmented
              label="Import mode"
              value={strategy}
              onChange={setStrategy}
              options={[
                { value: 'merge', label: 'Merge' },
                { value: 'replace', label: 'Replace all' },
              ]}
            />
            <p className="text-[13px] text-text-2">
              {strategy === 'merge'
                ? 'Adds new records and updates ones that are newer in the file. Nothing is deleted.'
                : 'Deletes everything currently on this device, then restores the file exactly.'}
            </p>
            <Button
              variant={strategy === 'replace' ? 'danger' : 'primary'}
              block
              size="lg"
              loading={busy}
              disabled={preview.fileMode === 'demo' && mode === 'real'}
              onClick={async () => {
                setBusy(true)
                try {
                  const r = await applyImport(ctx('import'), preview, strategy)
                  toast({ message: `Imported ${r.written} records.`, tone: 'good' })
                  setPreview(null)
                  const p = await db.profiles.get('primary')
                  if (p?.onboardingCompletedAt) navigate({ name: 'home' }, { replace: true })
                } catch (e) {
                  setError(
                    e instanceof RepoError ? e.userMessage : 'Import failed; nothing was changed.',
                  )
                  setPreview(null)
                } finally {
                  setBusy(false)
                }
              }}
            >
              {strategy === 'replace' ? 'Replace my data' : 'Import'}
            </Button>
          </div>
        ) : null}
      </Sheet>
    </Card>
  )
}

function DeleteAllSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { db } = useDb()
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <ConfirmSheet
      open={open}
      title="Delete all data?"
      tone="danger"
      busy={busy || typed.trim().toUpperCase() !== 'DELETE'}
      confirmLabel="Delete everything"
      onCancel={() => {
        setTyped('')
        onClose()
      }}
      onConfirm={async () => {
        setBusy(true)
        db.close()
        closeAiDb()
        vault().lock()
        await deleteEverything()
        postTabMessage({ type: 'data-reset' })
        window.location.replace('/')
      }}
      body={
        <div className="space-y-3">
          <p>This cannot be undone. Export a backup first if you might want this data later.</p>
          <Field label='Type "DELETE" to confirm' htmlFor="del-confirm">
            <TextInput
              id="del-confirm"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
            />
          </Field>
        </div>
      }
    />
  )
}
