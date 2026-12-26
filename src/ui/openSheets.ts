/**
 * The open sheets, the topmost last. A modal dialog covers everything outside it, and screen readers
 * skip what it covers, so a message has to be shown inside the topmost one.
 */
let open: HTMLDialogElement[] = []
const listeners = new Set<() => void>()

function set(next: HTMLDialogElement[]): void {
  open = next
  for (const tell of listeners) tell()
}

export const sheetOpened = (d: HTMLDialogElement): void => set([...open.filter((x) => x !== d), d])

export const sheetClosed = (d: HTMLDialogElement): void => {
  if (open.includes(d)) set(open.filter((x) => x !== d))
}

export const topSheet = (): HTMLDialogElement | null => open.at(-1) ?? null

export const onSheetsChange = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
