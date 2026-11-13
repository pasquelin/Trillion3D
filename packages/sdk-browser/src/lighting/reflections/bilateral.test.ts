// The reflections' last filter (`bilateralTop`, run in JavaScript by `shaderRun`) on a field of neighbours the test writes: when it
// filters, how a neighbour is weighed by its plane, its normal and its luminance, and the young history's law — its reach, taps, fade
// and heavier tonemap. The texels are told by the functions that read them (`texelRadiance`, …), the surface by the targets' readers.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_BILATERAL_WGSL } from './bilateralWgsl.ts'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'

type Vec3 = [number, number, number]
/** A history texel as the fake readers below tell it: its grey radiance, whether it holds, its luminance's second
 *  moment, its count. */
type Texel = [number, number, number, number]

interface Field {
  /** The pixel's own history, and every neighbour's. */
  own: Texel
  other: Texel
  /** The pixel's roughness, and the normal and the offset along the pixel's normal of every neighbour. */
  rough?: number
  normal?: Vec3
  lift?: number
  /** The images a history holds (`ReflectionView.denoise.x`), the disocclusion frames (`spread.w`, the least a young history
   *  is settled at; zero turns the young filter off). */
  frames?: number
  disocclusion?: number
  /** One tap of the disc for every neighbour, instead of the ring round the pixel, and the texels the neighbours are read at. */
  tap?: number[]
  read?: number[][]
  /** The hit's distance the pixel's resolved texel holds (20 m by default), and the texels the hit is read at. */
  hit?: number
  fresh?: number[][]
}

const COORD = [32, 16]
/** The resolved pixels, the texels a hit's distance is read from. */
const RESOLVED = {}
const filtered = (f: Field) => {
  const run = shaderRun<{
    bilateralTop: (coord: number[], own: object, held: Texel, layer: number) => number[]
  }>(wgslModule(REFLECTION_BILATERAL_WGSL), ['bilateralTop'], {
    reflectionView: {
      denoise: [f.frames ?? 12, 1, 0.03, 10],
      spread: [8, 8, 0, f.disocclusion ?? 2],
      taps: [5, 4, 1024, 0],
      reach: [0, 0, 0, 10000],
      // A perspective whose pixel is a millimetre wide a metre away.
      slab: [0.001, 0, 0, 1],
    },
    reflectionDone: () => true,
    reflectionViewport: () => [64, 32],
    surfaceLinearDepth: () => 10,
    surfacePointAt: () => [0, 0, 10 + (f.lift ?? 0)],
    surfaceNormalAt: () => [...(f.normal ?? [0, 0, 1]), 0],
    bilateralIn: {},
    temporalIn: RESOLVED,
    freshHit: () => f.hit ?? 20,
    textureLoad: (texture: object, at: number[]) =>
      texture === RESOLVED ? (f.fresh?.push(at), [0, 0]) : (f.read?.push(at), f.other),
    texelRadiance: (t: number[]) => [t[0], t[0], t[0]],
    historyValid: (t: number[]) => t[1] > 0,
    historyMoment: (t: number[]) => t[2],
    historyCount: (t: number[]) => t[3],
    reflectionDenoised: (c: number[]) => c,
    reflectionLinear: (c: number[]) => c,
    // Eight taps at 0.9 of the radius, round the pixel.
    reflectionReuseSeed: () => [0, 0],
    reflectionReuseTap: (k: number, taps: number) =>
      f.tap ?? [0.9 * Math.cos((2 * Math.PI * k) / taps), 0.9 * Math.sin((2 * Math.PI * k) / taps)],
  })
  const own = {
    P: [0, 0, 10],
    N: [0, 0, 1],
    V: [0, 0, 1],
    rough: f.rough ?? 0.5,
    top: f.rough ?? 0.5,
  }
  return run.bilateralTop(COORD, own, f.own, 0)[0]
}
const near = (a: number, b: number, what: string, tolerance = 1e-4) =>
  assert.ok(Math.abs(a - b) < tolerance, `${what}: ${a} against ${b}`)

