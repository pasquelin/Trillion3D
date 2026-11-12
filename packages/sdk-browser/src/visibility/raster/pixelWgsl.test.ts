// The software raster's pixel stage on a device without the 64-bit word (`rasterPixelWgsl`), run as
// shipped: which fragments read the pixel before they write, and what each phase leaves in the two
// planes. Defect this test catches: an opaque row's depth phase reading the pixel before its atomic
// maximum — a round trip the write waits on, for a test the maximum makes by itself —, or a phase
// that skips its test where the test is the write's condition.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { NO_MASKS } from '../../materials/graph/maskProgram.ts'
import { MODE_DEPTH, MODE_ID } from './contract.ts'
import { rasterPixelWgsl } from './pixelWgsl.ts'
import { FLAG_MASK } from '../types.ts'

/** The depth keys of the planes 0.5 (the fragment's) and 0.75 (a nearer one), and the fragment's identifier. */
const KEY = 0x3f000000,
  NEARER = 0x3f400000,
  ID = 7
/** Pixel (1, 1) of a 4 x 4 frame, in the depth plane and in the identifier plane after it. */
const AT = 5,
  ID_AT = 16 + AT

/** One fragment at depth 0.5 over pixel (1, 1) of a row of flags `flags`, in phase `mode`, over the
 *  words `work`: the reads of the pixel it took and the masks it read; `work` holds what it wrote. */
function fragment(flags: number, mode: number, work: number[]) {
  const counted = { reads: 0, masks: 0 }
  const run = shaderRun<{ writePixel: (...args: unknown[]) => void }>(
    rasterPixelWgsl(NO_MASKS),
    ['writePixel'],
    {
      work,
      uni: { viewport: [4, 4] },
      pages: [{ flags, depthBias: 0, packedBase: 0 }],
      atomicLoad: (p: { get(): number }) => {
        counted.reads++
        return p.get()
      },
      maskKeep: () => {
        counted.masks++
        return true
      },
      triCutout: () => ({ at: [0, 0, 0], ddx: [0, 0], ddy: [0, 0] }),
    },
  )
  const tri = { maxPixel: [3, 3], depth: [0.5, 0, 0], row: 0, triangle: ID }
  run.writePixel(tri, [1, 1], [1, 0, 0], mode)
  return counted
}
/** The words of a 4 x 4 frame, both planes, pixel (1, 1) holding the key `held`. */
const frame = (held = 0) => Object.assign(new Array<number>(32).fill(0), { [AT]: held })

test('an opaque row’s depth phase writes its key without reading the pixel, a cutout row reads first', () => {
  for (const held of [0, NEARER]) {
    const work = frame(held)
    assert.deepEqual(fragment(0, MODE_DEPTH, work), { reads: 0, masks: 0 }, `held ${held}`)
    assert.equal(work[AT], Math.max(held, KEY), 'the maximum keeps the nearer key')
  }
  // A cutout row behind a nearer key leaves before its mask; one in front reads it, then writes.
  const behind = frame(NEARER)
  assert.deepEqual(fragment(FLAG_MASK, MODE_DEPTH, behind), { reads: 1, masks: 0 })
  assert.equal(behind[AT], NEARER)
  const front = frame()
  assert.deepEqual(fragment(FLAG_MASK, MODE_DEPTH, front), { reads: 1, masks: 1 })
  assert.equal(front[AT], KEY)
})

test('the identifier phase writes the identifier of a fragment whose key is the pixel’s, of no other', () => {
  for (const flags of [0, FLAG_MASK]) {
    const final = frame(KEY)
    fragment(flags, MODE_ID, final)
    assert.equal(final[ID_AT], ID, `flags ${flags}: the final key's fragment names the pixel`)
    const hidden = frame(NEARER)
    assert.equal(fragment(flags, MODE_ID, hidden).masks, 0, `flags ${flags}: no mask read`)
    assert.equal(hidden[ID_AT], 0, `flags ${flags}: a fragment behind the final key names nothing`)
  }
})
