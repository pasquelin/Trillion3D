// A glass pixel's reflection history through the images (#1598, `--instrument glass-pixel:x,y`): at
// each image of the segments `--instrument-at` names, for the render pixel the display pixel (x, y)
// of the captured image lies on, beside the image's number:
//   - what the CPU told the reflections' view (`ReflectionFrame`: still, movers, see-through movers,
//     the layers' own motion, a front surface traced) and the inputs of the layers' own motion as
//     the accumulation met them — the layers' motion target drawn at, the history's image, the
//     images the camera stood, the grid that image was drawn on against this one's, measured —, the
//     image before's as it ended (the target and the grid move at this image's blend and temporal
//     passes, after the accumulation);
//   - for the opaque surface and the transparents' front one, from the accumulation's own code run
//     again over the image's own groups (`glassPixelGpu.ts`): whether it reflects, its roughness,
//     every bit of `ReflectionView.temporal.w`, the layers' motion texel, which gates of
//     `temporalPixel` decided its history, the counts, the last image's texel, the replay's and the
//     one the image wrote (`glassPixelReport.ts`).
// The replay reads what the image left: the layers' motion target as this image drew it, where the
// accumulation read it as the image before drew it. Where that turned the front surface's verdict,
// the replay's texel is not the one the image wrote, and the surface's last line says so.
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import type { ReflectionFrame } from '../../../packages/sdk-browser/src/lighting/reflections/viewWrite.ts'
import { imageNumber } from './imageNumbers.ts'
import { imagePixel } from './vanProbesReport.ts'
import { watched } from './vanPose.ts'
import type { InstrumentRig } from './vanLock.ts'
import type { InstrumentAsk } from './vanPoseReport.ts'
import {
  loadGlassEngine,
  prepareGlass,
  readGlass,
  SURFACES,
  type GlassEngine,
  type GlassWords,
} from './glassPixelGpu.ts'
import { glassOf, SURFACE_WORDS, surfaceLines } from './glassPixelReport.ts'

/** What the CPU held of the view at an image's end. */
interface CpuSide {
  measured: boolean
  stood: number
  seen: number
  drawnAt: number | null
  grid: number[]
  target: number[]
}

/** The view's CPU side at this image's end (`layersOwnMotion`'s inputs). */
function cpuSide(rt: WebgpuPagesRuntime): CpuSide {
  const { gpu } = rt
  const velocity = gpu.velocity
  return {
    measured: !!velocity?.measured,
    stood: velocity?.frame.stood ?? 0,
    seen: velocity?.frame.seen ?? -1,
    drawnAt: gpu.layerMotion?.drawnAt ?? null,
    grid: Array.from(velocity?.frame.previousRender ?? []),
    target: [...gpu.targetSize],
  }
}

const flag = (v: boolean | undefined) => (v === undefined ? '?' : v ? 1 : 0)

/** The CPU's line: what the reflections' view was told, and the layers' own motion's inputs as the accumulation met them. */
function cpuLine(rt: WebgpuPagesRuntime, now: CpuSide, before: CpuSide | null) {
  const frame: Partial<ReflectionFrame> = rt.gpu.reflection?.frame ?? {}
  const told =
    `still ${flag(frame.still)}, movers ${flag(frame.movers)}, ` +
    `see-through movers ${flag(frame.layerMovers)}, layers' own motion ${flag(frame.layersOwn)}, ` +
    `front traced ${flag(frame.front)}`
  const grids = before && `grid ${before.grid.join('×')} against ${now.target.join('×')}`
  const met = before
    ? `drawn at ${before.drawnAt ?? 'none'} against the history's image ${before.seen}, ${grids}`
    : 'no image before was seen'
  return (
    `[bench] glass-pixel   cpu: ${told} | stood ${now.stood}, measured ${flag(now.measured)} | ` +
    `layers' motion as the accumulation met it: ${met}; at this image's end drawn at ${now.drawnAt ?? 'none'}`
  )
}

/** What every read of a run goes through: the runtime, the engine's modules, the device, the rig, what was asked, the layers' motion's
 *  bound (`LAYER_APART`), and the reads still landing. */
interface GlassRun {
  rt: WebgpuPagesRuntime
  engine: GlassEngine
  io: { gpu: InstrumentRig['gpu']; device: GPUDevice }
  rig: InstrumentRig
  ask: InstrumentAsk
  apart: number
  pending: Promise<void>[]
}

/** The reads of the image `now` (the CPU side of the image before, `last`), encoded before the next frame; said once they land. */
function readImage(run: GlassRun, head: string, now: CpuSide, last: CpuSide | null) {
  const { rt, engine, ask } = run
  const canvas = run.rig.canvas()
  if (!canvas) return void console.error(`${head}: no image drawn yet`)
  const size = [canvas.width, canvas.height]
  const coord = imagePixel(ask.pixel, size, now.target)
  const side = engine.constants.REFLECTION_SIDE
  const origin = coord.map((v) => Math.floor(v / side) * side)
  const where =
    `${head}: display (${ask.pixel.join(', ')}) of ${size.join('×')} → render ` +
    `(${coord.join(', ')}) of ${now.target.join('×')}, tile (${origin.join(', ')})`
  const cpu = cpuLine(rt, now, last)
  const said = ({ words, missing, error }: GlassWords) => {
    const lines = [where, cpu]
    if (missing.length)
      lines.push(`${head}: the notes found no single line of: ${missing.join(' | ')}`)
    if (error) lines.push(`${head}: the read's error: ${error}`)
    if (words)
      SURFACES.forEach((name, k) =>
        appendAll(lines, surfaceLines(name, glassOf(words, k * SURFACE_WORDS), run.apart, missing)),
      )
    console.error(lines.join('\n'))
  }
  run.pending.push(
    readGlass(run.io, engine, rt, coord, origin).then(said, (error) =>
      console.error(`${head}: the read failed: ${error}`),
    ),
  )
}

/** The glass pixel read at each image of the segments `ask` names (`armInstrument` before the page opened): `segment` says the
 *  segment that plays, `null` between two; `done` waits for the reads still landing and stops. */
export async function openGlassPixel(ask: InstrumentAsk, root: string, rig: InstrumentRig) {
  const rt = watched.runtime
  if (!rt) throw new Error('BENCH_INSTRUMENT: no runtime of the engine was seen; armed too late?')
  const engine = await loadGlassEngine(root)
  const io = { gpu: rig.gpu, device: rig.device }
  const apart = engine.reproject.LAYER_APART
  const run: GlassRun = { rt, engine, io, rig, ask, apart, pending: [] }
  let label: string | null = null,
    index = 0,
    before: CpuSide | null = null
  const stop = rig.world.onFrame(({ metrics }) => {
    const now = cpuSide(rt)
    const last = before
    before = now
    const frame = imageNumber(metrics)
    const at = label === null ? '-' : ++index
    const head = `[bench] glass-pixel ${label} image ${at} (frame ${frame ?? 'held'})`
    // An error of the instrument is said, never thrown into the engine's frame.
    try {
      // The entry is made off the frame from the first image, before the segments it reads at.
      prepareGlass(engine, rig.device, rt)
      if (label === null) return
      // A held image drew nothing new: its reflections are the last image's.
      if (frame === null) return void console.error(`${head}: held, nothing read`)
      readImage(run, head, now, last)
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
      await Promise.all(run.pending)
    },
  }
}
