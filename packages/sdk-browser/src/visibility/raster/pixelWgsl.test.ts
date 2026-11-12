// The software raster's pixel stage on a device without the 64-bit word (`rasterPixelWgsl`), run as
// shipped: which fragments read the pixel before they write, and what each phase leaves in the two
// planes. Defect this test catches: an opaque row's depth phase reading the pixel before its atomic
// maximum — a round trip the write waits on, for a test the maximum makes by itself —, a phase that
// skips its test where the test is the write's condition, or the identifier phase reading the plane
// of keys by an atomic load where the image's final depth (the pyramid's level 0) is a cached read.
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

/** A depth key's float, as level 0 holds it. */
const floatOf = (key: number) => new Float32Array(new Uint32Array([key]).buffer)[0]!

/** One fragment at depth 0.5 over pixel (1, 1) of a row of flags `flags`, in phase `mode`, over the
 *  words `work`, the image's final depth there the key `final` (level 0: the plane's key where no
 *  hardware surface is nearer): the atomic reads of the pixel it took, the reads of level 0 and the
 *  masks it read; `work` holds what it wrote. */
function fragment(flags: number, mode: number, work: number[], final = work[AT]!) {
  const counted = { reads: 0, finals: 0, masks: 0 }
  const run = shaderRun<{ writePixel: (...args: unknown[]) => void }>(
    rasterPixelWgsl(NO_MASKS),
    ['writePixel'],
    {
      work,
      finalDepth: {
        load: () => {
          counted.finals++
          return [floatOf(final), 0, 0, 0]
        },
      },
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
    const read = fragment(0, MODE_DEPTH, work)
    assert.deepEqual(read, { reads: 0, finals: 0, masks: 0 }, `held ${held}`)
    assert.equal(work[AT], Math.max(held, KEY), 'the maximum keeps the nearer key')
  }
  // A cutout row behind a nearer key leaves before its mask; one in front reads it, then writes.
  const behind = frame(NEARER)
  assert.deepEqual(fragment(FLAG_MASK, MODE_DEPTH, behind), { reads: 1, finals: 0, masks: 0 })
  assert.equal(behind[AT], NEARER)
  const front = frame()
  assert.deepEqual(fragment(FLAG_MASK, MODE_DEPTH, front), { reads: 1, finals: 0, masks: 1 })
  assert.equal(front[AT], KEY)
})

test('the identifier phase reads the final depth in level 0, no atomic, and names the pixel by its key alone', () => {
  for (const flags of [0, FLAG_MASK]) {
    const masks = flags ? 1 : 0
    const final = frame(KEY)
    assert.deepEqual(fragment(flags, MODE_ID, final), { reads: 0, finals: 1, masks })
    assert.equal(final[ID_AT], ID, `flags ${flags}: the final key's fragment names the pixel`)
    const hidden = frame(NEARER)
    assert.deepEqual(fragment(flags, MODE_ID, hidden), { reads: 0, finals: 1, masks: 0 })
    assert.equal(hidden[ID_AT], 0, `flags ${flags}: a fragment behind the final key names nothing`)
    // The software key is the plane's, a hardware surface nearer: level 0 holds the hardware depth,
    // the fragment leaves before its mask, its identifier one the export would drop.
    const covered = frame(KEY)
    assert.deepEqual(fragment(flags, MODE_ID, covered, NEARER), { reads: 0, finals: 1, masks: 0 })
    assert.equal(covered[ID_AT], 0, `flags ${flags}: a fragment behind the hardware names nothing`)
  }
})
