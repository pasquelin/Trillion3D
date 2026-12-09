// The frame hook of an instrument that reads one display pixel at each image (#1598): the TAA pixel and
// the bounce pixel read the same images, and say the same of the images they do not read.
import type * as Slot from '../../../packages/sdk-browser/src/frame/loop/slot.ts'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import { instrumentImages, seenRuntime } from './instrumentSegments.ts'
import type { InstrumentRig } from './vanLock.ts'
import { watched } from './vanPose.ts'
import { engineModule } from './vanPoseProbe.ts'

/** `instrumentImages` for an instrument reading a display pixel over the engine's runtime the page opened (`watched`), its slot
 *  loaded from the engine's own tree at `root`: `before` is told at every image (what is made off the frame); in a segment, a held
 *  image and an image not drawn yet are said and not read; else the held image is released (`releaseHeld`) and `read` is told the
 *  runtime, the head line and the canvas's size: it gives the promise of the text to say, or the words that refuse the read, said
 *  at once. A read that fails is said; the handle waits for the reads still landing. */
export async function pixelImages(
  rig: Pick<InstrumentRig, 'world' | 'canvas'>,
  name: string,
  at: readonly string[],
  root: string,
  read: (
    rt: WebgpuPagesRuntime,
    head: string,
    canvas: [number, number],
  ) => Promise<string> | string,
  before?: () => void,
) {
  const rt = seenRuntime(watched.runtime)
  const slot = await engineModule<typeof Slot>(root, 'packages/sdk-browser/src/frame/loop/slot.ts')
  const pending: Promise<void>[] = []
  return instrumentImages(rig, name, at, pending, (head, frame, playing) => {
    before?.()
    if (playing.label === null) return
    if (frame === null) return void console.error(`${head}: held, nothing read`)
    const canvas = rig.canvas()
    if (!canvas) return void console.error(`${head}: no image drawn yet`)
    slot.releaseHeld(rt)
    const text = read(rt, head, [canvas.width, canvas.height])
    if (typeof text === 'string') return void console.error(`${head}: ${text}`)
    pending.push(
      text.then(
        (said) => console.error(said),
        (error) => console.error(`${head}: the read failed: ${error}`),
      ),
    )
  })
}
