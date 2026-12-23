// The light shapes' visualization (`frame.ts`, `lightShapeWgsl.ts`): the switch's fade state, the instances of the lights drawn from the farthest to the nearest,
// the vertex stages' deformation of each kind of light, the fragment's opacity.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  LIGHT_KIND,
  SCENE_LIGHT_FLOATS,
  SCENE_LIGHT_HEADER_FLOATS,
} from '../../../../sdk-core/src/scene/light/contracts.ts'
import { LIGHT_FIELD } from '../../../../sdk-core/src/scene/light/fields.ts'
import { lightShapeValues } from '../../../../sdk-core/src/contracts/lightShapeOptions.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { assertProgramAssembles } from '../../gpu/core/wgslNames.fixture.ts'
import { fadeFigures, lightShapeInstances, toggledShapes } from './frame.ts'
import { rectMesh } from './meshes.ts'
import {
  LIGHT_SHAPE_ENTRIES,
  LIGHT_SHAPE_FRAGMENT,
  LIGHT_SHAPE_INSTANCE_FLOATS,
  lightShapeShader,
} from './lightShapeWgsl.ts'

/** A fade of `fadeDuration` seconds, its fade in delayed `maxDelay` at most. */
const fadeOf = (fadeDuration: number, maxDelay = 0) => ({ fadeDuration, maxDelay })

test('the switch fades in from the time it is turned on and out over the fade duration from the time it is turned off', () => {
  const held = { toggle: 0, animating: false }
  assert.equal(toggledShapes(held, false, 5, fadeOf(0.5)), false, 'off from the start')
  assert.equal(held.animating, false)
  assert.equal(toggledShapes(held, true, 10, fadeOf(0.5)), true)
  assert.equal(held.toggle, 10)
  assert.equal(held.animating, true, 'the fade in runs')
  assert.equal(toggledShapes(held, true, 20, fadeOf(0.5)), true, 'kept while on')
  assert.equal(held.animating, false, 'the fade in is done')
  assert.equal(toggledShapes(held, false, 30, fadeOf(0.5)), true, 'the fade out begins')
  assert.equal(held.toggle, -30)
  assert.equal(toggledShapes(held, false, 30.4, fadeOf(0.5)), true)
  assert.equal(held.animating, true)
  assert.equal(toggledShapes(held, false, 30.6, fadeOf(0.5)), false, 'the fade out is done')
  assert.equal(held.animating, false)
  assert.equal(
    toggledShapes(held, false, 30.7, fadeOf(1.5)),
    false,
    'a longer fade after it shows nothing',
  )
  assert.equal(held.toggle, 0, 'over for good')
  // A clock gone back starts over.
  assert.equal(toggledShapes(held, true, 1, fadeOf(0.5)), true)
  assert.equal(held.toggle, 1)
})

// The rest grid's row `lightShape.lightShapeViewFadeTime = 1.5` (`restGridSettings2.test.ts`): written after the shapes had
// faded out over 0.5 s, the toggle 0.65 s old, a longer fade brought them back at a third of their opacity and faded them out again,
// the view drawn 51 images for it.
test('a fade over stays over: a longer duration or delay written after it neither brings back shapes faded out nor dims shapes faded in', () => {
  const out = { toggle: 0, animating: false }
  toggledShapes(out, true, 10, fadeOf(0.5))
  toggledShapes(out, false, 30, fadeOf(0.5))
  assert.equal(toggledShapes(out, false, 30.65, fadeOf(0.5)), false, 'faded out')
  assert.equal(toggledShapes(out, false, 30.66, fadeOf(1.5)), false, 'not drawn again')
  assert.equal(out.animating, false, 'no image asked')
  // A fade in over: no image asked for a longer one, and its figures draw the shapes whole.
  const values = { fadeDuration: 0.5, maxDelayDistance: 4000, maxDelay: 2.5, maxOpacity: 0.1 }
  const shown = { toggle: 0, animating: false }
  toggledShapes(shown, true, 10, values)
  assert.equal(toggledShapes(shown, true, 13.1, values), true)
  assert.equal(shown.animating, false, 'faded in')
  const longer = { ...values, fadeDuration: 1.5, maxDelay: 3.5 }
  assert.equal(toggledShapes(shown, true, 13.2, longer), true)
  assert.equal(shown.animating, false, 'a longer fade asks no image')
  const [toggle, now, whole, , , , , opacity] = fadeFigures(shown, 13.2, longer)
  assert.deepEqual([toggle, now, whole, opacity], [10, 13.2, 1, 0.1], 'drawn whole')
  // A fade still running reads the duration and the delay written, its alpha the fragment's.
  const running = { toggle: 0, animating: false }
  toggledShapes(running, true, 10, values)
  const figures = fadeFigures(running, 10.1, longer)
  assert.deepEqual([figures[2], figures[4], figures[6]], [0, 1 / 1.5, 3.5])
})

