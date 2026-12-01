// The many lights' hall (`many-lights.ts`): what each load lays of the crowd, up then down, and the
// share of it that casts; the shadows' switch over every caster; what moves moving on the world's
// clock and standing on a paused one; the hall dressed with the families a headless world has, no
// pictures made by code and no compiler run in the page; the tour's one cut where its header puts
// it, its glides through air alone, and its view straight down holding every lamp of the crowd; no
// lamp reaching into the glowing room; every lamp that moves `movable`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { controls, pressControl } from '../controls.ts'
import { dressed, freshPanels } from './charts.fixture.ts'
import type { ChartWorld, Vec3 } from './chart.ts'
import { MANY_LIGHTS_STATIONS, manyLights } from './many-lights.ts'
import {
  manyLightsCrowdCasters,
  manyLightsCrowdCount,
  manyLightsCrowdPlace,
} from './manyLightsCrowd.ts'
import { MANY_LIGHTS_ROOM } from './manyLightsWest.ts'
import { cutsOf, stillLampsThatMove, tourThroughSolids } from './tourSolids.fixture.ts'

/** The lights standing in `world`'s scene, and how many of them cast a shadow. */
function lightsOf(world: ChartWorld) {
  let all = 0,
    casting = 0
  world.scene.traverse((node) => {
    if (!(node as { isLight?: boolean }).isLight) return
    all++
    if (node.castShadow) casting++
  })
  return { all, casting }
}

/** The hall dressed, its controls told, the tour off at its first station. */
async function hall(t: Parameters<typeof dressed>[0]) {
  freshPanels(t)
  const { world, dressed: chart } = await dressed(t, manyLights)
  controls(manyLights.controls!, chart.onChange)
  pressControl('tour', false)
  return world
}

// Mutants: a step that adds lamps in place of doubling them (`FEWEST * load`), red on the counts;
// casters chosen by a stride that is not a permutation (`k % 2`), red on the share.
test('the law of the load: eight lamps doubled at each step, the casting share from a thirty-second to a quarter', () => {
  assert.deepEqual([1, 2, 5, 10].map(manyLightsCrowdCount), [8, 16, 128, 4096])
  assert.deepEqual([1, 4, 5, 7, 10].map(manyLightsCrowdCasters), [1, 4, 10, 64, 1024])
})

// Mutant: a lower load that leaves the crowd's lamps in the scene (`show` skipped going down), red
// on the way back; a caster flag not cleared on a lamp a new load leaves uncast, red on the share.
test('each load lays its crowd and its casters, up then down', async (t) => {
  const world = await hall(t)
  const start = lightsOf(world)
  const fixed = start.all - manyLightsCrowdCount(5)
  const fixedCasting = start.casting - manyLightsCrowdCasters(5)
  assert.ok(fixed > 100, `the bays hold their own lamps: ${fixed}`)
  assert.ok(fixedCasting > 10, `and their own casters: ${fixedCasting}`)
  for (const load of [1, 3, 8, 6, 2, 1]) {
    pressControl('load', load)
    assert.deepEqual(
      lightsOf(world),
      {
        all: fixed + manyLightsCrowdCount(load),
        casting: fixedCasting + manyLightsCrowdCasters(load),
      },
      `load ${load}`,
    )
  }
})

// Mutant: the switch that turns the fixed casters and forgets the crowd's share (`apply` not
// called), red on the casters left; a load laid with the switch off that casts again, red too.
test('the shadows’ switch turns every caster, the crowd’s share at any load', async (t) => {
  const world = await hall(t)
  pressControl('shadows', false)
  assert.equal(lightsOf(world).casting, 0, 'none casts')
  pressControl('load', 7)
  assert.equal(lightsOf(world).casting, 0, 'nor at a new load')
  pressControl('shadows', true)
  pressControl('load', 5)
  const back = lightsOf(world).casting
  pressControl('load', 7)
  assert.equal(
    lightsOf(world).casting - back,
    manyLightsCrowdCasters(7) - manyLightsCrowdCasters(5),
  )
})

/** Where the first lamp of the rail stands. */
function runnerAt(world: ChartWorld) {
  const { x, y, z } = world.scene.getObjectByName('many-lights-runner-0')!.position
  return [x, y, z]
}

// Mutants: a motion read off the wall clock or carried from frame to frame, red on a paused clock;
// the rail's lamps written once, red on the moving clock.
test('what moves moves on the world’s clock and stands on a paused one', async (t) => {
  const world = await hall(t)
  world.render()
  const first = runnerAt(world)
  for (let tick = 0; tick < 6; tick++) world.render()
  const later = runnerAt(world)
  assert.notDeepEqual(later, first, 'the rail runs')
  pressControl('pause', true)
  for (let tick = 0; tick < 4; tick++) world.render()
  const stood = runnerAt(world)
  world.render()
  assert.deepEqual(runnerAt(world), stood, 'paused, it stands')
})

/** The station of the view straight down: its eye over its aim. */
const downAt = (stations: typeof MANY_LIGHTS_STATIONS) =>
  stations.findIndex(({ eye, target }) => Math.hypot(eye[0] - target[0], eye[2] - target[2]) < 0.1)

// Mutant: the cut set on the station it arrives at (`glide: 0` on the view straight down, as it
// stood), red: the tour glided down to it and cut away from it.
test('the tour cuts to the view straight down, and nowhere else', () => {
  const stations = MANY_LIGHTS_STATIONS
  assert.deepEqual(cutsOf(stations), [(downAt(stations) + stations.length - 1) % stations.length])
})

