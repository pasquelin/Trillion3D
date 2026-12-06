import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { fields, type Fields } from '../../api/fieldsFamily.ts'
import { registerWorld } from './session.ts'
import { worldSwitches } from './switches.ts'
import { recording } from './switches.fixture.ts'
import type { World } from './world.ts'
import type { WorldParts } from './worldParts.ts'
import { SETTING_FAMILIES } from '../../../../sdk-core/src/runtime/settingFamilies.ts'
import { RENAMED } from '../../../../sdk-core/src/contracts/renamedNames.ts'
import { oldNames } from '../../../../sdk-core/src/contracts/renamedNames.fixture.ts'

/** The fields by name, loaded once: every call below checked and written at once. */
let byName: Fields
before(async () => {
  byName = await fields()
})

/** No frame drawn yet. */
const unseen = { last: null }

/** A world registered as `createWorld` registers one, over `switches`: its settings by name reach
 *  them; `state.disposed` makes its liveness check throw. */
function registered(switches: WorldParts['switches']) {
  const state = { disposed: false, frames: 0 }
  const live = () => {
    if (state.disposed) throw new Error('World disposed')
  }
  const world = {} as World
  const parts = { switches, live } as unknown as WorldParts
  const access = { session: () => null, last: () => null, awaitPages: async () => {}, parts }
  registerWorld(world, access)
  return { world, state }
}

/** A world whose open session records what the family `setter` writes; `frames` counts the frames
 *  asked. */
function opened(setter: string) {
  const rec = recording(setter)
  const switches = worldSwitches({}, () => rec.runtime, unseen)
  rec.runtime.explorer = rec.explorer
  const { world, state } = registered(switches)
  rec.runtime.invalidate = () => void state.frames++
  return { world, switches, written: rec.written, state }
}

test('a setting written by name is the one its family’s accessor writes: same value, same session write, same preset given back', () => {
  const typed = opened('setFilm')
  const named = opened('setFilm')
  typed.switches.film = { chromaticAberration: 2 }
  byName.settings.set(named.world, 'film', 'chromaticAberration', 2)
  assert.deepEqual(named.written, typed.written)
  assert.deepEqual(named.written, [['chromaticAberration', 2]], 'written into the session in place')
  assert.equal(named.state.frames, typed.state.frames, 'the same frames asked')
  assert.ok(named.state.frames > 0)
  assert.equal(byName.settings.get(named.world, 'film', 'chromaticAberration'), 2)
  assert.deepEqual(named.switches.film, typed.switches.film, 'the whole family reads the same')
  // A level written as a switch, resolved by the family's own rule, and `null` back to the preset.
  typed.switches.film = { chromaticAberrationQuality: true }
  byName.settings.set(named.world, 'film', 'chromaticAberrationQuality', true)
  assert.equal(byName.settings.get(named.world, 'film', 'chromaticAberrationQuality'), 'high')
  typed.switches.film = { chromaticAberration: null }
  byName.settings.set(named.world, 'film', 'chromaticAberration', null)
  assert.deepEqual([named.written, named.state.frames], [typed.written, typed.state.frames])
  assert.equal(byName.settings.get(named.world, 'film', 'chromaticAberration'), 0, 'the default')
})

test('null gives a setting written by name back to the quality preset, never to its rule’s default', () => {
  const rec = recording('setFilm')
  const switches = worldSwitches({ quality: { preset: 'smooth' } }, () => rec.runtime, unseen)
  const { world } = registered(switches)
  const { settings } = byName
  // A setting the preset holds apart from its rule's default, of a word, a switch or a number.
  const [family, field, rule] = Object.entries(SETTING_FAMILIES)
    .flatMap(([name, { rules }]) => Object.values(rules).map((r) => [name, r.field, r] as const))
    .find(
      ([name, f, r]) => typeof r.default !== 'object' && settings.get(world, name, f) !== r.default,
    )!
  const preset = settings.get(world, family, field)
  settings.set(world, family, field, rule.default)
  assert.equal(settings.get(world, family, field), rule.default, 'the page’s')
  settings.set(world, family, field, null)
  assert.equal(
    settings.get(world, family, field),
    preset,
    `${family}.${field} given back: the preset’s`,
  )
})

test('every family is named by its own name: one under another world member, the raster, the geometry streaming', () => {
  const { world, switches } = opened('setExposure')
  byName.settings.set(world, 'exposure', 'exposureBias', 2)
  assert.equal(switches.exposureSettings.exposureBias, 2, 'world.exposureSettings')
  byName.settings.set(world, 'raster', 'softwareRaster', false)
  assert.equal(switches.softwareRaster, false, 'world.softwareRaster')
  const streamed = byName.settings.get(world, 'streaming', Object.keys(switches.streaming)[0]!)
  assert.notEqual(streamed, undefined, 'the geometry streaming, which no world member writes')
})

