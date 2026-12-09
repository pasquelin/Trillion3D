// A runtime of `count` placements of `pages` pages each, whose buffer of words (`rootWords.ts`) is
// written into a fake device and replayed onto the GPU's own copy of each buffer made: what the
// tests of what the host sends read.
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { replayWrites, type FakeWrite } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { createShadowMobility, type ShadowMobility } from './mobility.ts'
import { uploadRootWords } from './rootWords.ts'
import { ROOT_SECTION } from './rowBuffers.ts'

/** The room a buffer of words holds for placements: each section's length, its stride, past which
 *  lies their count. */
const roomOf = (buffer: GPUBuffer) => (buffer.size / 4 - 1) / Object.keys(ROOT_SECTION).length

export function rootWordsTwin(count: number, pages = 1) {
  const roots: Array<{
    world: { elements: Float64Array }
    pages: { material: { displacement?: object; displacementMap?: object } }[]
    deformReach?: number
  }> = Array.from({ length: count }, () => ({
    world: { elements: new Float64Array(16) },
    pages: new Array(pages).fill({ material: {} }),
  }))
  const { device, writes } = fakeDevice()
  const rt = {
    layout: { selectionRoots: roots, placement: { packedCount: count * pages } },
    lights: { mobility: createShadowMobility() },
    vis: { rootOffsets: { rowOf: () => undefined } },
    context: {},
    gpu: { device },
  } as unknown as WebgpuPagesRuntime
  /** The GPU's copy of each buffer made, zero when made. */
  const copies = new Map<GPUBuffer, ArrayBuffer>()
  /** Whether a write is of the words' section, the first (the others go after it). */
  const inWords = ({ buffer, offset }: FakeWrite) =>
    (offset ?? 0) < ROOT_SECTION.state * roomOf(buffer) * 4
  /** The words written since the last call (a write's `size` counts words), held on the GPU's copy. */
  const sent = () => {
    const words = writes.filter(inWords).reduce((sum, { size }) => sum + size!, 0)
    for (const write of writes.splice(0)) {
      if (!copies.has(write.buffer)) copies.set(write.buffer, new ArrayBuffer(write.buffer.size))
      replayWrites(copies.get(write.buffer)!, [write])
    }
    return words
  }
  /** The GPU's copy of the buffer the runtime holds now, as words. */
  const words = () => {
    sent()
    const buffer = rt.lights.rootWords!
    return new Uint32Array(copies.get(buffer) ?? new ArrayBuffer(buffer.size))
  }
  const held = () => [...words()].slice(0, rt.layout.selectionRoots.length)
  /** The reach section the GPU holds. */
  const reach = () => {
    const at = ROOT_SECTION.reach * roomOf(rt.lights.rootWords!)
    return [...new Float32Array(words().buffer)].slice(at, at + rt.layout.selectionRoots.length)
  }
  /** The posed boxes the GPU holds (`ROOT_SECTION.posedLoX` on), `lo.xyz, hi.xyz` a placement. */
  const posed = () => {
    const room = roomOf(rt.lights.rootWords!),
      all = new Float32Array(words().buffer)
    return rt.layout.selectionRoots.map((_, rank) =>
      Array.from({ length: 6 }, (_, k) => all[(ROOT_SECTION.posedLoX + k) * room + rank]),
    )
  }
  /** The count the GPU holds after the sections, and the room each holds. */
  const shape = () => [words().at(-1), roomOf(rt.lights.rootWords!)]
  const upload = () => uploadRootWords(rt, device)
  return { rt, roots, held, sent, reach, posed, shape, upload, writes, inWords }
}

/** The runs of roots `mobility` writes (`writeRoots`), each `[first, count]`, gathered into
 *  `pushed` at each `write`, rank `r` casting `castFlags(r)`. */
export function rootRuns(mobility: ShadowMobility, castFlags: (rank: number) => number) {
  const pushed: number[][] = []
  const write = () =>
    mobility.writeRoots((first, count) => void pushed.push([first, count]), { castFlags })
  return { pushed, write }
}