/** A history of radiance `radiance`, its spread `spread`, `count` images held. */
const history = (radiance: number, spread: number, count: number): Texel => [
  radiance,
  1,
  radiance * radiance + spread * spread,
  count,
]

test('a converged, quiet pixel keeps its own history, reading nothing more, and so does a mirror, whatever its spread', () => {
  const read: number[][] = []
  const fresh: number[][] = []
  near(filtered({ own: history(0.5, 0, 12), other: history(2, 0, 12), read, fresh }), 0.5, 'quiet')
  assert.deepEqual([read, fresh], [[], []], 'no neighbour, no hit')
  near(
    filtered({ own: history(0.5, 0.9, 12), other: history(2, 0, 12), rough: 0.01 }),
    0.5,
    'a mirror: the radius is under a pixel',
  )
})

test('a noisy pixel mixes its neighbours by luminance: a neighbour as far as the spread weighs half', () => {
  // A neighbour 1.5 from the pixel's luminance, twice the spread: a quarter.
  const spread = 0.75
  const weight = 2 ** (-(2 - 0.5) / spread)
  near(
    filtered({ own: history(0.5, spread, 12), other: history(2, 0, 12) }),
    (0.5 + 4 * weight * 2) / (1 + 4 * weight),
    'four taps, no disocclusion',
  )
})

test('a new history takes twice the neighbours, whole, in a heavier tonemap that keeps a firefly from lighting them', () => {
  // Disocclusion 1: eight neighbours, the luminance weight gone, each sample L / (1 + L), the mean turned back.
  const tonemapped = (0.5 / 1.5 + (8 * 2) / 3) / 9
  near(
    filtered({ own: history(0.5, 0, 0), other: history(2, 0, 0) }),
    tonemapped / (1 - tonemapped),
    'a quiet pixel with no image yet',
  )
  const firefly = filtered({ own: history(0.5, 0, 0), other: history(1000, 0, 0) })
  // The plain mean of the nine samples would be 889.
  assert.ok(firefly < 20, `a thousandfold neighbour counts as a bright one: ${firefly}`)
})

test('the boost is off where the setting is zero or the history holds a single image', () => {
  near(filtered({ own: history(0.5, 0, 0), other: history(2, 0, 0), disocclusion: 0 }), 0.5, 'zero')
  near(filtered({ own: history(0.5, 0, 0), other: history(2, 0, 0), frames: 1 }), 0.5, 'one image')
})

test('a neighbour off the pixel’s plane weighs nothing: the gaussian of its distance over the depth', () => {
  near(
    filtered({ own: history(0.5, 0, 0), other: history(2, 0, 0), lift: 1000 }),
    0.5,
    'a hundred depths off',
  )
  // A hair off the plane keeps nearly its whole weight: (0.001 / 10)² × 10000 = 10⁻⁴.
  const hair = filtered({ own: history(0.5, 0, 0), other: history(2, 0, 0), lift: 0.001 })
  const flat = filtered({ own: history(0.5, 0, 0), other: history(2, 0, 0) })
  near(hair, flat, 'a hair', 1e-3)
})

test('a neighbour whose normal turns past the lobe’s half angle weighs nothing, a slight one is weighed down', () => {
  // Roughness 0.5: the half angle atan(3 · 0.25) + 0.01 = 0.6535 radian; no disocclusion.
  const field = (tilt: number) =>
    filtered({
      own: history(0.5, 0.9, 12),
      other: history(2, 0, 12),
      normal: [Math.sin(tilt), 0, Math.cos(tilt)],
    })
  const aligned = field(0)
  const slight = field(0.3)
  assert.ok(aligned > slight && slight > 0.5, `weighed down: ${aligned} > ${slight} > 0.5`)
  near(field(0.8), 0.5, 'past the half angle')
})

test('a neighbour is the pixel plus the tap’s offset and a half, cut to a whole number toward zero: an offset of −1.5 reads the pixel 1 to the left', () => {
  const read: number[][] = []
  // Roughness 0.5: the radius is 8; the tap (−0.1875, 0.0625) is the offset (−1.5, 0.5), the pixel (32, 16) the neighbour (31, 17).
  filtered({ own: history(0.5, 0.9, 12), other: history(2, 0, 12), tap: [-0.1875, 0.0625], read })
  assert.ok(read.length > 0)
  assert.deepEqual(
    read.map(([x, y]) => [x, y]),
    read.map(() => [31, 17]),
  )
})

