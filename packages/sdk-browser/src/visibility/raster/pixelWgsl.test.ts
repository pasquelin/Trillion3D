// The software raster's pixel stage on a device without the 64-bit word (`rasterPixelWgsl`), run as
// shipped: which fragments read the pixel before they write, and what each phase leaves in the two
// planes. Defect this test catches: an opaque row's depth phase reading the pixel before its atomic
// maximum — a round trip the write waits on, for a test the maximum makes by itself —, a phase that
// skips its test where the test is the write's condition, or the identifier phase reading the plane
// of keys by an atomic load where the image's final depth (the pyramid's level 0) is a cached read.
// Then a pixel's whole way, each stage as shipped — the hardware half, its depth seeded into the
// plane, both software phases, level 0, the export —: two fragments at one depth, software against
// software or hardware against software, in every order and pass, leave the pixel the pair the
// 64-bit word keeps. Defect it catches: a tie the seed, the identifier phase's test or the export
// gives to another fragment than that rule's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { NO_MASKS } from '../../materials/graph/maskProgram.ts'
import { MODE_DEPTH, MODE_ID } from './contract.ts'
import { depthSeedSource } from './depthSeedWgsl.ts'
import { exportSource } from './exportWgsl.ts'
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
  writeCentre(run, 0.5, ID, mode)
  return counted
}
/** `run`'s pixel stage writes pixel (1, 1) of triangle `triangle`, which covers the 4 x 4 frame at
 *  `depth`, in phase `mode`. */
