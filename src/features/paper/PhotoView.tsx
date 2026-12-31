import { useEffect, useRef, useState } from 'react'
import { Sheet } from '../../ui/Sheet'
import { Button } from '../../ui/Button'
import { scale } from './align'
import form from './form.json'

/** Show the actual ink next to its reading. The canvas is never serialized or persisted. */
export function PhotoView({ canvas, row }: { canvas: HTMLCanvasElement; row?: number }) {
  const [open, setOpen] = useState(false)
  const [zoom, setZoom] = useState(false)
  const sample = useRef<HTMLCanvasElement>(null)
  const full = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const target = sample.current
    if (!target) return
    const y = row ? (form.firstY + (row - 1) * form.step - 12) * scale : 0
    const h = row ? 24 * scale : canvas.height
    target.width = canvas.width
    target.height = h
    target.getContext('2d')?.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h)
  }, [canvas, row])
  useEffect(() => {
    if (open) full.current?.getContext('2d')?.drawImage(canvas, 0, 0)
  }, [open, canvas])
  return (
    <>
      <button
        type="button"
        className="flex min-h-11 w-full items-center justify-center overflow-hidden rounded-lg border border-line bg-surface-2"
        onClick={() => setOpen(true)}
        aria-label={row ? 'Enlarge photo at row ' + row : 'Enlarge workout photo'}
      >
        <canvas ref={sample} className={row ? 'w-full' : 'max-h-44 max-w-full'} />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Workout photo" size="tall">
        <Button size="sm" onClick={() => setZoom(!zoom)}>
          {zoom ? 'Fit page' : 'Zoom in'}
        </Button>
        <div className="mt-3 overflow-auto" role="region" aria-label="Sheet details" tabIndex={0}>
          <canvas
            ref={full}
            width={canvas.width}
            height={canvas.height}
            className={zoom ? 'w-[56rem] max-w-none' : 'w-full'}
          />
        </div>
      </Sheet>
    </>
  )
}
