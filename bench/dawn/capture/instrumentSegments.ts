// The segments an instrument reads at (#1598): which one plays and the count of its images, and the
// handle every instrument gives back (`segment`, `done`), and the frame hook every instrument reads through.
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import { imageNumber } from './imageNumbers.ts'
import type { InstrumentRig } from './vanLock.ts'

/** The segment that plays (`label`, `null` between two) and the images read in it (`index`), and `handle`, which
 *  gives the instrument's `segment` — the segment that plays now, by its label and its name — and its `done`,
 *  which stops the frame hook and waits for the reads still landing. `at` is the segments `--instrument-at` names. */
export function segmentsOf(at: readonly string[]) {
  const playing: { label: string | null; index: number } = { label: null, index: 0 }
  return {
    playing,
    handle(stop: () => void, pending: readonly Promise<unknown>[]) {
      return {
        segment(label: string | null, name = label) {
          playing.label = label !== null && at.includes(name!) ? label : null
          playing.index = 0
        },
        async done() {
          stop()
          await Promise.all(pending)
        },
      }
    },
  }
}

/** The engine's runtime the instrument reads (`watched.runtime`), refused where none was seen: armed too late. */
export function seenRuntime(runtime: WebgpuPagesRuntime | null | undefined) {
  if (!runtime)
    throw new Error('BENCH_INSTRUMENT: no runtime of the engine was seen; armed too late?')
  return runtime
}

/** Hooks the frames of `rig` for the instrument `name` reading at the segments `at` names: each frame's `image` is told its head line —
 *  the segment that plays, the image in it, the frame —, the frame's number and the segment that plays; what it throws is said, never
 *  thrown into the engine's frame. The handle (`segmentsOf`) waits for the reads `pending` holds. */
export function instrumentImages(
  rig: Pick<InstrumentRig, 'world'>,
  name: string,
  at: readonly string[],
  pending: readonly Promise<unknown>[],
  image: (
    head: string,
    frame: number | null,
    playing: { label: string | null; index: number },
  ) => void,
) {
  const segments = segmentsOf(at)
  const { playing } = segments
  const stop = rig.world.onFrame(({ metrics }) => {
    const frame = imageNumber(metrics)
    const index = playing.label === null ? '-' : ++playing.index
    const head = `[bench] ${name} ${playing.label} image ${index} (frame ${frame ?? 'held'})`
    try {
      image(head, frame, playing)
    } catch (error) {
      console.error(`${head}: the instrument failed: ${(error as Error).stack ?? error}`)
    }
  })
  return segments.handle(stop, pending)
}
