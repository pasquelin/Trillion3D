// The glass proof's pane rays replayed on the CPU by the shipped walk, over what the device held (`glass.gpu.ts` run with
// `TRILLION3D_DUMP=<prefix>`, `glassDump.ts`). The input is the Hi-Z level 0 and the packed pyramid as read back, the view-projection
// the trace marched in, and each pane pixel's stored ray. Each ray goes through the reflections' own program, interpreted
// (`reflectionRunner`): its span, the screen march and the hit's answer. The test prints, for A's pixels that see B (the whole
// scene) and B's that see the floor (B alone):
//  - whether the walk agrees with what the device answered;
//  - for the rays the walk loses, which rule gave them up: the step budget, the ray's end, behind a surface by more than its
//    thickness (and where along the ray), or a hit the answer refused (the vignette, the test against the kept depth);
//  - each of these split into dark pixels and lit ones.
//
//   TRILLION3D_GLASS_DUMP=<that prefix> node --experimental-strip-types --test tests/gpu/reflections/glassReplay.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fromHalf } from '../../../packages/math/src/float/half.ts'
import { invertMatrix4 } from '../../../packages/math/src/matrix/matrix4Inverse.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'
import { depthField } from '../../../packages/sdk-browser/src/lighting/reflections/depthField.fixture.ts'
import { reflectionRunner } from '../../../packages/sdk-browser/src/lighting/reflections/scene.fixture.ts'
import { viewOf } from '../../../packages/sdk-browser/src/lighting/reflections/sceneView.fixture.ts'
import { REFLECTION_CONSTANTS } from '../../../packages/sdk-browser/src/lighting/reflections/constants.ts'
import { defaultReflections } from '../../../packages/sdk-core/src/contracts/reflectionOptions.ts'
import type { Vec3 } from '../../../packages/math/src/vector/vectorTuple.ts'
import { EYE } from './glassView.ts'
import type { SceneDump } from './glassDump.ts'

/** A pixel left dark by the trace: its traced radiance under a tenth of the floor's light (`glassAlone.ts`'s `DARK`). */
const DARK = 0.02
/** A fresh texel's valid bit (`texelWgsl.ts`, `REFLECTION_FRESH_VALID`), in its high half. */
const FRESH_VALID = 0x8000

/** The words a base64 string holds, and the same bytes as floats. */
function wordsOf(text: string) {
  const bytes = Buffer.from(text, 'base64')
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  return { u32: new Uint32Array(buffer), f32: new Float32Array(buffer) }
}
const floatOf = (word: number) => new Float32Array(new Uint32Array([word]).buffer)[0]

/** A pixel's ray as the ray generation stored it (`grids.ts`): the depth it casts from, the direction, the furthest distance. */
const rayOf = ([depth, xy, zCone, limit]: number[]) => ({
  depth: floatOf(depth),
  R: [fromHalf(xy & 0xffff), fromHalf(xy >>> 16), fromHalf(zCone & 0xffff)],
  limit: Math.abs(floatOf(limit)),
})
/** What the device answered a ray with (`texelWgsl.ts`'s fresh texel): whether it met a surface, at what distance. */
function deviceOf([, high]: number[]) {
  const half = high >>> 16
  const distance = fromHalf(half & 0x7fff)
  return {
    met:
      (half & FRESH_VALID) !== 0 && distance < 0.9 * REFLECTION_CONSTANTS.REFLECTION_DISTANCE_MAX,
    distance,
  }
}

/** The runner over a scene's dump: the pyramid's words as the device held them, its level 0 and view; how many of the coarse cells
 *  the walk read differ from the oracle's own build of the same level 0 (`depthField`). */
function runnerOf(scene: Exclude<SceneDump, { missing: unknown }>) {
  const [width, height] = scene.size
  // The view's rows of each layer, which the texture may hold wider (`level0.width`).
  const [opaque, front] = scene.level0.layers.map((layer) => {
    const f32 = wordsOf(layer).f32
    return Float32Array.from({ length: width * height }, (_, i) => {
      return f32[Math.floor(i / width) * scene.level0.width + (i % width)]
    })
  })
  const built = depthField(width, height, opaque, front, false)
  const slices = scene.pyramid.slices.map((slice) => wordsOf(slice).u32)
  const read = new Set<string>()
  const word = (p: number[], slice: number) => {
    read.add(`${p},${slice}`)
    return slices[slice][p[1] * scene.pyramid.width + p[0]]
  }
  const differ = () =>
    [...read].filter((key) => {
      const [x, y, slice] = key.split(',').map(Number)
      return built.word([x, y], slice) !== word([x, y], slice)
    }).length
  const m = scene.viewProj
  const inverse = invertMatrix4(new Float64Array(16), m)
  const run = reflectionRunner({ ...built, word }, viewOf(m, inverse, [...EYE, 1], [width, height]))
  return { run, inverse, pyramid: () => ({ cellsRead: read.size, differ: differ() }) }
}

/** The world point of the pixel `(x, y)`'s centre at the device depth `z`: its device coordinates by the shipped `pixelToNdc`,
 *  through `inverse` (column-major). */
function worldAt(r: ReturnType<typeof runnerOf>, size: number[], x: number, y: number, z: number) {
  const { pixelToNdc } = r.run as unknown as { pixelToNdc(p: number[], size: number[]): number[] }
  const ndc = [...pixelToNdc([x + 0.5, y + 0.5], size).slice(0, 2), z, 1]
  const out = [0, 1, 2, 3].map((i) => ndc.reduce((sum, v, j) => sum + r.inverse[j * 4 + i] * v, 0))
  return [out[0] / out[3], out[1] / out[3], out[2] / out[3]]
}