test('the neighbours read are the setting’s, twice as many over the images plus one while young, never fewer: eight at none, six at half an image, four from one on', () => {
  const read = (count: number) => {
    const taps: number[][] = []
    filtered({ own: history(0.5, 0, count), other: history(2, 0, 12), read: taps })
    return taps.length
  }
  assert.deepEqual([read(0), read(0.5), read(1), read(3)], [8, 6, 4, 4])
})

test('a near mirror new to the screen is filtered over the young reach, though its lobe spans under a pixel: a roughness of 0.03, one image held, its hit 20 m on', () => {
  // The material's 0.03 drawn toward a mirror as the rays are, 0.03 · 0.3² · (3 − 0.6): a lobe under an eighth of a pixel. Its law
  // holds 2 + 10 · r / 0.05 images, its share young one less one over them: four neighbours 8 / √2 pixels round it, weighed whole by
  // plane and normal, by the share for luminance and its square for a quiet pixel, in the tonemap c / (1 + share · c), turned back.
  const rough = 0.03 * 0.3 ** 2 * (3 - 2 * 0.3)
  const share = 1 - 1 / (2 + (10 * rough) / 0.05)
  const [w, tonemap] = [share ** 3, (c: number) => c / (1 + share * c)]
  const mean = (tonemap(0.5) + 4 * w * tonemap(2)) / (1 + 4 * w)
  const value = filtered({ own: history(0.5, 0, 1), other: history(2, 0, 1), rough })
  near(value, mean / (1 - share * mean), 'a pixel round it')
})

test('a near mirror’s young history is filtered from its first image until it holds its law’s images, over a reach that narrows as it fills, the setting’s radius over √(images + 1); from them on its own, bit for bit', () => {
  for (const count of [1, 2, 3, 4]) {
    const read: number[][] = []
    const value = filtered({ own: history(0.5, 0, count), other: history(2, 0, 12), rough: 0.02, read })
    assert.ok(value > 0.5, `${count} images: ${value}`)
    // Roughness 0.02, six images its law's; the taps at 0.9 of the radius, cut to whole pixels: 0.9 · 8 / √(count + 1), ±1.5.
    const reach = Math.max(...read.map(([x, y]) => Math.hypot(x! - 32, y! - 16)))
    near(reach, (0.9 * 8) / Math.sqrt(count + 1), `${count} images`, 1.5)
  }
  for (const count of [6, 12]) {
    const read: number[][] = []
    const own = history(0.5, 0, count)
    assert.equal(filtered({ own, other: history(2, 0, 12), rough: 0.02, read }), 0.5, `${count} images`)
    assert.equal(read.length, 0)
  }
})

test('a true mirror, new or settled, and a settled pixel whose lobe spans under a pixel keep their own history bit for bit, reading no neighbour; a lobe narrower than a pixel at a unit depth reads no hit', () => {
  // Roughness, images held, the hit's distance, the hits read: a mirror new and settled; a near mirror settled; a rough lobe settled
  // whose ray met the scene 5 cm on, 0.05 · 0.12 / (0.001 · 10.05) = 0.6 pixel.
  const cases: [number, number, number, number][] = [
    [0, 0, 20, 0],
    [0, 12, 20, 0],
    [0.0065, 12, 20, 0],
    [0.2, 12, 0.05, 1],
  ]
  for (const [rough, count, hit, reads] of cases) {
    const read: number[][] = []
    const fresh: number[][] = []
    const own = history(0.3, 0.9, count)
    const value = filtered({ own, other: history(2, 0, 12), rough, hit, read, fresh })
    assert.equal(value, 0.3, `kept bit for bit: ${rough}, ${count} images`)
    assert.deepEqual([read.length, fresh.length], [0, reads], `${rough}: neighbours and hits read`)
  }
})

