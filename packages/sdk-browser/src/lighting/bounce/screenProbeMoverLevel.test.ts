// The mover's level a probe measures (#1598, `moverLevelWgsl.ts`, `moverCoverWgsl.ts`): what the movers' boxes cover of each direction
// texel is a closed form of the box and the texel's fixed sub-directions — no ray drawn —, the mover's light is what its face shows every
// probe that met it, the background is the still track the history kept of that direction; a still surface before the box hides it. Every
// direction of a probe that measures writes its still track into the probes' radiance history: following its fresh light where no box comes
// near, kept as it was where one does — never the mover's light.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { PROBE_LEVEL_WORDS } from './screen/moverLevelWgsl.ts'
import { MOVER_FACE_WORDS, MOVER_LIGHT_WORDS } from './screen/moversWgsl.ts'
import { probeFilterShader } from './screen/probeFilterWgsl.ts'
import { SCREEN_PROBE_FLAGS as F } from './screen/screenProbeLayout.ts'
import { historyReads } from './probeHistory.fixture.ts'
import { clusters, COLUMN, moverBits } from './moverBoxes.fixture.ts'

const filter = probeFilterShader(8, [4, 2])
const FRAME = 40
const STAMP = (FRAME + 2) * 2
/** A probe on the back wall, half a metre behind the column's low z face, facing it. */
const WALL = { P: [0, 0.75, -2.25], depth: 4, N: [0, 0, 1], speed: 0, foliage: false, hair: false }
/** The background of a direction no history knows: none, at the greatest distance. */
const DARK = [0, 0, 0, 255]
/** The fresh light of every texel this image: a ray of it met a still surface, its code 100. */
const FRESH = [0.375, 0.375, 0.375, 100]
/** The word a track of `images` images of the code `code` is kept by in the history (`spMovingWord`). */
const wordOf = (code: number, images: number) => code * 8 + images

/** The movers' light of cluster 0, each face of `faces` its light, met by rays of a weight of one. */
function lightOf(faces: Record<number, number[]>) {
  const words = new Array<number>(MOVER_LIGHT_WORDS).fill(0)
  for (const [face, light] of Object.entries(faces)) {
    const at = +face * MOVER_FACE_WORDS
    light.forEach((x, k) => (words[at + 2 * k] = Math.round(x * 2 ** 20)))
    words[at + 6] = 2 ** 20
  }
  return words
}

/** What probe 3 (`WALL`) measures over its 64 texels, the still track `behind` (light and code, seven images) in every direction, cluster 0's
 *  faces showing `faces`, every texel's fresh light `FRESH`: its level, in the units of the pixels' light, its record, the history's texels
 *  written (by the texel of the probe) and the texels a box comes near, whose track is kept as it was. */
function measured(behind: number[], faces: Record<number, number[]>, stamp = STAMP) {
  const probeLevels = new Array<number>(16 * PROBE_LEVEL_WORDS).fill(0)
  probeLevels[3 * PROBE_LEVEL_WORDS] = stamp
  const historyOut = {}
  const written = new Map<string, number[]>()
  const run = shaderRun<{ levelTexel: (id: number[]) => void }>(filter, ['levelTexel'], {
    sp: {
      size: [64, 64, 16, FRAME],
      grid: [4, 4, 4, 0],
      counts: [10, 16, 0, 0],
      mode: [0, 0, F.moverLevel, 0],
      ...moverBits,
    },
    view: { display: [0, 0, 0, 0] },
    moverList: clusters([COLUMN]),
    moverLightIn: lightOf(faces),
    probeLevels,
    probePixels: new Array<number>(16).fill(0),
    spMaxRay: () => 1,
    spProbeOrDead: () => WALL,
    spLevelTrack: () => ({ light: behind.slice(0, 3), code: behind[3], images: 7 }),
    composite: {},
    textureLoad: () => FRESH,
    historyOut,
    textureStore: (texture: object, at: number[], value: number[]) => {
      assert.equal(texture, historyOut, 'the probes’ radiance history alone')
      written.set(`${at[0]! - 24},${at[1]}`, value)
    },
  })
  // Probe 3 is the atlas's (3, 0): its texels are the threads (24 + x, y).
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) run.levelTexel([24 + x, y, 0])
  const record = probeLevels.slice(3 * PROBE_LEVEL_WORDS, 4 * PROBE_LEVEL_WORDS)
  const level = [0, 1, 2].map((k) => ((record[8 + k]! - record[11 + k]!) * 4 * Math.PI) / 2 ** 24)
  const near = [...written.values()].filter((value) => value[3] === wordOf(behind[3]!, 7))
  return { level, record, written, near }
}

/** The form factor of a rectangle `a` by `b` (in units of its distance) parallel to a point's plane, the point facing one of its corners. */
const corner = (a: number, b: number) =>
  ((a / Math.hypot(1, a)) * Math.atan(b / Math.hypot(1, a)) +
    (b / Math.hypot(1, b)) * Math.atan(a / Math.hypot(1, b))) /
  (2 * Math.PI)
/** The column's low z face from the wall: 0.75 by 1.5 m at half a metre, the probe facing its middle — four corners of 0.75 by 1.5. */
const FACE = Math.PI * 4 * corner(0.75, 1.5)

