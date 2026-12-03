// A streamer of its own on the kit's device over one baked 256² colour texture — four level-0 tiles
// and one level-1 tile to stream —, its copies timed on the test's own clock, and the image feedback
// that names every streamed tile: what the tile passes' proofs drive (`streamerBudget.test.ts`, the
// virtual textures module's seat proof).
import assert from 'node:assert/strict'
import { MAX_ANISOTROPY } from '../../texture/maxAnisotropy.ts'
import { previewLevelSize } from '../../../../../sdk-core/src/texture/previewLevels.ts'
import { createWebgpuTileStreamer } from './streamer.ts'
import { createFrameBudget } from '../../../geometry/integration/frameBudget.ts'
import { poolEncoding } from '../../texture/blockFormats.ts'
import { tileLayout } from '../../texture/tiles.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { plant } from '../../../../../../tests/kit/fakeDevice/fakeBuffers.ts'
import { createPageCache } from '../../../geometry/streaming/pageCache.ts'
import { tileLevelBytes, type TextureLevelRequest } from '../../texture/levelReader.ts'
import { tileRecord } from '../../texture/tileRecords.ts'

/** The filtering the streamer is opened with: one object, as the session's getter keeps it. */
const FILTERING = { ceiling: MAX_ANISOTROPY, taps: true }

/** Milliseconds each fake copy costs on the test's own clock — the budget is read on it — and
 *  what the follow of the landed colour tiles costs after the last copy. */
export const COPY_MS = 2,
  FOLLOW_MS = 1

/** The device of the pass: each tile written costs `COPY_MS` on the test's clock — the writes
 *  before `start`, the fills' and the tails', count nothing —, and each colour signal `FOLLOW_MS`
 *  after it; a readback buffer gives back what the test wrote in it. */
function tileDevice() {
  const { device, buffers, textureWrites } = fakeDevice()
  let follows = 0,
    before = 0
  const copies = () => textureWrites.length - before
  return {
    device,
    staging: buffers,
    copies,
    start: () => void (before = textureWrites.length),
    now: () => copies() * COPY_MS + follows * FOLLOW_MS,
    follow: () => void follows++,
  }
}

/** The texture's level reader: each tile's bytes, as a cook writes them. */
const levelReader = () =>
  Object.assign(
    async ({ level, tx, ty }: TextureLevelRequest) => {
      const [width, height] = previewLevelSize(256, 256, level)
      return new Uint8Array(
        tileLevelBytes(tileRecord(width, height, tx, ty).bytes, { format: 'bc7', rgba: true }),
      )
    },
    { store: createPageCache(), key: 'k' },
  )

/** One baked 256² colour texture: four level-0 tiles and one level-1 tile to stream, under a pass
 *  budget of `budgetMs` and its world's word on its streaming (`streams`, absent: it streams). */
export function streamer(budgetMs: number, streams?: () => boolean) {
  const { device, staging, copies, start, now, follow } = tileDevice()
  const layout = tileLayout(256, 256)
  const tail: Uint8Array<ArrayBuffer>[] = []
  for (let level = layout.tail; level <= layout.last; level++) {
    const [w, h] = previewLevelSize(256, 256, level)
    tail.push(new Uint8Array(w * h * 4))
  }
  const blocks = { bc7: [], astc: [], etc2: [] }
  const layouts = { bc7: 'rgba', astc: 'lossless', etc2: 'lossless' } as const
  const fill = {
    layout: tileLayout(1, 1),
    lane: 'lossless' as const,
    tap: 0,
    source: { kind: 'bytes' as const, tail: { levels: [new Uint8Array(4)], blocks } },
  }
  const sha256 = 'a'.repeat(64)
  const read = levelReader()
  const lossless = { lossless: 1, rgba: 0, 'two-channel': 0, hdr: 0 }
  const textures = createWebgpuTileStreamer({
    onPictureSize: () => {},
    device,
    color: [
      fill,
      {
        layout,
        lane: 'lossless',
        tap: 0,
        source: {
          kind: 'baked',
          sha256,
          atlas: 0,
          tail: { levels: tail, blocks, layouts, atlas: 0 },
          read,
        },
      },
    ],
    data: [fill],
    layers: { color: lossless, data: lossless },
    encoding: poolEncoding(undefined),
    budgetBytes: Number.MAX_SAFE_INTEGER,
    budgetMs,
    clock: createFrameBudget(Infinity, { now }),
    onFailure: (phase, error) => assert.fail(`${phase}: ${String(error)}`),
    filtering: () => FILTERING,
    onColorChanged: follow,
    streams,
  })
  textures.prepare()
  start()
  /** Image feedback that names every streamed tile, heaviest first: the next pass takes it once
   *  its copy came back, awaited unless `landed` is false (a copy still on its way). */
  const feed = async (landed = true) => {
    textures.feedback.encode(device.createCommandEncoder())
    const readback = staging.filter((b) =>
      b.label?.startsWith('Trillion3D texture feedback readback'),
    )
    for (const buffer of readback)
      plant(buffer, 0, Uint32Array.from([5, 4, 3, 2, 1].slice(0, layout.entries)))
    textures.feedback.submitted()
    if (landed) await textures.settled()
  }
  return { textures, feed, copies }
}
