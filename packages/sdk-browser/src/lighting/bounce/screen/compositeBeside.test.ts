// The composite's marks of a mover's texels and of those beside them (#1598, `spCompositeRay`, `spCompositeTexel`, `spBesideImages`,
// `compositeWgsl.ts`, run in JavaScript by `shaderRun` over a probe's accumulated rays). A texel a mover's ray met keeps its code negative
// and above it, in whole numbers of `SP_CODE_SPAN`, the least images its moving rays allow its light to be kept over (`spHitImages`: those
// over which what they met slides across their direction by half a texel at most, none for a light that changed). A ray lands in one of the
// four texels round its point, so a texel's history holds the light of the directions up to a texel from its centre: each of the eight
// texels round a mover's, across the octahedron's folds, carries above its code, a ray in it or none, the least images its moving
// neighbours allow (six at most) and one; one two texels off, or any texel of a probe no mover's ray met, keeps its code as it was. The
// probes' temporal filter reads them (`screenProbeLeadingStrip.test.ts`, `probeFilter.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { CODE_SPAN, COMPOSITE, GATHER, IMAGES, WORDS } from '../probeFilter.fixture.ts'

/** The words of a texel's accumulator the runs set: the hit's and the moving weight's, and one ray's moving weight (all the rays' share). */
const HIT = 4
const MOVING = 5
const ONE_RAY = Math.floor(4294967295 / (GATHER * GATHER))
/** The distance of every ray's hit, metres. */
const DISTANCE = 2

/** The bits of a float, as the accumulator keeps a hit's distance. */
const bitsOf = (x: number) => new Uint32Array(new Float32Array([x]).buffer)[0]!

type Run = {
  spCompositeTexel: (atlas: number[], texelLane: number, valid: boolean, moved: boolean) => void
  spHitCode: (distance: number) => number
}

/** The codes the composite writes over a probe whose rays fell in the texels `rays` (`'x,y'`), those of `movers` among them a mover's, each
 *  allowing the images it names, the probe's `moved` as the kernel hands it (a ray of the probe met what moves). */
function codes(
  rays: readonly string[],
  movers: Readonly<Record<string, number>>,
  moved = Object.keys(movers).length > 0,
) {
  const accumulated = new Array<number>(GATHER * GATHER * WORDS).fill(0)
  for (let lane = 0; lane < GATHER * GATHER; lane++) {
    accumulated[lane * WORDS + HIT] = bitsOf(655.04)
    accumulated[lane * WORDS + IMAGES] = 7
  }
  for (const key of rays) {
    const [x, y] = key.split(',').map(Number)
    const base = (y! * GATHER + x!) * WORDS
    accumulated[base] = accumulated[base + 1] = accumulated[base + 2] = ONE_RAY
    accumulated[base + 3] = 1
    accumulated[base + HIT] = bitsOf(DISTANCE)
    accumulated[base + MOVING] = key in movers ? ONE_RAY : 0
    accumulated[base + IMAGES] = movers[key] ?? 7
  }
  const written = new Map<string, number>()
  const gatherOut = {}
  const run = shaderRun<Run>(COMPOSITE, ['spCompositeTexel', 'spHitCode'], {
    accumulated,
    gatherOut,
    sp: { mode: [0, 0, 0, 0] },
    spMaxRay: () => 1,
    spTargetDither: () => 0.5,
    textureStore: (texture: object, at: number[], value: number[]) => {
      if (texture === gatherOut) written.set(String(at), value[3]!)
    },
  })
  for (let lane = 0; lane < GATHER * GATHER; lane++) run.spCompositeTexel([0, 0], lane, true, moved)
  return { written, code: run.spHitCode(DISTANCE) }
}

test('a mover’s texel: its code negative, the images it allows above it; the eight texels round it those and one, a ray in them or none; two texels off, none', () => {
  const rays = ['3,2', '4,2', '5,2', '2,3']
  const { written, code } = codes(rays, { '3,2': 4 })
  assert.ok(code > 0 && code < CODE_SPAN, `${code}`)
  assert.equal(written.get('3,2'), -(code + 4 * CODE_SPAN), 'the mover’s own texel')
  assert.equal(written.get('4,2'), code + 5 * CODE_SPAN, 'a ray beside it')
  assert.equal(written.get('2,3'), code + 5 * CODE_SPAN, 'across the corner')
  assert.equal(written.get('2,1'), 5 * CODE_SPAN, 'no ray beside it: its code none')
  assert.equal(written.get('5,2'), code, 'two texels off: as it was')
  assert.equal(written.get('6,6'), 0, 'far: none')
  const marked = [...written].filter(([, w]) => w >= CODE_SPAN).map(([key]) => key)
  assert.equal(marked.length, 8, `${marked}`)
})

