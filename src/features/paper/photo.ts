import type { GrayImage } from './align'
import type { Scan } from './scan'

async function decode(file: File) {
  // Use the browser decoder for camera orientation. Never send the file or its metadata.
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const canvas = document.createElement('canvas')
    const ratio = Math.min(1, 2200 / Math.max(img.naturalWidth, img.naturalHeight))
    canvas.width = Math.round(img.naturalWidth * ratio)
    canvas.height = Math.round(img.naturalHeight * ratio)
    const context = canvas.getContext('2d')!
    context.fillStyle = 'white'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(img, 0, 0, canvas.width, canvas.height)
    const { width, height } = canvas
    const { data } = context.getImageData(0, 0, width, height)
    const pixels = new Uint8Array(width * height)
    for (let i = 0; i < pixels.length; i++) {
      pixels[i] = (data[4 * i]! + 2 * data[4 * i + 1]! + data[4 * i + 2]!) / 4
    }
    return { canvas, image: { width, height, pixels } }
  } finally {
    URL.revokeObjectURL(url)
  }
}

function preview({ pixels, width, height }: GrayImage) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  const frame = context.createImageData(width, height)
  for (let i = 0; i < pixels.length; i++) {
    frame.data[4 * i] = frame.data[4 * i + 1] = frame.data[4 * i + 2] = pixels[i]!
    frame.data[4 * i + 3] = 255
  }
  context.putImageData(frame, 0, 0)
  return canvas
}

export async function readPhoto(file: File) {
  const { canvas, image } = await decode(file)
  let worker: Worker | undefined
  try {
    const reader = new Worker(new URL('./reader.worker.ts', import.meta.url), { type: 'module' })
    worker = reader
    const result = await new Promise<Scan>((resolve, reject) => {
      reader.onmessage = (event: MessageEvent<Scan>) => resolve(event.data)
      reader.onerror = reject
      reader.postMessage(image, [image.pixels.buffer])
    })
    return result
      ? { canvas: preview(result.page), header: result.header, rows: result.rows }
      : { canvas, header: null, rows: [] }
  } catch {
    // Keep manual review available when the browser cannot start the scanner.
    return { canvas, header: null, rows: [] }
  } finally {
    worker?.terminate()
  }
}
export type Photo = Awaited<ReturnType<typeof readPhoto>>
