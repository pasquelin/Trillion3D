// The glass chart's own facts (`glass-stack.ts`): what each load lays, up then down; what moves
// moves and stands on a paused clock; the world dressed without the pictures made by code nor the
// compiler, its cut-out a lattice; the order kept for each pixel switched on; the stations where
// the head says, each seeing what it names; every hue of the shadows' bay in both glasses.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Object3D } from '../../../packages/sdk-core/src/world/object/object3d.ts'
import { controls, pressControl } from '../controls.ts'
import { dressed, freshPanels, STEP_MS } from './charts.fixture.ts'
import type { Vec3 } from './chart.ts'
import { GLASS_STACK_STATIONS, glassStack } from './glass-stack.ts'
import { glassStackBayX } from './glassStackGallery.ts'
import { glassStackBottles } from './glassStackVessels.ts'
import { glassStackPanes, glassStackSpheres } from './glassStackLayers.ts'
import { GLASS_STACK_ROLL, GLASS_STACK_SLIDE } from './glassStackMotion.ts'
import { tourAt, type Station } from './hard.ts'

/** How many nodes named `name` stand in the scene under `root`. */
function named(root: Object3D, name: string) {
  let count = 0
  root.traverse((node) => (count += node.name === name ? 1 : 0))
  return count
}

async function dressedGlass(t: test.TestContext) {
  freshPanels(t)
  const { world, dressed: chart } = await dressed(t, glassStack)
  controls(glassStack.controls!, chart.onChange)
  return world
}

// Mutants: the stack laid at a fixed count, red on its panes; `shownNodes.show` never removing,
// red on the way down; the bottles laid by the panes' count, red on the bottles.
test('the glass chart lays the panes, the spheres and the bottles of each load, up then down', async (t) => {
  const world = await dressedGlass(t)
  const counts = (load: number) => [
    glassStackPanes(load),
    glassStackSpheres(load),
    glassStackBottles(load),
  ]
  const seen = () =>
    ['glassStack.pane', 'glassStack.sphere', 'glassStack.bottle'].map((name) =>
      named(world.scene, name),
    )
  assert.deepEqual(seen(), counts(4), 'the load a page opens at')
  assert.deepEqual(counts(4), [14, 12, 8])
  for (const load of [1, 24, 7, 1]) {
    pressControl('load', load)
    world.render()
    assert.deepEqual(seen(), counts(load), `load ${load}`)
  }
  assert.deepEqual(counts(1), [5, 3, 2], 'every case held at the least load')
})

// Mutants: the slider written from a time held at 0, red on its move; `animate` carrying state
// from frame to frame, red on the paused clock that writes nothing.
test('the glass chart moves its slider and its ball on the clock, and stands them paused', async (t) => {
  const world = await dressedGlass(t)
  const slider = world.scene.getObjectByName('glassStack.slider')!
  const ball = world.scene.getObjectByName('glassStack.ball')!
  world.render()
  const before = [slider.position.x, ball.position.x, ball.rotation.z]
  for (let tick = 0; tick < 6; tick++) world.render()
  const after = [slider.position.x, ball.position.x, ball.rotation.z]
  for (const [k, value] of after.entries()) assert.notEqual(value, before[k], `mover ${k} moved`)
  pressControl('pause', true)
  world.render()
  const paused = [slider.position.x, ball.position.x, ball.rotation.z]
  for (let tick = 0; tick < 4; tick++) world.render()
  assert.deepEqual(
    [slider.position.x, ball.position.x, ball.rotation.z],
    paused,
    'paused, nothing moves',
  )
})

// Mutants: the cut-out read from `engine.texture` unguarded, red on the headless world that has
// none; the sorted translucency left off, red on its setting.
test('the glass chart dresses without pictures made by code and sorts its layers per pixel', async (t) => {
  const world = await dressedGlass(t)
  for (let tick = 0; tick < 3; tick++) world.render()
  assert.equal(world.orderIndependentTranslucency.sortedTranslucentPixels, true)
  let lattice = 0
  world.scene.traverse((node) => {
    const paint = (
      node as { material?: { color?: { getHexString?: () => string }; transparent?: boolean } }
    ).material
    if (paint?.color?.getHexString?.() === 'ff8c1a' && !paint.transparent) lattice++
  })
  assert.ok(lattice >= 14, `the cut-out stands as a lattice of bars, ${lattice} found`)
})

/** The screen point of `point` seen from `view` through an image `aspect` wide for its height, in
 *  the frame's units: −1 to 1 across and up, the world's up the camera's. */