test('beside two movers’ texels, the least they allow; past six, six; a mover’s that allows none, none (one above the code)', () => {
  const { written, code } = codes(['3,2', '4,2', '5,2', '6,2'], { '3,2': 2, '5,2': 7 })
  assert.equal(written.get('4,2'), code + 3 * CODE_SPAN, 'two and seven: two')
  assert.equal(written.get('6,2'), code + 7 * CODE_SPAN, 'seven alone: six')
  assert.equal(written.get('5,2'), -(code + 7 * CODE_SPAN), 'the mover’s own texel: seven')
  assert.equal(codes(['3,2', '4,2'], { '3,2': 0 }).written.get('4,2'), code + CODE_SPAN)
})

test('across the octahedron’s fold: (0, 6) stands beside (0, 1), (0, 3) does not', () => {
  assert.equal(codes(['0,6'], { '0,6': 0 }).written.get('0,1'), CODE_SPAN)
  assert.equal(codes(['0,3'], { '0,3': 0 }).written.get('0,1'), 0)
})

test('a probe no mover’s ray met marks no texel, and the kernel says so from the probe’s bytes summed before any texel is written', () => {
  const { written, code } = codes(['3,2', '4,2'], {})
  assert.equal(written.get('4,2'), code)
  assert.ok([...written.values()].every((w) => w >= 0 && w < CODE_SPAN))
  // The gate itself: a probe the kernel calls unmoved reads no neighbour, whatever its accumulators hold.
  assert.equal(codes(['3,2', '4,2'], { '3,2': 3 }, false).written.get('4,2'), code)
  assert.match(
    COMPOSITE,
    /workgroupBarrier\(\);\n let moved=atomicLoad\(&movingBytes\)>0u;\n[^\n]*\n for\(var texelLane=lane;texelLane<SP_TEXELS;texelLane\+=SP_RAYS\)\{spCompositeTexel\(atlas,texelLane,valid,moved\);\}/,
  )
})

test('the rays that land in a texel keep the least images those of them that move allow; a still ray’s mark none', () => {
  /** The images word of texel (2, 5) once rays of the hit words `hits` have landed in it (`spCompositeRay`, each ray's point its centre). */
  const landed = (hits: readonly number[]) => {
    const accumulated = new Array<number>(GATHER * GATHER * WORDS).fill(0)
    accumulated[(5 * GATHER + 2) * WORDS + IMAGES] = 7
    const words = [...hits]
    const hitIn = {}
    const { spCompositeRay } = shaderRun<{
      spCompositeRay: (atlas: number[], index: number, t: number[]) => void
    }>(COMPOSITE, ['spCompositeRay'], {
      accumulated,
      hitIn,
      rayWords: {},
      radianceIn: {},
      sp: { mode: [0, 0, 0, 0] },
      spFlag: () => false,
      spMaxRay: () => 1,
      probePixels: [0],
      spProbeTile: () => [0, 0],
      unpackLight: () => [0.1, 0.1, 0.1],
      blueNoiseVec2: () => [0.5, 0.5],
      spLanding: (_texel: number[], at: number[]) => at,
      textureLoad: (texture: object) => [texture === hitIn ? words.shift()! : 0, 0, 0, 0],
    })
    for (let k = 0; k < hits.length; k++) spCompositeRay([0, 0], 0, [2, 5])
    return accumulated[(5 * GATHER + 2) * WORDS + IMAGES]
  }
  const word = (bits: number) => (bitsOf(DISTANCE) & 0x7ffffff0) | bits
  assert.equal(
    landed([word(1 | (5 << 1)), word(0), word(1 | (3 << 1))]),
    3,
    'five and three: three',
  )
  assert.equal(
    landed([word(0), word(6 << 1)]),
    7,
    'still rays: none taken, whatever their bits above',
  )
  assert.equal(landed([word(1 | (6 << 1)), word(1)]), 0, 'a light that changed: none')
  // The kernel starts every texel's word at the most, so the least of its moving rays is taken.
  assert.match(
    COMPOSITE,
    new RegExp(
      `atomicStore\\(&accumulated\\[texelLane\\*${WORDS}u\\+${IMAGES}u\\],SP_MOST_IMAGES\\);`,
    ),
  )
})