/** The pass's blend and shares (`bilateralBlended`, `bilateralShares`), the roughness's share of a ray standing as `1 − α`. */
const blend = (lobes: { on: boolean; coat: number }) =>
  shaderRun<{
    bilateralBlended: (seen: object) => { base: Vec3; coat: Vec3 }
    bilateralShares: (own: object) => number[]
  }>(wgslModule(REFLECTION_BILATERAL_WGSL), ['bilateralBlended', 'bilateralShares'], {
    lobes,
    lobeAlpha: (rough: number) => rough * rough,
    reflectionSmoothed: (rough: number) => rough,
    reflectionTraceShare: (alpha: number) => Math.max(0, 1 - alpha),
  })

test('the ray of a coated pixel answers its coat whole and its base lobe not at all, whatever their roughnesses; a bare lobe answers the share its roughness gives it', () => {
  const own = { rough: 0.5, top: 0.1, flags: 0 }
  const coated = blend({ on: true, coat: 0.5 }).bilateralShares(own)
  assert.deepEqual(coated, [0, 1], 'the coat whole, the base lobe under it the rough light alone')
  // A smooth base lobe under a rough coat, the other way round: still the coat's ray whole and none for the base.
  assert.deepEqual(
    blend({ on: true, coat: 0.5 }).bilateralShares({ rough: 0.01, top: 0.9, flags: 0 }),
    [0, 1],
    'neither roughness changes it',
  )
  const bare = blend({ on: false, coat: 0 }).bilateralShares(own)
  near(bare[0], 1 - 0.25, 'a bare lobe')
  assert.equal(bare[1], 0, 'no coat, no share')
  // The environment through the base lobe is the rough light of both lobes: the coat's rest reads it, not an environment of its own.
  const seen = {
    ray: [1, 1, 1],
    field: [0.5, 0.5, 0.5],
    share: [0.25, 0.5],
  }
  const mixed = blend({ on: true, coat: 0.5 }).bilateralBlended(seen)
  assert.deepEqual(mixed.base, [0.625, 0.625, 0.625], 'a quarter ray, three quarters environment')
  assert.deepEqual(
    mixed.coat,
    [0.75, 0.75, 0.75],
    'a coat the ray answers in half, the environment through the base lobe the rest',
  )
  const whole = blend({ on: true, coat: 0.5 }).bilateralBlended({ ...seen, share: [0, 1] })
  assert.deepEqual(whole.coat, [1, 1, 1], 'a coat the ray answers whole')
  const field = blend({ on: false, coat: 0 }).bilateralBlended({
    ...seen,
    ray: [0, 0, 0],
    share: [0, 0],
  })
  assert.deepEqual(
    [field.base, field.coat],
    [
      [0.5, 0.5, 0.5],
      [0.5, 0.5, 0.5],
    ],
    'no history: the environment alone, for both lobes',
  )
})

test('the opaque pass writes the share of the coat’s lobe the rays leave in layer 1’s alpha only for a pixel that carries a coat, and no environment', () => {
  const text = wgslSource(REFLECTION_BILATERAL_WGSL)
  const writes = [
    ...text.matchAll(
      /if\(hasCoat\(\)\)\{textureStore\(reflectionOut,coord,1,vec4f\(0\.0,0\.0,0\.0,1\.0-seen\.share\.y\)\);\}/g,
    ),
  ].length
  assert.equal(writes, 1, 'only the opaque resolve entry writes it: a clear tile holds no coat')
  assert.equal(
    [...text.matchAll(/textureStore\(reflectionOut,coord,\d,/g)].length,
    4,
    'two layers in the resolve entry, the clear’s two (its layer 1 written, no stale share read), nothing weighed in any',
  )
  assert.match(
    text,
    /textureStore\(reflectionOut,coord,0,vec4f\(0\.0,0\.0,0\.0,REFLECTION_PROBES_LEFT\)\);\s*textureStore\(reflectionOut,coord,1,vec4f\(0\.0,0\.0,0\.0,1\.0\)\);/,
    'a clear opaque tile leaves the coat whole to the rough light',
  )
})