// Mutant: the stations as they stood, gliding through the crowd's clutter, the four plates, the
// glowing room's walls and its cracked wall: red on the first, named.
test('no glide of the tour carries the eye into a solid, at the least load and the greatest', async (t) => {
  assert.deepEqual(await tourThroughSolids(t, manyLights, MANY_LIGHTS_STATIONS), [])
})

// Mutant: the view straight down at its old field, 90°, red: the crowd's ends out of the frame.
test('the view straight down holds every lamp of the crowd at the greatest load', () => {
  const { eye, target, fov = 40 } = MANY_LIGHTS_STATIONS[downAt(MANY_LIGHTS_STATIONS)]!
  const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const cross = (a: Vec3, b: Vec3): Vec3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ]
  const unit = (a: Vec3): Vec3 => a.map((v) => v / Math.sqrt(dot(a, a))) as Vec3
  const ahead = unit(sub(target, eye))
  const right = unit(cross(ahead, [0, 1, 0]))
  const up = cross(right, ahead)
  // The screen's half height, its half width on a square screen, the narrowest a page has.
  const half = Math.tan((fov * Math.PI) / 360)
  const count = manyLightsCrowdCount(10)
  for (let k = 0; k < count; k++) {
    const to = sub(manyLightsCrowdPlace(k, count).at, eye)
    const depth = dot(to, ahead)
    const [x, y] = [dot(to, right) / depth, dot(to, up) / depth]
    assert.ok(Math.abs(x) <= half && Math.abs(y) <= half, `lamp ${k} at ${x}, ${y} of ${half}`)
  }
})

type Lit = ChartWorld['scene']['children'][number] & {
  isLight?: boolean
  distance?: number
  lightGroups: Record<string, boolean>
  geometry?: {
    computeBoundingBox(): { min: { toArray(): number[] }; max: { toArray(): number[] } }
  }
  material?: unknown
  matrixWorld: { elements: ArrayLike<number> }
}

/** The world's box of `node`'s shape. */
function boxOf(
  node: Lit,
  math: {
    vector3(
      x?: number,
      y?: number,
      z?: number,
    ): { applyMatrix4(m: unknown): { toArray(): number[] } }
  },
) {
  const { min, max } = node.geometry!.computeBoundingBox()
  const [lo, hi] = [min.toArray(), max.toArray()]
  const at = [0, 1, 2, 3, 4, 5, 6, 7].map((c) =>
    math
      .vector3(c & 1 ? hi[0] : lo[0], c & 2 ? hi[1] : lo[1], c & 4 ? hi[2] : lo[2])
      .applyMatrix4(node.matrixWorld)
      .toArray(),
  )
  return [0, 1, 2].map((i) => [
    Math.min(...at.map((p) => p[i]!)),
    Math.max(...at.map((p) => p[i]!)),
  ])
}

// Mutant: the room's surfaces on the hall's channel, as they stood, red: the crowd's lamps and the
// rail's, which cast no shadow, reach them through the walls.
test('no lamp of the hall reaches a surface inside the glowing room, at the least load and the greatest', async (t) => {
  const { math } = await import('../../../packages/sdk-core/src/world/math/index.ts')
  const world = await hall(t)
  const { x0, x1, z0, z1, high } = MANY_LIGHTS_ROOM
  // The room's inside, its floor's face and its west wall's face in it by a millimetre.
  const room = [
    [x0 - 0.001, x1],
    [-0.001, high],
    [z0, z1],
  ]
  for (const load of [1, 10]) {
    pressControl('load', load)
    world.render()
    world.scene.updateMatrixWorld(true)
    const lamps: Lit[] = [],
      inside: Lit[] = []
    world.scene.traverse((node) => {
      const lit = node as Lit
      if (lit.isLight) lamps.push(lit)
      else if (lit.material && lit.geometry) {
        const box = boxOf(lit, math)
        // Into it by more than a rounding of the boxes' corners: a face on its bounds stays out.
        const into = ([lo, hi]: number[], i: number) =>
          lo! < room[i]![1]! - 1e-4 && hi! > room[i]![0]! + 1e-4
        if (box.every(into)) inside.push(lit)
      }
    })
    assert.ok(inside.length >= 16, `the room's walls, floor and things: ${inside.length}`)
    const reaching = lamps.filter((lamp) => {
      const e = lamp.matrixWorld.elements
      const gap = room.map(([lo, hi], i) => Math.max(lo! - e[12 + i]!, 0, e[12 + i]! - hi!))
      return !(lamp.distance! > 0) || Math.hypot(...gap) < lamp.distance!
    })
    assert.ok(reaching.length > 0, 'lamps whose reach enters the room')
    for (const lamp of reaching)
      for (const surface of inside)
        assert.ok(
          !Object.keys(lamp.lightGroups).some((c) => lamp.lightGroups[c] && surface.lightGroups[c]),
          `load ${load}: the ${(lamp as { kind?: string }).kind} at ${[12, 13, 14].map((i) => lamp.matrixWorld.elements[i]!.toFixed(2))} lights the surface at ${boxOf(
            surface,
            math,
          )
            .map((r) => r.map((v) => v.toFixed(2)).join('..'))
            .join(', ')}`,
        )
  }
})

// Mutant: the swinging spot, an orbiter or a runner left `stationary`, red, named.
test('every lamp the hall moves is movable', async (t) => {
  assert.deepEqual(await stillLampsThatMove(t, manyLights), [])
})