/** A pane pixel of a scene's dump (`sceneDump`). */
type PixelDump = Exclude<SceneDump, { missing: unknown }>['pixels'][number]
/** What a replay found of a ray (`replay`): the rule that ended it, the pixel, the iterations, how far along its span it was proved
 *  clear (`along`, a miss's), the hit's distance (a hit's). */
type Replayed = {
  fate: string
  x: number
  y: number
  steps?: number
  along?: number
  distance?: number
}
/** The shipped functions the replay calls beyond the runner's typed ones. */
type More = {
  reflectionFar(): number
  reflectionSeenAnswer(...args: unknown[]): { hit: boolean; distance: number }
}

/** One pixel's ray replayed: its span, the march, the answer; the rule that ended it (`fate`) and where along the ray. */
function replay(r: ReturnType<typeof runnerOf>, size: number[], pixel: PixelDump): Replayed {
  const { run } = r
  const more = run as unknown as More
  const [x, y] = [pixel.p % size[0], Math.floor(pixel.p / size[0])]
  const ray = rayOf(pixel.ray)
  if (!(ray.depth > 0)) return { fate: 'no ray', x, y }
  const P = worldAt(r, size, x, y, ray.depth) as Vec3
  const N = pixel.normal.slice(0, 3).map(floatOf) as Vec3
  const length = Math.hypot(...ray.R)
  const lobe = run.reflectionLobeOf(ray.R.map((v) => v / length) as Vec3, 0)
  const far = ray.limit > 0 ? Math.min(ray.limit, more.reflectionFar()) : more.reflectionFar()
  const span = run.reflectionRaySpan(P, N, lobe, run.reflectionRayBias(P, N), 0, far)
  const cap = defaultReflections().screenSteps
  // The screen stage's own call (`reflectionSeenMarch`, seen.ts): the thickness in pixels, then the share of the depth.
  const thickness = [run.reflectionThickness(), run.relativeThickness] as const
  const march = run.screenMarch(span.o, span.d, span.end, ...thickness, run.slab, cap, true)
  const along = span.end > 0 ? march.above / span.end : 0
  if (march.t < 0) {
    const fate = march.steps >= cap ? 'budget' : along >= 0.999 ? 'end' : 'behind'
    return { fate, x, y, steps: march.steps, along }
  }
  const H = span.o.map((v, k) => v + span.d[k] * march.t)
  const hit = more.reflectionSeenAnswer(
    P,
    H.slice(0, 2),
    H[2],
    march.pixel,
    march.plane,
    [x, y],
    true,
  )
  return { fate: hit.hit ? 'hit' : 'refused', x, y, steps: march.steps, distance: hit.distance }
}

/** The replay of a scene's pixels: agreement with the device, the fates of the dark pixels and the lit ones, where the walk gave
 *  up behind a surface (near the start, midway, near the end of its span), and the disagreeing rays first. */
function replayScene(scene: SceneDump) {
  if ('missing' in scene) return { missing: scene.missing }
  const r = runnerOf(scene)
  const fates: Record<string, Record<string, number>> = { dark: {}, lit: {} }
  const behind = [0, 0, 0]
  const disagree: object[] = []
  for (const pixel of scene.pixels) {
    const cpu = replay(r, scene.size, pixel)
    const device = deviceOf(pixel.fresh)
    const dark = maxOf(pixel.traced) < DARK ? 'dark' : 'lit'
    fates[dark][cpu.fate] = (fates[dark][cpu.fate] ?? 0) + 1
    const along = cpu.along ?? 0
    if (cpu.fate === 'behind') behind[along < 0.05 ? 0 : along < 0.5 ? 1 : 2]++
    if ((cpu.fate === 'hit') !== device.met) disagree.push({ ...cpu, device, dark })
  }
  return {
    ...{ rays: scene.pixels.length, disagreeing: disagree.length, fates, behind },
    ...{ pyramid: r.pyramid(), disagree: disagree.slice(0, 20) },
  }
}

const PREFIX = process.env.TRILLION3D_GLASS_DUMP
for (const kind of ['blend', 'transmission', 'water']) {
  const file = `${PREFIX}-${kind}.json`
  const skip =
    !PREFIX || !existsSync(file)
      ? `no dump at ${file}: run the glass proof with TRILLION3D_DUMP=<prefix>`
      : false
  test(
    `the shipped walk replays the device's ${kind} pane rays, and names the rule that loses them`,
    { skip },
    () => {
      const dump = JSON.parse(readFileSync(file, 'utf8')) as Partial<
        Record<'full' | 'alone', SceneDump>
      >
      const [A, B] = [dump.full, dump.alone].map((scene) => (scene ? replayScene(scene) : null))
      console.log(JSON.stringify({ kind, A, B }))
      for (const [who, read] of [
        ['A', A],
        ['B', B],
      ] as const) {
        assert.ok(
          read && 'rays' in read,
          `${who}: the dump holds its scene (${JSON.stringify(read)})`,
        )
        assert.equal(
          read.disagreeing,
          0,
          `${who}: the walk on the CPU answers every ray as the device did`,
        )
      }
    },
  )
}
