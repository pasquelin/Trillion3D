// The collision with the scene's depth (`collisionWgsl.ts`), run from the shipped step program on
// the processor (`stepRun.fixture.ts`): a floor four metres under a camera looking straight down,
// its depth the image's; a particle falling onto it bounces at its restitution and friction, stops
// or dies, as Unreal's GPU particles; one past the depth bounds, at a silhouette's edge or under the
// sky passes; one crossing it from behind dies.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ParticleEmitter,
  type ParticleEmitterSpec,
} from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import type { ParticleCollision } from '../../../../../sdk-core/src/modules/particles/particleModules.ts'
import { perspectiveProjection } from '../../../../../math/src/projection/camera.ts'
import { composeMatrix4 } from '../../../../../math/src/matrix/matrix4Compose.ts'
import { invertMatrix4 } from '../../../../../math/src/matrix/matrix4Inverse.ts'
import { multiplyMatrix4 } from '../../../../../math/src/matrix/matrix4.ts'
import { stepRun, type RunDepth } from './stepRun.fixture.ts'

/** A camera at (0, 4, 0) looking straight down, its image's up the world's −z (field 60, square). */
const eye = [0, 4, 0]
const world = composeMatrix4(
  new Float64Array(16),
  eye,
  [-Math.SQRT1_2, 0, 0, Math.SQRT1_2],
  [1, 1, 1],
)
const viewProj = multiplyMatrix4(
  new Float64Array(16),
  perspectiveProjection(new Float64Array(16), 60, 1, 0.1, 1),
  invertMatrix4(new Float64Array(16), world),
)
const unproject = invertMatrix4(new Float64Array(16), viewProj)
/** `m` times the point `p`, its four clip coordinates. */
const times = (m: ArrayLike<number>, [x, y, z]: number[]) =>
  [0, 1, 2, 3].map((r) => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r])

/** The image of a floor that camera sees, drawn 64 texels a side at the top left of a depth of
 *  `texture` — a particle under it projects to texel 32 —: the plane y = `slope`·z; from texel
 *  column `edge` on — row with `rows` —, `drop` metres lower, a silhouette's edge, or the `sky`,
 *  nothing; past what is drawn, a larger image's stale floor two metres higher. Each texel's depth
 *  is its centre's ray's. */
function floor({
  slope = 0,
  edge = 64,
  rows = false,
  drop = 0,
  sky = false,
  texture = 64,
} = {}): RunDepth {
  const load = ([x, y]: number[]) => {
    const stale = x >= 64 || y >= 64,
      past = !stale && (rows ? y : x) >= edge
    if (past && sky) return 0
    const ndc = [(x + 0.5) / 32 - 1, 1 - (y + 0.5) / 32]
    const far = times(unproject, [ndc[0], ndc[1], 0.5])
    const ray = [0, 1, 2].map((a) => far[a] / far[3] - eye[a])
    const t = (-(past ? drop : stale ? -2 : 0) - eye[1]) / (ray[1] - slope * ray[2])
    const clip = times(
      viewProj,
      [0, 1, 2].map((a) => eye[a] + t * ray[a]),
    )
    return clip[2] / clip[3]
  }
  return { viewProj, size: [texture, texture], drawn: [64, 64], load }
}

const near = (a: number, b: number, tolerance = 1e-4) => Math.abs(a - b) <= tolerance
const alive = (p: { position: number[]; velocity: number[] }) => p.position[3] < p.velocity[3]

/** A particle born at `from` moving at `velocity`, no gravity, half width 0.1, colliding as
 *  `collision` says with `depth`, the rest of its spec `more`, stepped twice by a fifteenth: born,
 *  then moved; its place in the world (the program holds it from the pool's anchor, `from`). */
