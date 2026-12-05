// A range of the visible law's frames watched closely (#1618, `path.ts --dump-frames <a-b>`): for
// each frame of it, its images (`dump.ts`) and its log — the path's own events injected before it,
// the last one, what the engine said of the image through its public diagnostic API (why it was
// drawn and every cause stamped on it: `cutAdopted`, `placementsGrown`, `placementsMoved`,
// `pageLanded`, … — `world.diagnostic.why`), the cut's counts of the frame (`world.onFrame`'s
// metrics: what its frustum rejected, its occlusion held and its post pass hid, its draws), and
// which of the objects added mid-path the image draws. No engine code: what a page may read.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { World } from '../../../../packages/sdk-browser/src/session/world/world.ts'
import type { WhyHandle } from '../../../../packages/sdk-browser/src/diagnostic/why/types.ts'
import { dumpFrame } from './dump.ts'
import { pixelsOf } from './judge.ts'
import type { Transfer } from './palette.ts'

/** The frame metrics a frame's log keeps. */
const METRICS = ['frustumRejected', 'occluded', 'postHidden', 'drawCalls', 'drawnTriangles']

/** `a-b` as the frames it names, both included. */
export function frameRange(text: string): [number, number] {
  const found = /^(\d+)-(\d+)$/.exec(text)
  if (!found || Number(found[2]) < Number(found[1]))
    throw new Error(`VISIBLE_LAW: --dump-frames takes <a-b>, not ${text}`)
  return [Number(found[1]), Number(found[2])]
}

/** What a frame of the range writes, besides its images. */
export type FrameEvents = {
  /** The path's events injected before the frame, and the last one of the path so far. */
  injected: string[]
  lastEvent: string
  /** The objects added mid-path, by identifier, and those the engine's image draws. */
  late: readonly number[]
  /** The engine frames given before the canvas held an image of this frame's pose (`pairing.ts`). */
  tries: number
  /** Whether the image repeats the one before though the view changed (`staleImage`): never judged. */
  stale: boolean
}

/** Watches `world`'s frames `range` and writes them under `dir`; `null` with no range. */
export async function watchFrames(world: World, dir: string, range: [number, number] | null) {
  if (!range) return null
  const why: WhyHandle = await world.diagnostic.why.open()
  let metrics: Record<string, unknown> = {}
  const off = world.onFrame((frame) => {
    metrics = frame.metrics as unknown as Record<string, unknown>
  })
  return {
    /** Writes frame `frame` when it lies in the range: its images and its log. */
    take(
      frame: number,
      image: { rgba: Uint8Array; width: number; height: number },
      reference: Uint16Array,
      drawn: Uint16Array,
      transfer: Transfer,
      events: FrameEvents,
    ) {
      // Read at every frame, so that a frame's log holds the images since the one before.
      const window = why.read()
      if (frame < range[0] || frame > range[1]) return
      dumpFrame(dir, frame, image, reference, drawn, transfer)
      const counts = pixelsOf(drawn)
      const images = (window?.images ?? [])
        .filter(({ role }) => role === 'main')
        .map(({ frame: at, verdict, because, reasons, causes }) => ({
          at,
          verdict,
          because,
          reasons,
          causes,
        }))
      const log = {
        frame,
        injected: events.injected,
        lastEvent: events.lastEvent,
        tries: events.tries,
        stale: events.stale,
        lateDrawn: events.late.filter((id) => counts.get(id)),
        lateAbsent: events.late.filter((id) => !counts.get(id)),
        images,
        metrics: Object.fromEntries(METRICS.map((key) => [key, metrics[key] ?? null])),
      }
      writeFileSync(join(dir, `frame-${frame}-events.json`), JSON.stringify(log, null, 1))
    },
    close() {
      off()
      why.close()
    },
  }
}
