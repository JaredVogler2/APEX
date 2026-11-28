/** Saves a file locally (no network). Uses the Web Share sheet on platforms that prefer it. */
export async function saveFile(
  filename: string,
  content: string,
  mime: string,
): Promise<'shared' | 'downloaded'> {
  const blob = new Blob([content], { type: mime })
  const file = typeof File !== 'undefined' ? new File([blob], filename, { type: mime }) : null
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean }
  const preferShare =
    /iPhone|iPad|iPod/.test(navigator.userAgent) &&
    (window.matchMedia?.('(display-mode: standalone)').matches ?? false)
  if (preferShare && file && nav.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename })
      return 'shared'
    } catch {
      /* fall through to download */
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return 'downloaded'
}

export function dateStamp(ms = Date.now()): string {
  return new Date(ms).toISOString().slice(0, 10)
}

export async function readFileText(file: File, maxBytes: number): Promise<string> {
  if (file.size > maxBytes) throw new Error('File is too large.')
  return file.text()
}