function fall(
  from: number[],
  velocity: number[],
  collision: ParticleCollision = {},
  depth = floor(),
  more: Partial<ParticleEmitterSpec> = {},
) {
  const speed = Math.hypot(velocity[0], velocity[1], velocity[2])
  const spec: ParticleEmitterSpec = {
    capacity: 4,
    origin: from as [number, number, number],
    direction: velocity.map((x) => x / speed) as [number, number, number],
    speed,
    acceleration: [0, 0, 0],
    size: 0.1,
    lifetime: 10,
    collision,
    ...more,
  }
  const emitter = new ParticleEmitter(spec),
    run = stepRun(emitter.pool, undefined, depth)
  emitter.burst(1)
  run.step()
  emitter.pool.advance(1 / 15)
  run.step()
  const p = run.particles[0]
  return { ...p, position: [...from.map((x, a) => x + p.position[a]), p.position[3]] }
}

test('a particle falling onto the floor bounces off it at its restitution, a radius above it', () => {
  const p = fall([0, 0.5, 0], [0, -9, 0])
  // 0.6 m of fall, the floor met a radius above it at two thirds of it: half the speed back up for
  // the third left.
  assert.ok(near(p.velocity[1], 4.5), `${p.velocity}`)
  assert.ok(near(p.position[1], 0.1 + 4.5 / 45), `${p.position}`)
  assert.ok(alive(p))
})

test('the depth is read where the image is drawn, at the top left of a larger depth', () => {
  // The render scale below the most: the image drawn in a quarter of the depth's texels.
  const p = fall([0, 0.5, 0], [0, -9, 0], {}, floor({ texture: 128 }))
  assert.ok(near(p.velocity[1], 4.5), `${p.velocity}`)
  // At the drawn image's right edge, its last texel: the stale texels past it make no plane.
  const edge = fall([2.04, 0.5, 0], [0, -9, 0], {}, floor({ texture: 128 }))
  assert.ok(near(edge.position[1], -0.1), `nothing met: ${edge.position}`)
})

test('a vortex’s turn into the floor meets it: the turn is the move the collision reads', () => {
  // A quarter turn in the step about a horizontal axis on the floor, from half a metre above it to
  // half a metre under it.
  const vortex = { axis: [0, 0, 1], center: [0.5, -0.5, 0], speed: (Math.PI / 2) * 15 } as const
  const p = fall([0, 0.5, 0], [0, -1e-6, 0], {}, floor(), { vortex })
  assert.ok(p.position[1] > 0.05, `held above the floor: ${p.position}`)
})

test('a bounce takes its friction along the floor; a stop keeps nothing; a kill ends it', () => {
  const rubbed = fall([0, 0.5, 0], [3, -9, 0], { friction: 0.5, restitution: 0.25 })
  assert.ok(near(rubbed.velocity[0], 1.5) && near(rubbed.velocity[1], 2.25), `${rubbed.velocity}`)
  const stopped = fall([0, 0.5, 0], [3, -9, 0], { response: 'stop' })
  assert.deepEqual(stopped.velocity.slice(0, 3).map(Math.abs), [0, 0, 0])
  assert.ok(near(stopped.position[1], 0.1), `${stopped.position}`)
  assert.ok(alive(stopped))
  const killed = fall([0, 0.5, 0], [0, -9, 0], { response: 'kill' })
  assert.equal(alive(killed), false)
  // Its radius scaled and biased: met at 0.3 above the floor, 0.2 into the step.
  const wide = fall([0, 0.5, 0], [0, -9, 0], { response: 'stop', radiusScale: 2, radiusBias: 0.1 })
  assert.ok(near(wide.position[1], 0.3), `${wide.position}`)
})

test('a local-space pool collides in its own frame: turned a quarter about z, its −x falls', () => {
  const turn = [0, 0, Math.SQRT1_2, Math.SQRT1_2] as const
  const p = fall([0, 0.5, 0], [-9, 0, 0], {}, floor(), { space: 'local', orientation: turn })
  assert.ok(near(p.velocity[0], 4.5) && near(p.velocity[1], 0), `${p.velocity}`)
})

test('a slope reflects about its own plane, read from the depth where the particle heads', () => {
  // y = z: a fall straight down keeps half of its part across the plane, all of its part along it.
  const slope = floor({ slope: 1 })
  const p = fall([0, 1, 0.5], [0, -9, 0], {}, slope)
  const expected = [0, -2.25, -6.75]
  assert.ok(
    p.velocity.slice(0, 3).every((x, a) => near(x, expected[a], 1e-3)),
    `${p.velocity}`,
  )
  // Within a metre along the view: the depth read where it heads, not mirrored across the image.
  const bounded = fall([0, 1, 0.5], [0, -9, 0], { depthBounds: 1 }, slope)
  assert.ok(near(bounded.velocity[1], -2.25, 1e-3), `${bounded.velocity}`)
})

