// The ambient cubemap is swapped while the world runs, as a studio view swaps the light a scene is
// judged under: the cube is held by the world, written into the open session in place, given to
// every session opened later, and refused by name when it is not a cube.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sessionOptions } from './options.ts'
import { worldSwitches } from './switches.ts'
import { countingRuntime, recording } from './switches.fixture.ts'
import { resolveAmbientCubemap } from '../../../../sdk-core/src/contracts/ambientCubemapOptions.ts'

const unseen = { last: null }
/** A grey cube of side 16, `level` in every channel. */
const cube = (level: number) => ({
  size: 16,
  texels: new Float32Array(6 * 16 * 16 * 3).fill(level),
})

test('a cube written to the running world reaches the open session in place, and asks a frame', () => {
  const rec = recording('setAmbientCubemapCube')
  const { runtime, counts } = countingRuntime()
  const first = cube(0.4)
  const switches = worldSwitches({ ambientCubemap: first }, () => runtime, unseen)
  assert.equal(switches.ambientCubemap.ambientCubemap, first, 'read back as given at creation')
  assert.equal(sessionOptions({ ambientCubemap: first }, switches.held).ambientCubemap, first)
  runtime.explorer = rec.explorer
  const studio = cube(0.8)
  switches.ambientCubemap = { ambientCubemap: studio }
  assert.deepEqual(rec.written, [[studio]], 'the open session takes the new cube')
  assert.equal(counts.invalidated, 1, 'a frame is asked')
  switches.ambientCubemap = { ambientCubemapIntensity: 2 }
  assert.equal(switches.ambientCubemap.ambientCubemap, studio)
  assert.equal(switches.ambientCubemap.ambientCubemapIntensity, 2, 'its settings beside it')
  assert.equal(
    sessionOptions({ ambientCubemap: first }, switches.held).ambientCubemap,
    studio,
    'a session opened later takes the cube held, not the one of creation',
  )
  switches.ambientCubemap = { ambientCubemapTintRed: 0.5 }
  assert.equal(rec.written.length, 1, 'none named writes nothing')
  switches.ambientCubemap = { ambientCubemap: null }
  assert.deepEqual(rec.written[1], [undefined], 'null takes the light away')
  assert.equal(switches.ambientCubemap.ambientCubemap, null)
  switches.ambientCubemap = { ambientCubemap: null }
  assert.equal(rec.written.length, 2, 'none again: nothing written')
})

test('a cube given again after its texels were written in place is read through again and made again, as Unreal’s SetCubemap recaptures', () => {
  const rec = recording('setAmbientCubemapCube')
  const { runtime, counts } = countingRuntime()
  runtime.explorer = rec.explorer
  const studio = cube(0.4)
  const switches = worldSwitches({}, () => runtime, unseen)
  switches.ambientCubemap = { ambientCubemap: studio }
  const made = () => resolveAmbientCubemap({ ambientCubemap: studio }).ambientCubemap
  const first = made()
  assert.equal(made(), first, 'one cube while it is not given again')
  studio.texels.fill(0.9)
  switches.ambientCubemap = { ambientCubemap: studio }
  assert.deepEqual(rec.written, [[studio], [studio]], 'handed to the session again')
  assert.equal(counts.invalidated, 2, 'and a frame asked')
  assert.notEqual(made(), first, 'another cube: what the engine made of the old one is made again')
  studio.texels[7] = Number.NaN
  assert.throws(
    () => (switches.ambientCubemap = { ambientCubemap: studio }),
    /ambientCubemap\.texels expects finite numbers/,
  )
  assert.equal(rec.written.length, 2, 'refused: nothing handed')
})

test('a session that opens after the page swapped the cube is given it once open', () => {
  const rec = recording('setAmbientCubemapCube')
  const { runtime } = countingRuntime()
  const switches = worldSwitches({}, () => runtime, unseen)
  const given = sessionOptions({}, switches.held)
  const studio = cube(0.6)
  switches.ambientCubemap = { ambientCubemap: studio }
  switches.apply(rec.explorer, given)
  assert.deepEqual(rec.written, [[studio]])
  rec.written.length = 0
  switches.apply(rec.explorer, sessionOptions({}, switches.held))
  assert.deepEqual(rec.written, [], 'one given the cube already: nothing written')
})

test('a cube that is not one, or a setting out of range, is refused and nothing changes', () => {
  const rec = recording('setAmbientCubemapCube')
  const { runtime } = countingRuntime()
  runtime.explorer = rec.explorer
  const first = cube(0.4)
  const switches = worldSwitches({ ambientCubemap: first }, () => runtime, unseen)
  const odd = { size: 12, texels: new Float32Array(6 * 12 * 12 * 3) }
  assert.throws(
    () => (switches.ambientCubemap = { ambientCubemap: odd, ambientCubemapIntensity: 3 }),
    /ambientCubemap/,
  )
  assert.throws(
    () => (switches.ambientCubemap = { ambientCubemap: cube(1), ambientCubemapIntensity: -1 }),
    /ambientCubemapIntensity/,
  )
  assert.equal(switches.ambientCubemap.ambientCubemap, first)
  assert.equal(switches.ambientCubemap.ambientCubemapIntensity, 1)
  assert.deepEqual(rec.written, [])
})