function writeCentre(
  run: { writePixel: (...args: unknown[]) => void },
  depth: number,
  triangle: number,
  mode: number,
) {
  const tri = { maxPixel: [3, 3], e20: [0, 0], e01: [0, 0], depth: [depth, 0, 0], row: 0, triangle }
  run.writePixel(tri, [1, 1], [1, 0, 0], mode)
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

/** A fragment over pixel (1, 1): the hardware raster's or the software one's, in the main pass or
 *  the post one (`post`), its depth key and identifier; a software one's row a cutout's or not, its
 *  mask cutting it there or not (`cut`). */
type Fragment = {
  hardware: boolean
  post: boolean
  key: number
  id: number
  cutout: boolean
  cut: boolean
}
const at = (
  hardware: boolean,
  key: number,
  id: number,
  post: boolean,
  cutout = false,
  cut = false,
): Fragment => ({ hardware, post, key, id, cutout, cut })

/** What the 64-bit word keeps of `fragments`: the greatest pair of a depth key and an identifier
 *  among those drawn — the nearest key, the greatest identifier between two at exactly it. */
function widest(fragments: Fragment[]) {
  let key = 0,
    id = 0
  for (const f of fragments)
    if (!f.cut && (f.key > key || (f.key === key && f.id > id))) [key, id] = [f.key, f.id]
  return { depth: floatOf(key), id }
}

/** Software fragment `f` run as shipped in phase `mode` over `work`, level 0 holding `final`. */
function softwarePixel(f: Fragment, mode: number, work: number[], final: number) {
  const run = shaderRun<{ writePixel: (...args: unknown[]) => void }>(
    rasterPixelWgsl(NO_MASKS),
    ['writePixel'],
    {
      work,
      finalDepth: { load: () => [final, 0, 0, 0] },
      uni: { viewport: [4, 4] },
      pages: [{ flags: f.cutout ? FLAG_MASK : 0, depthBias: 0, packedBase: 0 }],
      maskKeep: () => !f.cut,
      triCutout: () => ({ at: [0, 0, 0], ddx: [0, 0], ddy: [0, 0] }),
    },
  )
  writeCentre(run, floatOf(f.key), f.id, mode)
}

/** The shipped functions a pixel's way runs beside the pixel stage: the seed, the export's. */
type Seed = { seedPixel: (p: number[]) => void }
type Exported = { depthAt: (p: number[]) => number; idAt: (p: number[]) => number }

/** Pixel (1, 1) of a 4 x 4 image without the 64-bit word, `fragments` arriving in their order in
 *  each pass, each stage run as shipped: the hardware raster's main half — its depth test keeping a
 *  fragment nearer or at the depth held —, then, `seeded`, its depth stored into the plane of keys
 *  (`seedPixel`), the main pass's software depth, the post half, the post pass's software depth,
 *  level 0 (`depthAt`), both passes' identifiers against it, the export's identifier (`idAt`). */
function splitPixel(fragments: Fragment[], seeded: boolean) {
  const work = frame(),
    uni = { viewport: [4, 4] },
    hw = { depth: 0, id: 0 }
  const hwDepth = { load: () => hw.depth },
    hwIds = { load: () => [hw.id, 0, 0, 0] }
  const of = (post: boolean, hardware: boolean) =>
    fragments.filter((f) => f.post === post && f.hardware === hardware)
  const draw = (post: boolean) => {
    for (const f of of(post, true))
      if (floatOf(f.key) >= hw.depth) [hw.depth, hw.id] = [floatOf(f.key), f.id]
  }
  const software = (post: boolean, mode: number, final = 0) => {
    for (const f of of(post, false)) softwarePixel(f, mode, work, final)
  }
  const seed = shaderRun<Seed>(depthSeedSource(), ['seedPixel'], { work, uni, hwDepth })
  draw(false)
  if (seeded) seed.seedPixel([1, 1])
  software(false, MODE_DEPTH)
  draw(true)
  software(true, MODE_DEPTH)
  const exported = shaderRun<Exported>(exportSource(false), ['depthAt', 'idAt'], {
    work,
    uni,
    hwDepth,
    hwIds,
  })
  const depth = exported.depthAt([1, 1])
  software(false, MODE_ID, depth)
  software(true, MODE_ID, depth)
  return { depth, id: exported.idAt([1, 1]) }
}

/** Two fragments' identifiers, the lesser first then the greater first. */
const NAMINGS = [
  [7, 9],
  [9, 7],
] as const
/** The four settings of two switches — a fragment in the post pass, a row a cutout's —: neither,
 *  the first's, the second's, both. */
const BOTH = [0, 1, 2, 3].map((k) => [(k & 1) !== 0, (k & 2) !== 0] as const)
/** A software row: opaque, a cutout's its mask keeps, a cutout's its mask cuts. */
const ROWS = [
  [false, false],
  [true, false],
  [true, true],
] as const

/** Two software fragments at the key 0.5, either first and either named the greater, each in
 *  either pass, each row opaque or a cutout's, the second's mask cutting it there or not. */
function softwarePairs() {
  const pairs: Fragment[][] = []
  for (const [first, second] of NAMINGS)
    for (const [post1, post2] of BOTH)
      for (const [cutout1, cutout2] of BOTH)
        for (const cut of cutout2 ? [false, true] : [false])
          pairs.push([
            at(false, KEY, first, post1, cutout1),
            at(false, KEY, second, post2, cutout2, cut),
          ])
  return pairs
}

/** A hardware fragment at the key 0.5 against a software one at it or one unit nearer or farther,
 *  either named the greater, each in either pass — the hardware's main half before the software's
 *  main pass, its post half after it —, the software row any of `ROWS`. */
function mixedPairs() {
  const pairs: Fragment[][] = []
  for (const key of [KEY, KEY + 1, KEY - 1])
    for (const [hardId, softId] of NAMINGS)
      for (const [hardPost, softPost] of BOTH)
        for (const [cutout, cut] of ROWS)
          pairs.push([
            at(true, KEY, hardId, hardPost),
            at(false, key, softId, softPost, cutout, cut),
          ])
  return pairs
}

test('two fragments at one depth leave the pixel the 64-bit word’s pair, whatever their rasters, passes and order, seeded or not', () => {
  const pairs = [...softwarePairs(), ...mixedPairs()]
  // Software pairs: 2 orders × 4 passes × 6 rows (a second cutout cut or not); mixed ones: 3 keys ×
  // 2 namings × 4 passes × 3 rows.
  assert.equal(pairs.length, 2 * 4 * 6 + 3 * 2 * 4 * 3)
  for (const fragments of pairs)
    for (const seeded of [false, true])
      assert.deepEqual(
        splitPixel(fragments, seeded),
        widest(fragments),
        `${JSON.stringify(fragments)}, seeded ${seeded}`,
      )
})