function onScreen(
  { eye, target, fov = 40 }: Station,
  aspect: number,
  point: Vec3,
): [number, number] {
  const forward = norm(sub(target, eye))
  const right = norm(cross(forward, [0, 1, 0]))
  const up = cross(right, forward)
  const d = sub(point, eye)
  const depth = dot(d, forward)
  assert.ok(depth > 0, 'before the eye')
  const slope = Math.tan((fov * Math.PI) / 360)
  return [dot(d, right) / (depth * slope * aspect), dot(d, up) / (depth * slope)]
}
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const norm = (a: Vec3): Vec3 => {
  const length = Math.hypot(...a)
  return [a[0] / length, a[1] / length, a[2] / length]
}
/** The station of the tour whose aim is nearest `point`. */
const stationAt = (point: Vec3) =>
  GLASS_STACK_STATIONS.reduce((best, station) =>
    Math.hypot(...sub(station.target, point)) < Math.hypot(...sub(best.target, point))
      ? station
      : best,
  )
/** The station aimed at the plane of the face at `face`, upright across z: the grazing one. */
const aimedAt = (face: Vec3) =>
  GLASS_STACK_STATIONS.find(({ target }) => Math.abs(target[2] - face[2]) < 1e-6)!
/** The half sizes of `node`'s shape, metres. */
function halfOf(node: Object3D): Vec3 {
  const { min, max } = (node as unknown as Mesh).geometry.computeBoundingBox()
  return [(max.x - min.x) / 2, (max.y - min.y) / 2, (max.z - min.z) / 2]
}
type Mesh = { geometry: { computeBoundingBox(): Record<'min' | 'max', Record<Axis, number>> } }
type Axis = 'x' | 'y' | 'z'
const at = (node: Object3D): Vec3 => [node.position.x, node.position.y, node.position.z]

// Mutant: the cut left on the shadows' own station (`glide: 0` there), red on the frosted panes'
// last instant, which a glide would already have left.
test('the tour cuts from the frosted panes to above the coloured shadows, then glides on', () => {
  const frosted = stationAt([glassStackBayX(2), 0.8, 0])
  const shadows = stationAt([glassStackBayX(5), 0, 0.8])
  const k = GLASS_STACK_STATIONS.indexOf(frosted)
  assert.equal(GLASS_STACK_STATIONS[k + 1], shadows, 'the shadows come next')
  const arrive = GLASS_STACK_STATIONS.slice(0, k + 1).reduce(
    (sum, { stand = 4, glide = 3 }) => sum + stand + glide,
    0,
  )
  assert.deepEqual(tourAt(GLASS_STACK_STATIONS, arrive - 1e-6).eye, frosted.eye, 'no glide: a cut')
  assert.deepEqual(
    tourAt(GLASS_STACK_STATIONS, arrive).eye,
    shadows.eye,
    'above the shadows at once',
  )
  const leave = arrive + (shadows.stand ?? 4)
  const next = GLASS_STACK_STATIONS[k + 2]!
  const midway = tourAt(GLASS_STACK_STATIONS, leave + (shadows.glide ?? 3) / 2).eye
  assert.ok(
    Math.hypot(...sub(midway, shadows.eye)) > 0.1 && Math.hypot(...sub(midway, next.eye)) > 0.1,
    'the shadows glide on to the sliding pane',
  )
})

// Mutant: the station's eye left at the pane's height, 0.7 m over the ball and 0.5 m before it, red
// on the ball under the frame.
test('behind the sliding pane, the ball’s whole roll is in the frame and the pane at its middle', async (t) => {
  const world = await dressedGlass(t)
  const slider = world.scene.getObjectByName('glassStack.slider')!
  const ball = world.scene.getObjectByName('glassStack.ball')!
  const view = stationAt(at(slider))
  const [radius] = halfOf(ball)
  // A wide image and a squarer one: the roll held in both.
  for (const aspect of [16 / 9, 4 / 3]) {
    for (let step = 0; step <= 20; step++) {
      const x = ball.position.x + GLASS_STACK_ROLL * (step / 10 - 1)
      for (const corner of [0, 1, 2, 3, 4, 5, 6, 7]) {
        const point: Vec3 = [
          x + (corner & 1 ? radius : -radius),
          ball.position.y + (corner & 2 ? radius : -radius),
          ball.position.z + (corner & 4 ? radius : -radius),
        ]
        for (const value of onScreen(view, aspect, point))
          assert.ok(
            Math.abs(value) < 1,
            `the ball at ${x.toFixed(2)} in the ${aspect.toFixed(2)} frame: ${value}`,
          )
      }
    }
    const [paneX, paneY] = halfOf(slider)
    for (const slide of [-GLASS_STACK_SLIDE, 0, GLASS_STACK_SLIDE])
      for (const [dx, dy] of [
        [-paneX, -paneY],
        [paneX, paneY],
      ] as const) {
        const [u, v] = onScreen(view, aspect, [
          slider.position.x + slide + dx,
          slider.position.y + dy,
          slider.position.z,
        ])
        assert.ok(Math.abs(u) < 0.5 && Math.abs(v) < 0.5, 'the sliding pane in the middle half')
      }
  }
})

