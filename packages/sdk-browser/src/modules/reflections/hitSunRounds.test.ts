// The answer about the sun a small thing's texel holds, through the rounds of the own rays (`trace/ownRaysWgsl.ts`), which write over its record and
// send no ray to the sun. Mutants, each red: the record written whole; the answer kept only from the round just before; its distance let go.
import test from 'node:test'
import assert from 'node:assert/strict'
import { HIT, stage, type Sun } from './sceneTraceHardware.fixture.ts'

/** A texel whose hit casts its own ray to the sun. */
const CASTS = [4, 4] as const

test('the rounds of the own rays, no pass to the sun after them, keep what the ray of their texel said of it', () => {
  const sun: Sun = { half: 0.01, blocked: true }
  const ray = stage({ trace: HIT, light: null, screen: true, sun })
  /** The share of the sun a hit takes once the grid's ray, then a round's at each of `rounds`, met what `sun` becomes; at the texel or `beside` it. */
  const after = (rounds: Partial<Sun>[], beside: readonly [number, number] = CASTS) => {
    ray(0, 0.05, [0, 1, 0], false, CASTS)
    for (const met of rounds) {
      Object.assign(sun, met)
      ray.run.reflectionSceneHitStore([11, 2, 3], [0, 1, 0], [1, 0, 0], 0, [...CASTS], false)
      Object.assign(sun, { shown: false, far: undefined })
    }
    if (beside !== CASTS)
      ray.run.reflectionSceneHitStore([11, 2, 3], [0, 1, 0], [1, 0, 0], 0, [...beside], false)
    return ray.share(beside)
  }
  assert.equal(after([{}]), 0, 'on the thing again')
  assert.equal(after([{ far: 60 }]), 1, 'on another, far behind')
  // Beside it, on what the screen lights: it takes no sun of its own, and the answer waits for what comes after.
  const ground = { shown: true, far: 60 }
  assert.equal(after([ground]), 0)
  assert.equal(after([ground, ground, {}]), 0, 'the thing again after the ground')
  assert.equal(after([ground], [5, 5]), 0, 'a texel beside')
  assert.equal(after([ground, { far: 60 }]), 1)
})

type Vec3 = [number, number, number]
type Moved = readonly (readonly [Vec3, Vec3])[]
/** A box a metre wide round `at`. */
const boxAt = (at: Vec3): [Vec3, Vec3] => [
  at.map((v) => v - 0.5) as Vec3,
  at.map((v) => v + 0.5) as Vec3,
]

// Mutants, each red: every answer cast again at each image; one never cast again; one kept past an image without a ray; one kept for another object, or for a hit far
// behind; the cells' turns at the beat of the jitter, four images; what moved read now alone, or before alone, or wherever it stands, or under the thing; the sun's turn let go; a move no list holds taken for none.
test('an answer serves the images after it on the same thing, one cell of texels in three casting its rays again at each', () => {
  const sun: Sun = { half: 0.01, blocked: true }
  const thing = { ...HIT }
  const ray = stage({ trace: thing, light: null, screen: true, sun })
  /** Whether the ray to the sun of `texel` is cast at `image`, what hides the sun turned over first: the answer given is then the new one. */
  const casts = (
    image: number,
    texel: readonly [number, number] = CASTS,
    {
      object = 9,
      far,
      moved,
      missed,
    }: { object?: number; far?: number; moved?: Moved; missed?: boolean } = {},
  ) => {
    const before = ray.share(texel)
    Object.assign(sun, { far, blocked: before !== 0 })
    Object.assign(thing, { object })
    ray.atImage(image, moved, missed)
    ray(0, 0.05, [0, 1, 0], false, texel)
    return ray.share(texel) !== before
  }
  casts(99)
  const turns = Array.from({ length: 12 }, (_, k) => casts(100 + k))
  assert.equal(turns.filter(Boolean).length, 4, `one image in three: ${turns}`)
  assert.ok(
    turns.every((cast, k) => cast === turns[k % 3]),
    'at a steady beat',
  )
  assert.equal(
    new Set(turns.flatMap((cast, k) => (cast ? [k % 4] : []))).size,
    4,
    'each place of the jitter in its turn',
  )
  // Three cells side by side: at one image, one of them alone.
  const cells = [0, 4, 8].map((x) => [x, 4] as const)
  for (const cell of cells) for (const image of [200, 201]) casts(image, cell)
  assert.equal(cells.filter((cell) => casts(202, cell)).length, 1)
  // At an image its cell has no turn at, after its turn's.
  const turn = 300 + turns.indexOf(true) + (((100 % 3) - (300 % 3) + 3) % 3)
  // The hit stands at [13.5, 2, 3], the sun straight above it.
  const over = boxAt([13.5, 40, 3]),
    away = boxAt([-30, 40, 3]),
    under = boxAt([13.5, -40, 3])
  for (const [k, why, met] of [
    [0, 'a ray cast at the turn', {}],
    [3, 'the image before had no ray here', {}],
    [6, 'another thing', { object: 7 }],
    [9, 'far behind', { far: 60 }],
    [12, 'something came between it and the sun', { moved: [over, away] }],
    [15, 'something left from there', { moved: [away, over] }],
  ] as const) {
    if (k !== 3) casts(turn + k)
    assert.equal(casts(turn + k + 1, CASTS, met), k > 0, why)
  }
  // At an image without a turn, after the one of its turn.
  casts(turn + 18)
  assert.ok(!casts(turn + 19, CASTS, { moved: [away, under] }), 'something moved elsewhere')
  const { sunLight } = ray
  sunLight.directionCone = [0.001, -1, 0, 0]
  assert.ok(!casts(turn + 20), 'the sun goes with the hours')
  casts(turn + 21)
  assert.ok(casts(turn + 22, CASTS, { missed: true }), 'something moved that no list holds')
  casts(turn + 24)
  sunLight.directionCone = [0.1, -0.99, 0, 0]
  assert.ok(casts(turn + 25), 'the sun turned')
})