test('a world option the registry places in a family is written by name through its world member', () => {
  const typed = opened('setPixelError')
  const named = opened('setPixelError')
  const { settings } = byName
  typed.switches.pixelError = 3
  settings.set(named.world, 'cut', 'pixelError', 3)
  typed.switches.bounce = false
  settings.set(named.world, 'indirectLight', 'bounce', false)
  typed.switches.temporalAntialiasing = 'low'
  settings.set(named.world, 'temporal', 'temporalAntialiasing', 'low')
  assert.deepEqual(
    [settings.get(named.world, 'cut', 'pixelError'), named.switches.bounce],
    [3, false],
  )
  assert.deepEqual([named.written, named.state.frames], [typed.written, typed.state.frames])
  assert.equal(settings.get(named.world, 'temporal', 'temporalAntialiasing'), 'low')
  assert.throws(
    () => settings.set(named.world, 'cut', 'pixelError', -1),
    /^TypeError: settings\.cut: pixelError must be /,
    'refused by name, as a family’s rule refuses',
  )
  // `null` gives each back to the preset, as the families' settings and `temporalAntialiasing`.
  settings.set(named.world, 'cut', 'pixelError', null)
  settings.set(named.world, 'indirectLight', 'bounce', null)
  settings.set(named.world, 'temporal', 'temporalAntialiasing', null)
  const fresh = opened('setPixelError')
  assert.deepEqual(
    [named.switches.pixelError, named.switches.bounce, named.switches.temporalAntialiasing],
    [fresh.switches.pixelError, fresh.switches.bounce, fresh.switches.temporalAntialiasing],
  )
})

test('an option the world reads once, or one a member writes live, is refused by name with its place', () => {
  const { world, written } = opened('setFilm')
  for (const option of ['preload', 'clearColor', 'manifestUrl'])
    assert.throws(
      () => byName.settings.set(world, 'cut', option, 1),
      new RegExp(`^TypeError: settings: ${option} is read once, when the world is made`),
    )
  for (const [option, member] of [
    ['geometryPoolBytes', 'geometryPool'],
    ['texturePoolBytes', 'texturePool'],
  ])
    assert.throws(
      () => byName.settings.set(world, 'cut', option, 1 << 20),
      new RegExp(
        `^TypeError: settings: ${option} is written live through world\\.budget\\.${member}$`,
      ),
    )
  assert.deepEqual(written, [])
})

// The engine keeps no family of a removed setting: the refusal names none, so a removed setting
// written in a family never its own is not said removed from that family.
test('a setting the engine removed is refused as removed, under the name the page wrote, in no family', () => {
  const { world } = opened('setFilm')
  const removed = 'surfaceAtlasFeedbackResLevelBias'
  const old = oldNames(RENAMED.key).get(removed)!
  for (const family of ['surfaceAtlas', 'film'])
    for (const written of [removed, old])
      assert.throws(
        () => byName.settings.set(world, family, written, 0),
        new RegExp(`^TypeError: settings: ${written} was removed$`),
      )
})

test('a family, a field or a value the settings do not take is refused by name, nothing written', () => {
  const { world, written, switches } = opened('setFilm')
  const before = { ...switches.film }
  // Names and values as a form reads them from a file: checked at run time alone.
  const set = (family: string, field: string, value: unknown) => () =>
    byName.settings.set(world, family, field, value)
  assert.throws(
    set('flim', 'chromaticAberration', 2),
    /^TypeError: settings: no family flim: one of raster, .*film/,
  )
  assert.throws(
    set('film', 'chromaticAberations', 2),
    /^TypeError: settings\.film: no field chromaticAberations: one of .*chromaticAberration/,
  )
  assert.throws(
    set('cut', 'pixelEror', 1),
    /^TypeError: settings\.cut: no field pixelEror: one of .*\bpixelError\b/,
    'the options the registry places in the family named with its rules',
  )
  assert.throws(set('film', 'tonemapperQuality', 6), /tonemapperQuality/)
  assert.throws(() => byName.settings.get(world, 'film', String('grain')), /no field grain/)
  assert.deepEqual([written, switches.film], [[], before])
})

test('a disposed world refuses a write by name at the call, as it refuses its accessors', () => {
  const { world, written, state } = opened('setFilm')
  state.disposed = true
  assert.throws(
    () => byName.settings.set(world, 'film', 'chromaticAberration', 2),
    /World disposed/,
  )
  assert.deepEqual(written, [])
})

test('anything but a world createWorld made is refused by name', () => {
  for (const other of [{}, null, opened('setFilm').switches])
    assert.throws(
      () => byName.settings.set(other as World, 'film', 'chromaticAberration', 2),
      /^TypeError: settings: no world createWorld made$/,
    )
})

test('the last write wins, typed or by name, in either order: every write by name is immediate', () => {
  const { world, switches } = opened('setFilm')
  byName.settings.set(world, 'film', 'chromaticAberration', 2)
  switches.film = { chromaticAberration: 3 }
  assert.equal(byName.settings.get(world, 'film', 'chromaticAberration'), 3, 'typed last')
  switches.pixelError = 4
  byName.settings.set(world, 'cut', 'pixelError', 2)
  switches.film = { chromaticAberration: 1 }
  byName.settings.set(world, 'film', 'chromaticAberration', 5)
  assert.deepEqual([switches.film.chromaticAberration, switches.pixelError], [5, 2], 'by name last')
})

test('a literal name is checked by TypeScript, a name read at run time by the engine', () => {
  const { world } = opened('setFilm')
  const typed: number = byName.settings.get(world, 'film', 'chromaticAberration')
  assert.equal(typed, 0)
  // @ts-expect-error -- no family of that name
  assert.throws(() => byName.settings.get(world, 'flim', 'chromaticAberration'))
  // @ts-expect-error -- no field of that name in the family
  assert.throws(() => byName.settings.set(world, 'film', 'chromaticAberations', 2))
  // @ts-expect-error -- a number setting takes no word
  assert.throws(() => byName.settings.set(world, 'film', 'chromaticAberration', 'strong'))
  const read: Record<string, unknown> = JSON.parse('{"family":"film","field":"filmGrainIntensity"}')
  byName.settings.set(world, String(read.family), String(read.field), 0.25)
  assert.equal(byName.settings.get(world, 'film', 'filmGrainIntensity'), 0.25)
})