// Mutant: the station aimed across the bay at the wall, some 24° from the mirror's normal, red on
// the angle.
test('the mirror’s station looks at the wall’s mirror at a grazing angle, the mirror in frame', async (t) => {
  const world = await dressedGlass(t)
  const mirror = world.scene.getObjectByName('glassStack.mirror')!
  const [halfX, halfY, halfZ] = halfOf(mirror)
  const face: Vec3 = [mirror.position.x, mirror.position.y, mirror.position.z + halfZ]
  const view = aimedAt(face)
  const axis = norm(sub(view.target, view.eye))
  // The mirror faces +z: the angle between the view and its normal.
  const angle = (Math.acos(Math.abs(axis[2])) * 180) / Math.PI
  assert.ok(angle > 70 && angle < 85, `grazing, ${angle.toFixed(1)}° from the normal`)
  assert.ok(view.eye[2] > face[2], 'before the mirror')
  assert.ok(
    Math.abs(view.target[2] - face[2]) < 1e-6 &&
      Math.abs(view.target[0] - face[0]) < halfX &&
      Math.abs(view.target[1] - face[1]) < halfY,
    'aimed at the mirror itself: it fills the middle of the frame',
  )
})

// Mutant: the panes' glass picked by the hue's rank alone (`k % 2` beside `k % 4`), red on red,
// which is never transmissive.
test('in the shadows’ bay every hue stands in both glasses, at the least load and at the most', async (t) => {
  const world = await dressedGlass(t)
  for (const load of [1, 24]) {
    pressControl('load', load)
    const kinds = new Map<string, Set<boolean>>()
    world.scene.traverse((node) => {
      if (node.name !== 'glassStack.shadowPane' && node.name !== 'glassStack.bottle') return
      const paint = (node as unknown as { material: GlassPaint }).material
      const hue = paint.color.getHexString()
      kinds.set(hue, (kinds.get(hue) ?? new Set()).add((paint.transmission ?? 0) > 0))
    })
    assert.equal(kinds.size, 4, `load ${load}: four hues`)
    for (const [hue, seen] of kinds) assert.equal(seen.size, 2, `load ${load}: ${hue} in both`)
  }
})
/** What tells a glass's kind and hue: transmissive where it lets light through, its colour. */
type GlassPaint = { transmission?: number; color: { getHexString(): string } }

/** The mirror bay's wall mirror and the glass before it, as laid: the face's middle and half sizes,
 *  and the middle of each glass whose kind lets light through — the ball, the pane, the bottle. */
function mirrorBay(world: Awaited<ReturnType<typeof dressedGlass>>) {
  const mirror = world.scene.getObjectByName('glassStack.mirror')!
  const half = halfOf(mirror)
  const face: Vec3 = [mirror.position.x, mirror.position.y, mirror.position.z + half[2]]
  const glass: Vec3[] = []
  world.scene.traverse((node) => {
    const paint = (node as { material?: { transparent?: boolean; transmission?: number } }).material
    if (!paint || !(paint.transparent || (paint.transmission ?? 0) > 0)) return
    const { x, y, z } = node.position
    if (Math.abs(x - face[0]) >= half[0] || z < face[2] + 1 || z > face[2] + 4) return
    const { min, max } = (node as unknown as Mesh).geometry.computeBoundingBox()
    glass.push([x + (min.x + max.x) / 2, y + (min.y + max.y) / 2, z + (min.z + max.z) / 2])
  })
  return { face, half, glass }
}

// Mutant: the facing station dropped, the grazing one alone in the bay, red on the glass that the
// station before it never shows in the mirror.
test('the mirror bay faced shows each glass in the mirror, and some directly, before the grazing view', async (t) => {
  const world = await dressedGlass(t)
  const { face, half, glass } = mirrorBay(world)
  assert.equal(glass.length, 3, 'the ball, the pane and the bottle')
  const grazing = aimedAt(face)
  const facing = GLASS_STACK_STATIONS[GLASS_STACK_STATIONS.indexOf(grazing) - 1]!
  const { eye } = facing
  let direct = 0
  for (const at of glass) {
    // Its image behind the mirror, and where the line from the eye to it crosses the mirror.
    const image: Vec3 = [at[0], at[1], 2 * face[2] - at[2]]
    const u = (face[2] - eye[2]) / (image[2] - eye[2])
    const cross = [eye[0] + u * (image[0] - eye[0]), eye[1] + u * (image[1] - eye[1])]
    assert.ok(
      Math.abs(cross[0]! - face[0]) < half[0] && Math.abs(cross[1]! - face[1]) < half[1],
      `the image of the glass at ${at[0].toFixed(2)} seen in the mirror`,
    )
    let seen = true
    for (const aspect of [16 / 9, 4 / 3]) {
      for (const value of onScreen(facing, aspect, image))
        assert.ok(Math.abs(value) < 1, `its image in the ${aspect.toFixed(2)} frame: ${value}`)
      if (onScreen(facing, aspect, at).some((value) => Math.abs(value) >= 1)) seen = false
    }
    if (seen) direct++
  }
  assert.ok(direct >= 1, 'a glass seen directly too')
})