// A fade of 0 s and no delay is over on its switch's own image (`toggledShapes`): that image asks no other, so it must show the
// shapes whole — the fragment's `saturate((now - delay - toggle) / duration)` read 0 there, `now` the toggle's own time, and the
// shapes appeared only on an image something else drew after it.
test('an instant fade in shows the shapes whole on the image that switches them on', () => {
  const values = { fadeDuration: 0, maxDelayDistance: 4000, maxDelay: 0, maxOpacity: 0.1 }
  const held = { toggle: 0, animating: false }
  assert.equal(toggledShapes(held, true, 10, values), true)
  assert.equal(held.animating, false, 'over at once: no image asked')
  assert.equal(fadeFigures(held, 10, values)[2], 1, 'drawn whole at the switch')
  const readsWhole = /select\([^;]*,1\.0,fade\.toggle\.z>0\.0\)/
  assert.match(lightShapeShader(), readsWhole, 'the fragment reads it')
})

test('the settings are held to their ranges where they are read', () => {
  const read = (values: Record<string, number>) => (field: string) => values[field]
  const v = lightShapeValues(
    read({
      lightShapeViewFadeTime: -1,
      lightShapeViewMaxWaitDistance: 5,
      lightShapeViewMaxWait: -2,
      lightShapeViewMaxOpacity: 3,
    }) as never,
  )
  assert.deepEqual(v, { fadeDuration: 0, maxDelayDistance: 100, maxDelay: 0, maxOpacity: 1 })
})

/** A packed store of lights, each `[kind, x, y, z, range]`. */
function packedLights(lights: number[][]) {
  const packed = new Float32Array(SCENE_LIGHT_HEADER_FLOATS + lights.length * SCENE_LIGHT_FLOATS)
  lights.forEach(([, x, y, z, range], slot) => {
    const base = SCENE_LIGHT_HEADER_FLOATS + slot * SCENE_LIGHT_FLOATS
    packed.set([x, y, z], base + LIGHT_FIELD.position)
    packed[base + LIGHT_FIELD.range] = range
    packed.set([0, 0, -1], base + LIGHT_FIELD.direction)
    packed[base + LIGHT_FIELD.cosCone] = 0.5
  })
  return packed
}

test('the lights are drawn from the farthest to the nearest, the directional ones and those out of range left out', () => {
  const lights = [
    [LIGHT_KIND.point, 1, 0, 0, 5],
    [LIGHT_KIND.spot, 9, 0, 0, 5],
    [LIGHT_KIND.directional, 50, 0, 0, 5],
    [LIGHT_KIND.rect, 4, 0, 0, 5],
    [LIGHT_KIND.point, 20, 0, 0, 0],
    [LIGHT_KIND.point, 9, 0, 0, 5],
  ]
  const held = { data: new Float32Array(0) }
  const { count, kinds } = lightShapeInstances(
    packedLights(lights),
    (slot) => lights[slot][0],
    lights.length,
    [0, 0, 0],
    (slot) => slot !== 99,
    held,
  )
  assert.equal(count, 4)
  // The two at 9 metres tie: the later kind (the spot, slot 1) before the point (slot 5)? Kind rank 1 > 0.
  assert.deepEqual(kinds, ['spot', 'point', 'rect', 'point'])
  const slotOf = (at: number) => held.data[at * LIGHT_SHAPE_INSTANCE_FLOATS + 15]
  assert.deepEqual([0, 1, 2, 3].map(slotOf), [1, 5, 3, 0])
  assert.equal(held.data[3], 5, 'the range follows the place')
  const doors = (at: number) => [11, 14].map((k) => held.data[at * LIGHT_SHAPE_INSTANCE_FLOATS + k])
  const flat = [Math.fround(Math.cos((88 * Math.PI) / 180)), Math.fround(0.2)]
  assert.deepEqual(doors(2), flat, 'a rect whose doors shade nothing: the flat ones')
  // The rect's own doors, where they shade: their cosine and their length, as its lanes hold them.
  const packed = packedLights(lights)
  const rect = SCENE_LIGHT_HEADER_FLOATS + 3 * SCENE_LIGHT_FLOATS
  packed[rect + LIGHT_FIELD.barnDoorCosine] = 0.5
  packed[rect + LIGHT_FIELD.barnDoorLength] = 0.75
  packed[SCENE_LIGHT_HEADER_FLOATS + LIGHT_FIELD.barnDoorCosine] = 0.25
  lightShapeInstances(
    packed,
    (slot) => lights[slot][0],
    lights.length,
    [0, 0, 0],
    () => true,
    held,
  )
  assert.deepEqual(doors(2), [0.5, 0.75], 'a rect’s own doors')
  assert.deepEqual(doors(3), flat, 'a point’s lanes are not doors')
})

