// The page of the screen-memory proof: the same generated worlds drawn at two sizes, the engine's
// allocation ledger read by label once their image is drawn, in bytes per pixel. A target that
// follows the screen holds the same bytes a pixel at both; the shadows' pools and tables do not.
import { backdropScene } from '../../kit/device/backdropScene.ts'
import { sunlitEngine } from '../../kit/device/sceneImageProof.ts'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { untag } from '../../kit/fakeDevice/fakeWebgpuDevice.ts'

const SIZES = [
  [640, 400],
  [1280, 800],
] as const
/** What stands before the backdrop. */
export const KINDS = ['opaque', 'glass', 'mirror', 'temporal'] as const
export type Kind = (typeof KINDS)[number]

const scene = (kind: Kind) =>
  backdropScene({ glass: kind === 'glass' ? {} : undefined, mirror: kind === 'mirror' })

/** Bytes a pixel, by label, at each size, for each kind. */
export type ScreenReading = Record<Kind, Record<string, number>[]>

export const run = () =>
  runOnDevice<{ perPixel: ScreenReading }>(async (device, events, result) => {
    const perPixel = (result.perPixel = {} as ScreenReading)
    for (const kind of KINDS)
      for (const [width, height] of SIZES) {
        const { backend, release } = await sunlitEngine(scene(kind), device, events, {
          viewport: [width, height],
          temporalAntialiasing: kind === 'temporal',
          // The display's own size: the default fraction is the display's to choose, by its size.
          renderScale: 1,
          images: 4,
        })
        // A label carries its session's tag, another in each world opened here: the two sizes are
        // compared label by label without it (`untag`).
        const bytes: Record<string, number> = {}
        for (const [label, held] of Object.entries(backend.metrics().gpuAllocatedByLabel ?? {})) {
          const bare = untag(label) ?? ''
          bytes[bare] = (bytes[bare] ?? 0) + held / (width * height)
        }
        ;(perPixel[kind] ??= []).push(bytes)
        await release()
        await device.queue.onSubmittedWorkDone()
      }
  })