/** Every shape of the bays between `left` and `right` along x, as the box it fills in the world
 *  over `seconds` of the world's clock: a mover's box the whole volume it sweeps, frame by frame. */
async function sweptBoxes(
  world: Awaited<ReturnType<typeof dressedGlass>>,
  [left, right]: readonly [number, number],
  seconds: number,
) {
  const boxes = new Map<Object3D, { min: Vec3; max: Vec3; moves: boolean; name: string }>()
  const frames = Math.ceil((seconds * 1000) / STEP_MS)
  for (let frame = 0; frame <= frames; frame++) {
    world.render()
    world.scene.updateMatrixWorld(true)
    world.scene.traverse((node) => {
      const shape = (node as unknown as Partial<Mesh>).geometry
      if (!shape?.computeBoundingBox) return
      const { min, max } = shape.computeBoundingBox()
      const e = node.matrixWorld.elements
      const low: Vec3 = [Infinity, Infinity, Infinity],
        high: Vec3 = [-Infinity, -Infinity, -Infinity]
      for (let corner = 0; corner < 8; corner++) {
        const p = [
          corner & 1 ? max.x : min.x,
          corner & 2 ? max.y : min.y,
          corner & 4 ? max.z : min.z,
        ]
        for (let a = 0; a < 3; a++) {
          const v = e[a]! * p[0]! + e[4 + a]! * p[1]! + e[8 + a]! * p[2]! + e[12 + a]!
          low[a] = Math.min(low[a]!, v)
          high[a] = Math.max(high[a]!, v)
        }
      }
      const was = boxes.get(node)
      if (!was) return void boxes.set(node, { min: low, max: high, moves: false, name: node.name })
      for (let a = 0; a < 3; a++) {
        if (low[a] !== was.min[a] || high[a] !== was.max[a]) was.moves = true
        was.min[a] = Math.min(was.min[a]!, low[a]!)
        was.max[a] = Math.max(was.max[a]!, high[a]!)
      }
    })
  }
  return [...boxes.values()].filter(({ min, max }) => max[0] > left && min[0] < right)
}
/** How far `point` stands from the box from `min` to `max`. */
const outside = (point: Vec3, { min, max }: { min: Vec3; max: Vec3 }) =>
  Math.hypot(...[0, 1, 2].map((a) => Math.max(min[a]! - point[a]!, 0, point[a]! - max[a]!)))

// Mutant: the grazing eye at the turning panes' height, 1.4 m, red on the middle pane of bay 8,
// whose sweep the glide from the facing view passes 7 cm from and the glide on to the whole
// gallery goes through.
test('the glides into, through and out of the mirror bay keep half a metre from all it lays', async (t) => {
  const world = await dressedGlass(t)
  const { face } = mirrorBay(world)
  const grazing = aimedAt(face)
  const k = GLASS_STACK_STATIONS.indexOf(grazing)
  // Bays 8 and 9, each half a bay either side of its centre.
  const bay = (glassStackBayX(8) - glassStackBayX(7)) / 2
  // Longer than every motion of bay 8 takes to come round (`glassStackMotion.ts`): the slide's
  // 12.6 s, the roll's 14 s, a turning pane's half turn of at most 9 s.
  const boxes = await sweptBoxes(world, [glassStackBayX(7) - bay, glassStackBayX(8) + bay], 16)
  assert.ok(boxes.filter(({ moves }) => moves).length >= 5, 'the slider, the ball, three panes')
  for (const k0 of [k - 2, k - 1, k]) {
    const from = GLASS_STACK_STATIONS[k0]!,
      to = GLASS_STACK_STATIONS[(k0 + 1) % GLASS_STACK_STATIONS.length]!
    const glide = from.glide ?? 3
    let nearest = { gap: Infinity, what: '' }
    for (let step = 0; step <= 400; step++) {
      const eye = tourAt([from, to], (from.stand ?? 4) + (glide * step) / 400).eye
      for (const box of boxes) {
        const gap = outside(eye, box)
        if (gap < nearest.gap)
          nearest = {
            gap,
            what: `${box.name || 'a shape'}${box.moves ? ' (moving)' : ''} at ${box.min.map((v) => v.toFixed(2))}`,
          }
      }
    }
    assert.ok(
      nearest.gap >= 0.5,
      `glide ${k0 + 1} → ${k0 + 2}: ${nearest.gap.toFixed(2)} m from ${nearest.what}`,
    )
  }
})