test('the vertex stages place a point light’s sphere, a spot’s cone and a rectangle’s box about the light, and the fragment is faint', () => {
  const program = lightShapeShader()
  for (const entry of Object.values(LIGHT_SHAPE_ENTRIES))
    assertProgramAssembles(program, entry, `the light shape ${entry}`)
  assertProgramAssembles(program, LIGHT_SHAPE_FRAGMENT, 'the light shape fragment')
  const identity = Array.from({ length: 16 }, (_, i) => (i % 5 === 0 ? 1 : 0))
  const run = shaderRun<Record<string, (shape: object) => { position: number[] }>>(
    program,
    Object.values(LIGHT_SHAPE_ENTRIES),
    { fade: { viewProjection: new Mat(identity) } },
  )
  const place = [10, 20, 30, 4]
  // A point light: the unit sphere times the range about the place.
  const point = run.pointShape({
    local: [0, 0, 1],
    place,
    axis: [0, 0, 1, 0],
    up: [0, 1, 0, 0],
    size: [0, 0, 0, 7],
  })
  assert.deepEqual(point.position.slice(0, 3), [10, 20, 34])
  // A spot light looking down +z with a cone of 60 degrees: the rim ring (the first coordinate 1) lies at the range, 60 degrees off the axis.
  const rim = run.spotShape({
    local: [1, 1, 0],
    place,
    axis: [0, 0, 1, 0.5],
    up: [0, 1, 0, 0],
    size: [0, 0, 0, 7],
  })
  const [x, y, z] = [rim.position[0] - 10, rim.position[1] - 20, rim.position[2] - 30]
  assert.ok(Math.abs(Math.hypot(x, y, z) - 4) < 1e-5, 'on the sphere of the range')
  assert.ok(Math.abs(z - 4 * 0.5) < 1e-5, 'at the cone’s angle from the axis')
  // The ring past the rim folds back to the apex.
  const apex = run.spotShape({
    local: [1.1, 1, 0],
    place,
    axis: [0, 0, 1, 0.5],
    up: [0, 1, 0, 0],
    size: [0, 0, 0, 7],
  })
  assert.deepEqual(apex.position.slice(0, 3), [10, 20, 30])
})

test('a rectangle light’s box is the rectangle between its barn doors and the sphere of its range, forward of the light', () => {
  const identity = Array.from({ length: 16 }, (_, i) => (i % 5 === 0 ? 1 : 0))
  const run = shaderRun<Record<string, (shape: object) => { position: number[] }>>(
    lightShapeShader(),
    [LIGHT_SHAPE_ENTRIES.rect],
    { fade: { viewProjection: new Mat(identity) } },
  )
  const rect = rectMesh()
  const place = [0, 0, 0, 10]
  let farthest = 0
  for (let i = 0; i < rect.vertices.length; i += 3) {
    const at = run.rectShape({
      local: [...rect.vertices.subarray(i, i + 3)],
      place,
      axis: [0, 0, 1, 0],
      up: [0, 1, 0, Math.cos((88 * Math.PI) / 180)],
      size: [1, 0.5, 0.2, 0],
    }).position
    const along = at[2]
    assert.ok(along >= -0.2 - 1e-6, 'nothing behind the barn doors')
    assert.ok(Math.hypot(at[0], at[1], at[2]) <= 10 + 1e-4, 'inside the sphere of the range')
    farthest = Math.max(farthest, Math.hypot(at[0], at[1], at[2]))
  }
  assert.ok(Math.abs(farthest - 10) < 1e-3, 'the far end reaches the sphere')
})

// The time 0 also meant 'never switched': shapes switched on in a world's first image were missing from it.
test('shapes switched on at the clock’s 0 are drawn, whole at once with no fade, and switched off there', () => {
  const held = { toggle: 0, animating: false }
  assert.equal(toggledShapes(held, true, 0, fadeOf(0)), true)
  assert.equal(held.animating, false, 'over at once')
  assert.equal(toggledShapes(held, true, 0, fadeOf(0)), true, 'kept while the clock stands')
  assert.equal(toggledShapes(held, false, 0, fadeOf(0)), false)
  assert.equal(toggledShapes(held, true, 0, fadeOf(0.5)), true)
  assert.equal(held.animating, true, 'fades in from there')
})
