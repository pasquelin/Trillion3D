// A display pixel's temporal anti-aliasing through the images (#1598, `--instrument taa-pixel:x,y`):
// at each image of the segments `--instrument-at` names, beside the image's number, what the CPU
// told the pass (the velocity stage's words: measured, still, something moving by itself, a
// see-through surface moving; the images the camera stood, the still images accumulated), then, from
// the pass's own programs run again over the image's own groups (`taaPixelGpu.ts`): the shading
// rejection of the grid texel the pixel reads — whether it stands still and measures against the
// colour history at its sample points, the layers over it, the flicker, the measure, the lift — and
// the history update of the pixel — the rejection it reads, the word, the motion it follows, the
// history read, the weights and the reach, the box, the clamp and the blend (`taaPixelReport.ts`).
// The programs are watched from before the page opens (`armTaaPixel`).
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'
import type * as Slot from '../../../packages/sdk-browser/src/frame/loop/slot.ts'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import { STILL_SLIDE } from '../../../packages/sdk-browser/src/post/taa/historyWgsl.ts'
import { imageNumber } from './imageNumbers.ts'
import { watched } from './vanPose.ts'
import type { InstrumentRig } from './vanLock.ts'
import { engineModule } from './vanPoseProbe.ts'
import type { InstrumentAsk } from './vanPoseReport.ts'
import { prepareTaa, readTaa, type TaaWords } from './taaPixelGpu.ts'
import { rejectionLines, rejectionOf, updateLines, updateOf } from './taaPixelReport.ts'

const flag = (v: boolean | undefined) => (v === undefined ? '?' : v ? 1 : 0)

/** The CPU's line: the velocity stage's words of the image and the pass's counts, as the image ended. */
function cpuLine({ gpu }: WebgpuPagesRuntime) {
  const velocity = gpu.velocity
  const state = velocity?.frame
  const told =
    `measured ${flag(velocity?.measured)}, still ${flag(velocity?.still)}, movers ${flag(velocity?.movers)}, ` +
    `see-through movers ${flag(velocity?.layerMovers)}, scene scanned ${flag(velocity?.scan)}, placements moved ${flag(velocity?.moved)}`
  const counts = state
    ? `history ${flag(state.hasHistory)}, the camera stood ${state.stood} images, still images accumulated ${state.accumulated}, ` +
      `sample ${state.sample}, the pass ${state.active ? 'accumulates' : 'idle'}`
    : 'no velocity stage'
  return `[bench] taa-pixel   cpu: ${told} | ${counts}`
}

/** The lines of one read. */
function readLines(head: string, { words, said, error }: TaaWords) {
  const lines = said.map((s) => `${head}: ${s}`)
  if (error) lines.push(`${head}: the read's error: ${error}`)
  if (words) {
    appendAll(lines, rejectionLines(rejectionOf(words), STILL_SLIDE))
    appendAll(lines, updateLines(updateOf(words)))
  }
  return lines
}

/** The TAA pixel read at each image of the segments `ask` names (`armInstrument`, `armTaaPixel` before the page opened): `segment` says
 *  the segment that plays, `null` between two; `done` waits for the reads still landing and stops. */
export async function openTaaPixel(ask: InstrumentAsk, root: string, rig: InstrumentRig) {
  const rt = watched.runtime
  if (!rt) throw new Error('BENCH_INSTRUMENT: no runtime of the engine was seen; armed too late?')
  const slot = await engineModule<typeof Slot>(root, 'packages/sdk-browser/src/frame/loop/slot.ts')
  const io = { gpu: rig.gpu, device: rig.device }
  const pending: Promise<void>[] = []
  let label: string | null = null,
    index = 0
  const stop = rig.world.onFrame(({ metrics }) => {
    const frame = imageNumber(metrics)
    const head = `[bench] taa-pixel ${label} image ${label === null ? '-' : ++index} (frame ${frame ?? 'held'})`
    // An error of the instrument is said, never thrown into the engine's frame.
    try {
      // The programs are made off the frame from the first image they are dispatched in.
      prepareTaa(rig.device)
      if (label === null) return
      if (frame === null) return void console.error(`${head}: held, nothing read`)
      const canvas = rig.canvas()
      if (!canvas) return void console.error(`${head}: no image drawn yet`)
      slot.releaseHeld(rt)
      const where = `${head}: display (${ask.pixel.join(', ')}) of ${canvas.width}×${canvas.height}`
      const cpu = cpuLine(rt)
      pending.push(
        readTaa(io, ask.pixel, [canvas.width, canvas.height]).then(
          (read) => console.error([where, cpu, ...readLines(head, read)].join('\n')),
          (error) => console.error(`${head}: the read failed: ${error}`),
        ),
      )
    } catch (error) {
      console.error(`${head}: the instrument failed: ${(error as Error).stack ?? error}`)
    }
  })
  return {
    /** The segment playing now, by its label and its name, `null` between two. */
    segment(playing: string | null, name = playing) {
      label = playing !== null && ask.at.includes(name!) ? playing : null
      index = 0
    },
    async done() {
      stop()
      await Promise.all(pending)
    },
  }
}