test('a particle about on the floor slides on from where it is, not jumped back to the plane', () => {
  // 0.67 cm across the floor in the step: under a centimetre, its place moves at its new velocity.
  const p = fall([0, 0.105, 0], [3, -0.1, 0])
  assert.ok(near(p.velocity[1], 0.05) && near(p.velocity[0], 3), `${p.velocity}`)
  assert.ok(near(p.position[1], 0.105 + 0.05 / 15), `${p.position}`)
})

test('the depth is compared one radius ahead, within the bounds; one wholly behind it dies', () => {
  // As Unreal's improved depth collision: behind the surface before the move and after, dead; one
  // coming out from behind it lives.
  assert.equal(alive(fall([0, -0.5, 0], [0, 3, 0])), false, 'behind it: dead')
  const out = fall([0, -0.5, 0], [0, 15, 0])
  assert.ok(alive(out) && near(out.position[1], 0.5), `out from behind: ${out.position}`)
  assert.equal(alive(fall([0, -0.5, 0], [3, 0, 0])), false, 'along it, behind: dead')
  const deep = fall([0, -10, 0], [0, 160, 0])
  assert.ok(alive(deep) && near(deep.position[1], -10 + 160 / 15, 1e-3), 'past the depth bounds')
  const fast = fall([0, 3.5, 0], [0, -90, 0])
  assert.ok(near(fast.velocity[1], 45), 'within the bounds: bounces')
  const bounded = fall([0, 3.5, 0], [0, -90, 0], { depthBounds: 1 })
  assert.ok(near(bounded.position[1], -2.5, 1e-3), 'nearer bounds: through')
  // 0.5 m above the floor, its depth read 0.1 m ahead of it: 0.4 m apart, within 0.45.
  const ahead = fall([0, 0.5, 0], [0, -9, 0], { depthBounds: 0.45 })
  assert.ok(near(ahead.velocity[1], 4.5), 'one radius ahead: within')
})

test('one at a silhouette, under the sky or beside it, out of the view or behind the eye passes', () => {
  // 5 cm along the edge's side of its texel: in front of the steep plane the edge would make.
  for (const [at, rows] of [
    [[0.05, 0.5, 0], false],
    [[0, 0.5, 0.05], true],
  ] as const) {
    const edge = fall([...at], [0, -9, 0], {}, floor({ edge: 33, rows, drop: 10 }))
    assert.ok(near(edge.position[1], -0.1), `at a silhouette ${rows ? 'below' : 'right'}: through`)
    const beside = fall([...at], [0, -9, 0], {}, floor({ edge: 33, rows, sky: true }))
    assert.ok(near(beside.position[1], -0.1), `beside the sky ${rows ? 'below' : 'right'}: through`)
  }
  const below = fall([0, 0.5, 0], [0, -9, 0], {}, floor({ edge: 33, drop: 1 }))
  // A step within the bounds is a steep plane: the particle meets it.
  assert.ok(!near(below.velocity[1], -9), 'a step within the bounds: met')
  const sky = fall([0, 0.5, 0], [0, -9, 0], {}, floor({ edge: 0, sky: true }))
  assert.ok(near(sky.position[1], -0.1), 'the sky: through')
  // Just past the view's left edge, its texel truncated to the first: seen, but not met.
  const out = fall([-2.1, 0.5, 0], [0, -9, 0])
  assert.ok(near(out.position[1], -0.1), 'out of the view: through')
  const behind = fall([0, 4.5, 0], [0, -90, 0])
  assert.ok(near(behind.position[1], -1.5, 1e-3), 'behind the eye: through')
  const free = fall([0, 0.5, 0], [0, -9, 0], {}, floor(), { collision: undefined })
  assert.ok(near(free.position[1], -0.1), 'no collision module: through the floor')
})
