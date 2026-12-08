// The glass chart's tour (`glass-stack.ts`): the stations where the head says, each seeing what it
// names — the cut to above the coloured shadows, the ball's roll behind the sliding pane, the wall's
// mirror faced then seen grazing —, and the glides through the mirror bay clear of all it lays.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Object3D } from '../../../packages/sdk-core/src/world/object/object3d.ts'
import type { Vec3 } from './chart.ts'
import { GLASS_STACK_STATIONS, glassStack } from './glass-stack.ts'
import { glassStackBayX } from './glassStackGallery.ts'
import { GLASS_STACK_ROLL, GLASS_STACK_SLIDE } from './glassStackMotion.ts'
import { GLIDE_SECONDS, STAND_SECONDS, tourAt } from './hard.ts'
import { norm, onScreen, sub } from './tourCheck.fixture.ts'
import { sweptBoxes } from './tourSweep.fixture.ts'
import { panelled } from './charts.fixture.ts'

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
type Mesh = {
  geometry: {
    computeBoundingBox(): Record<'min' | 'max', Record<Axis, number> & { toArray(): number[] }>
  }
}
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
    (sum, { stand = STAND_SECONDS, glide = GLIDE_SECONDS }) => sum + stand + glide,
    0,
  )
  assert.deepEqual(tourAt(GLASS_STACK_STATIONS, arrive - 1e-6).eye, frosted.eye, 'no glide: a cut')
  assert.deepEqual(
    tourAt(GLASS_STACK_STATIONS, arrive).eye,
    shadows.eye,
    'above the shadows at once',
  )
  const leave = arrive + (shadows.stand ?? STAND_SECONDS)
  const next = GLASS_STACK_STATIONS[k + 2]!
  const midway = tourAt(GLASS_STACK_STATIONS, leave + (shadows.glide ?? GLIDE_SECONDS) / 2).eye
  assert.ok(
    Math.hypot(...sub(midway, shadows.eye)) > 0.1 && Math.hypot(...sub(midway, next.eye)) > 0.1,
    'the shadows glide on to the sliding pane',
  )
})

// Mutant: the station's eye left at the pane's height, 0.7 m over the ball and 0.5 m before it, red
// on the ball under the frame.
test('behind the sliding pane, the ball’s whole roll is in the frame and the pane at its middle', async (t) => {
  const { world } = await panelled(t, glassStack)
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
  const { world } = await panelled(t, glassStack)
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

/** The mirror bay's wall mirror and the glass before it, as laid: the face's middle and half sizes,
 *  and the middle of each glass whose kind lets light through — the ball, the pane, the bottle. */
function mirrorBay(world: Awaited<ReturnType<typeof panelled>>['world']) {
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
  const { world } = await panelled(t, glassStack)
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

/** How far `point` stands from the box from `min` to `max`. */
const outside = (point: Vec3, { min, max }: { min: Vec3; max: Vec3 }) =>
  Math.hypot(...[0, 1, 2].map((a) => Math.max(min[a]! - point[a]!, 0, point[a]! - max[a]!)))

// Mutant: the grazing eye at the turning panes' height, 1.4 m, red on the middle pane of bay 8,
// whose sweep the glide from the facing view passes 7 cm from and the glide on to the whole
// gallery goes through.
test('the glides into, through and out of the mirror bay keep half a metre from all it lays', async (t) => {
  const { world } = await panelled(t, glassStack)
  const { face } = mirrorBay(world)
  const grazing = aimedAt(face)
  const k = GLASS_STACK_STATIONS.indexOf(grazing)
  // Bays 8 and 9, each half a bay either side of its centre.
  const bay = (glassStackBayX(8) - glassStackBayX(7)) / 2
  // Longer than every motion of bay 8 takes to come round (`glassStackMotion.ts`): the slide's
  // 12.6 s, the roll's 14 s, a turning pane's half turn of at most 9 s.
  const [left, right] = [glassStackBayX(7) - bay, glassStackBayX(8) + bay]
  const boxes = sweptBoxes(world, 16).filter(({ min, max }) => max[0] > left && min[0] < right)
  assert.ok(boxes.filter(({ moves }) => moves).length >= 5, 'the slider, the ball, three panes')
  for (const k0 of [k - 2, k - 1, k]) {
    const from = GLASS_STACK_STATIONS[k0]!,
      to = GLASS_STACK_STATIONS[(k0 + 1) % GLASS_STACK_STATIONS.length]!
    const glide = from.glide ?? GLIDE_SECONDS
    let nearest = { gap: Infinity, what: '' }
    for (let step = 0; step <= 400; step++) {
      const eye = tourAt([from, to], (from.stand ?? STAND_SECONDS) + (glide * step) / 400).eye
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
