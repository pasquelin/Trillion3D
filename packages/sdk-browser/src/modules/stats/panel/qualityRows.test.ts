// The panel's resolution and quality rows drawn on a document in Node over a world's own quality
// (`world.quality`): the engine's choice first, each mode and preset in the panel's words, a mode
// the engine draws at a higher floor greyed, a state beyond the choices shown as a greyed Custom
// (naming the preset chosen here under the page's own levels); a choice writes the page's own
// mechanism, and the world draws again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { quality } from '../../../session/world/quality.fixture.ts'
import { choose, greyed, mounted, optionElements, optionsOf } from './mounted.fixture.ts'
import type { RenderScale } from '../../../frame/scale/renderScaleOption.ts'

/** A resolution as read, its `standard` (not enumerable) written out. */
const asRead = (r: { standard?: true }) => ({ ...r, standard: r.standard })

/** A panel over a world with a quality of its own (`quality.fixture.ts`), its render scale the
 *  engine's own (none asked, `STANDARD_RESOLUTION`), or `asked`. */
function withQuality(t: Parameters<typeof mounted>[0], asked?: RenderScale) {
  const panel = mounted(t, false)
  const own = quality(undefined, asked).quality
  panel.world.quality = own
  panel.tick()
  const resolution = panel.field('Resolution'),
    preset = panel.field('Quality')
  return { panel, own, resolution, preset }
}

test('a world without a quality greys both rows, never removes them', (t) => {
  const panel = mounted(t, false)
  for (const label of ['Resolution', 'Quality']) assert.ok(greyed(panel.field(label)), label)
  panel.stop()
})

test("the resolution lists the engine's own first, then each mode with the share it asks; one drawn at a higher floor greyed", (t) => {
  const { panel, resolution } = withQuality(t)
  const [select] = resolution.controls
  assert.equal(greyed(resolution), false)
  assert.deepEqual(optionsOf(select), [
    ['auto', 'Auto', false],
    ['native', 'Native 100 %', false],
    ['sharp', 'Sharp 67 %', false],
    ['mixed', 'Mixed 59 %', false],
    ['fast', 'Fast 50 %', false],
    ['turbo', 'Turbo 33 % — unavailable', true],
  ])
  assert.equal(select.value, 'auto', "no render scale asked: the engine's own")
  const titles = optionElements(select).map((option) => option.title)
  assert.match(titles[2], /^67 % of the display per axis, one drawn pixel per 1.5 displayed/)
  assert.match(titles[5], /drawn at 50 % of the display per axis at least/)
  panel.stop()
})

test("the quality lists the engine's own first, then each preset in the panel's words", (t) => {
  const { panel, preset } = withQuality(t)
  const [select] = preset.controls
  assert.deepEqual(optionsOf(select), [
    ['auto', 'Auto', false],
    ['smooth', 'Smooth', false],
    ['balanced', 'Balanced', false],
    ['fine', 'Fine', false],
    ['max', 'Max', false],
    ['cinematic', 'Cinematic', false],
  ])
  assert.equal(select.value, 'auto')
  assert.match(optionElements(select)[0].title, /level the hardware benchmark kept/)
  panel.stop()
})

test("a choice writes the world's own quality, and the world draws again", (t) => {
  const { panel, own, resolution, preset } = withQuality(t)
  const asked = panel.view.invalidated
  choose(resolution.controls[0], 'fast')
  assert.deepEqual(own.resolution, { mode: 'fast', dynamic: false })
  choose(resolution.controls[0], 'auto')
  assert.deepEqual(
    asRead(own.resolution),
    { mode: 'native', standard: true },
    "the engine's own again",
  )
  choose(preset.controls[0], 'smooth')
  assert.equal(own.preset, 'smooth')
  assert.equal(panel.view.invalidated - asked, 3, 'a frame asked at each choice')
  panel.stop()
})

test('a state beyond the choices shows a greyed Custom, gone once the state is a choice again', (t) => {
  const { panel, own, resolution, preset } = withQuality(t)
  const [scale] = resolution.controls,
    [level] = preset.controls
  own.resolution = { mode: 'native', scale: 0.8 }
  own.preset = 'smooth'
  own.set('viewDistance', 'fine')
  panel.tick()
  assert.deepEqual([scale.value, level.value], ['custom', 'custom'])
  for (const select of [scale, level])
    assert.deepEqual(optionsOf(select).at(-1), ['custom', 'Custom', true])
  own.resolution = { mode: 'fast', dynamic: true }
  panel.tick()
  assert.equal(scale.value, 'custom', 'a dynamic mode below native is none of the choices')
  own.resolution = { mode: 'fast' }
  own.set('viewDistance', 'preset')
  panel.tick()
  assert.deepEqual([scale.value, level.value], ['fast', 'smooth'])
  assert.equal(optionsOf(scale).length, 6, 'Custom gone')
  panel.stop()
})

test("a render scale the page leaves to the frame budget ('auto') shows the greyed Custom, never Auto", (t) => {
  const { panel, resolution } = withQuality(t, 'auto')
  const [scale] = resolution.controls
  assert.equal(scale.value, 'custom', "Auto is the engine's own fixed resolution")
  choose(scale, 'auto')
  assert.equal(scale.value, 'auto', "the page's scale cleared")
  panel.stop()
})

test('a preset chosen over groups the page set is named in the greyed Custom', (t) => {
  const { panel, own, preset } = withQuality(t)
  const [level] = preset.controls
  own.set('viewDistance', 'fine')
  choose(level, 'smooth')
  panel.tick()
  assert.equal(own.preset, 'custom', 'the page keeps its own level under the preset')
  assert.equal(level.value, 'custom')
  assert.deepEqual(optionsOf(level).at(-1), ['custom', 'Custom · Smooth', true])
  panel.stop()
})

test('a tick writes the choice alone: each list is made once', (t) => {
  const { panel, resolution, preset } = withQuality(t)
  const options = () => [resolution, preset].map(({ controls }) => controls[0].children[1])
  const before = options()
  panel.tick()
  panel.tick()
  assert.ok(
    options().every((option, i) => option === before[i]),
    'the same options, never made again',
  )
  panel.stop()
})