test('what a box covers of a probe’s directions is its closed form: the wall half a metre behind the column receives its face’s light times π times its form factor', () => {
  const { level, written, near } = measured(DARK, { 4: [0.5, 0.25, 0.125] })
  // Sixteen fixed sub-directions a texel: 2.7 % under the exact share here, the same image after image.
  ;[0.5, 0.25, 0.125].forEach((R, k) =>
    assert.ok(Math.abs(level[k]! / (R * FACE) - 1) < 0.04, `${k}: ${level[k]} for ${R * FACE}`),
  )
  // Every texel writes its still track: kept as it was where the column comes near, else following its fresh light by a seventh.
  assert.equal(written.size, 64)
  assert.ok(near.length > 0 && near.length < 64, `${near.length} texels near the column`)
  for (const value of written.values())
    assert.deepEqual(
      value,
      value[3] === wordOf(255, 7)
        ? [0, 0, 0, wordOf(255, 7)]
        : [0.375 * (1 / 7), 0.375 * (1 / 7), 0.375 * (1 / 7), wordOf(100, 7)],
    )
})

test('a box adds its face’s light less the background it hides, by channel; a still surface before it hides it', () => {
  const { level } = measured([0.25, 0.25, 0.25, 255], { 4: [0.5, 0.25, 0.125] })
  assert.ok(Math.abs(level[0]! / (0.25 * FACE) - 1) < 0.04, `gained ${level[0]}`)
  assert.equal(level[1], 0, 'the green it gives is the green it hides')
  assert.ok(Math.abs(level[2]! / (-0.125 * FACE) - 1) < 0.04, `lost ${level[2]}`)
  // The background's hit a quarter of a metre off, before the column's face: the box shows in no direction.
  const { spHitCode } = shaderRun<{ spHitCode: (d: number) => number }>(filter, ['spHitCode'], {
    spFlag: () => false,
  })
  const before = measured([0.25, 0.25, 0.25, spHitCode(0.25)], { 4: [0.5, 0.25, 0.125] })
  assert.deepEqual(before.level, [0, 0, 0])
  assert.ok(before.near.length > 0, 'its track kept where the column comes near, hidden or not')
})

test('the mover’s light is its face’s, else its cluster’s over every face; a cluster no ray met shows nothing', () => {
  const { level } = measured(DARK, { 0: [0.5, 0.5, 0.5] })
  assert.ok(Math.abs(level[0]! / (0.5 * FACE) - 1) < 0.04, `the cluster's, ${level[0]}`)
  const none = measured(DARK, {})
  assert.deepEqual(none.level, [0, 0, 0])
})

test('a probe whose record is not this image’s measures nothing: its record is left as it was', () => {
  const { record } = measured(DARK, { 4: [0.5, 0.25, 0.125] }, STAMP - 2)
  assert.deepEqual(record, [STAMP - 2, ...new Array<number>(PROBE_LEVEL_WORDS - 1).fill(0)])
})

test('the still track of a direction is what the last image’s probes on its plane kept there — but where the boxes’ span is known, a probe that saw the mover itself —, else the probe’s still light, held as no track', () => {
  const { spHitCode } = shaderRun<{ spHitCode: (d: number) => number }>(filter, ['spHitCode'], {
    spFlag: () => false,
  })
  // The probes (1, 1) to (2, 2) round the point: (2, 2) off its plane. The boxes cover the span 1 to 2 m along this texel.
  const codes: Record<string, number> = {}
  const wordAt = (probe: number[]) => codes[String(probe)]! * 8 + 3
  const probeLevels = new Array<number>(16 * PROBE_LEVEL_WORDS).fill(0)
  ;[0.1, 0.2, 0.3].forEach(
    (x, k) =>
      (probeLevels[5 * PROBE_LEVEL_WORDS + 5 + k] = new Uint32Array(
        new Float32Array([x]).buffer,
      )[0]!),
  )
  type Track = { light: number[]; code: number; images: number }
  const run = shaderRun<{
    spLevelTrack: (p: object, px: number[], t: number[], i: number, span: number[]) => Track
  }>(filter, ['spLevelTrack'], { ...historyReads(wordAt), probeLevels, spFlag: () => false })
  const probe = { P: [0, 0, 0.5], depth: 1, N: [0, 0, 1] }
  const track = (span = [1, 2]) => {
    const { light, code, images } = run.spLevelTrack(probe, [0, 0], [0, 0], 5, span)
    return [...light.map((x) => +x.toFixed(6)), code, images]
  }
  // (1, 1) saw past the mover, (2, 1) and (1, 2) the mover itself (a step of the code inside the span): the first's light, code and images.
  Object.assign(codes, {
    '1,1': spHitCode(6),
    '2,1': spHitCode(1.5),
    '1,2': spHitCode(1.05),
    '2,2': 200,
  })
  assert.deepEqual(track(), [1, 1, 0, spHitCode(6), 3])
  // No span known (no box covers the texel): every probe on the plane is the track, the farthest code.
  assert.deepEqual(track([1, 0]), [1.333333, 1.333333, 0, spHitCode(6), 3])
  // A still surface before the mover is a track too: what stands there.
  codes['2,1'] = spHitCode(0.5)
  assert.deepEqual(track(), [1.5, 1, 0, spHitCode(6), 3])
  // Every probe round it saw the mover itself: the probe's still light, the greatest code, no image — no later image reads it as a track.
  Object.assign(codes, { '1,1': spHitCode(1.25), '2,1': spHitCode(1.9) })
  assert.deepEqual(track(), [0.1, 0.2, 0.3, 255, 0])
})
