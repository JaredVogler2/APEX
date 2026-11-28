/**
 * Storage health and full local deletion. Persistence is a request, not a guarantee: browsers may
 * still evict site data (notably WebKit for sites not used for a while), so the UI pairs this with
 * export reminders.
 */
import Dexie from 'dexie'
import { DB_NAMES } from './db'

export interface StorageHealth {
  supported: boolean
  persisted: boolean | null
  usageBytes: number | null
  quotaBytes: number | null
}

export async function getStorageHealth(): Promise<StorageHealth> {
  const sm = typeof navigator !== 'undefined' ? navigator.storage : undefined
  if (!sm) return { supported: false, persisted: null, usageBytes: null, quotaBytes: null }
  const persisted = await (
    typeof sm.persisted === 'function' ? sm.persisted() : Promise.resolve(null)
  ).catch(() => null)
  const est = await (
    typeof sm.estimate === 'function' ? sm.estimate() : Promise.resolve(undefined)
  ).catch(() => undefined)
  return {
    supported: true,
    persisted,
    usageBytes: est?.usage ?? null,
    quotaBytes: est?.quota ?? null,
  }
}

/** Asks the browser to keep APEX data under storage pressure. Returns the resulting state. */
export async function requestPersistence(): Promise<boolean | null> {
  try {
    if (!navigator.storage?.persist) return null
    return await navigator.storage.persist()
  } catch {
    return null
  }
}

export function formatBytes(n: number | null): string {
  if (n === null) return 'unknown'
  if (n < 1024) return `${n} B`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`
  return `${(n / 1024 ** 3).toFixed(1)} GB`
}

/** Device-level AI settings, encrypted credential and usage log (see ai/store.ts); never exported. */
export const AI_DB_NAME = 'apex-ai'
export const LOCAL_KEY_PREFIX = 'apex.'

/**
 * Deletes every APEX database (real, demo, AI), app caches and local preferences. The caller
 * must close open Dexie connections first (or reload immediately after).
 */
export async function deleteEverything(): Promise<void> {
  await Promise.allSettled([
    Dexie.delete(DB_NAMES.real),
    Dexie.delete(DB_NAMES.demo),
    Dexie.delete(AI_DB_NAME),
  ])
  try {
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys()
      await Promise.all(keys.filter((k) => k.startsWith('apex-')).map((k) => caches.delete(k)))
    }
  } catch {
    /* caches unavailable */
  }
  try {
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k?.startsWith(LOCAL_KEY_PREFIX)) keys.push(k)
    }
    keys.forEach((k) => localStorage.removeItem(k))
    sessionStorage.clear()
  } catch {
    /* storage blocked */
  }
}
