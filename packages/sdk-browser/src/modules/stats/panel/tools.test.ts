// The panel's own controls drawn on a document in Node: the view mode and the cut's freeze of the
// world read, whatever tab is open, each a row of the panel's form that never comes or goes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DIAGNOSTICS } from '../../../../../sdk-core/src/diagnostic/views.ts'
import { opening } from '../stats.fixture.ts'
import { choose, greyed, listOf, mounted, optionElements, optionsOf } from './mounted.fixture.ts'
import { viewGroupOf } from './tools.ts'

/** The panel's own controls: their group, the view's row and choice, the freeze's. */
const toolsOf = (panel: ReturnType<typeof mounted>) => {
  const view = panel.field('View'),
    freeze = panel.field('Freeze culling')
  return {
    box: view.line.parent!,
    view: view.controls[0],
    viewRow: view,
    freezeRow: freeze,
    freeze: freeze.controls[0],
  }
}

test("the view lists the world's modes, the render first, a mode the engine does not draw greyed in the panel's words", (t) => {
  const panel = mounted(t, false)
  const { view } = toolsOf(panel)
  assert.equal(view.value, 'beauty')
  assert.deepEqual(optionsOf(view), [
    ['beauty', 'Render', false],
    ['visibility', 'pages seen', false],
    ['xray', 'x-ray', false],
    ['overdraw', 'overdraw — not drawn here', true],
  ])
  assert.equal(
    optionElements(view)[3].title,
    'This engine build does not draw this view yet. How many times each pixel is drawn.',
    "the panel's word, then what the mode would show",
  )
  assert.equal(view.title, 'The normal image.', "what the mode shows is the choice's title")
  ;(panel.world.diagnostic as { modes: readonly string[] }).modes = ['beauty', 'lod']
  panel.tick()
  assert.equal(optionsOf(view).length, 4, 'a tick reads no list the world already gave')
  view.dispatch('pointerdown')
  assert.deepEqual(
    optionsOf(view).map(([mode]) => mode),
    ['beauty', 'lod'],
    'opening the list reads it again',
  )
  panel.stop()
})

test('the list is read again when the viewer reaches it from the keyboard', (t) => {
  const panel = mounted(t, false)
  const { view } = toolsOf(panel)
  ;(panel.world.diagnostic as { modes: readonly string[] }).modes = ['beauty', 'lod', 'materials']
  view.dispatch('focus')
  assert.deepEqual(
    optionsOf(view).map(([mode]) => mode),
    ['beauty', 'lod', 'materials'],
  )
  panel.stop()
})

test("the view lists its modes in groups: the render first on its own, then each group the world offers a mode of, in the panel's order and words, any mode none holds under Other", (t) => {
  const panel = mounted(t, false)
  const { view } = toolsOf(panel)
  ;(panel.world.diagnostic as { modes: readonly string[] }).modes = [
    'beauty',
    'taa-input',
    'lighting',
    'xray',
    'a-view-to-come',
    'materials',
    'visibility',
    'virtual-shadow-map-ray-count',
    'frame-difference',
  ]
  view.dispatch('pointerdown')
  assert.deepEqual(listOf(view), [
    'beauty',
    ['Geometry', ['xray', 'visibility']],
    ['Materials', ['materials']],
    ['Lighting', ['lighting']],
    ['Temporal antialiasing', ['taa-input', 'frame-difference']],
    ['Shadow maps', ['virtual-shadow-map-ray-count']],
    ['Other', ['a-view-to-come']],
  ])
  assert.match(view.children[1].title, /^What the cut drew/, "a group's hint is its title")
  panel.stop()
})

test('every view mode is listed under the group the engine declares beside it; one it does not declare under Other', () => {
  for (const [mode, { group }] of Object.entries(DIAGNOSTICS))
    assert.equal(viewGroupOf(mode), group, mode)
  assert.equal(viewGroupOf('a-view-to-come'), 'other')
})

test('a tick writes the view chosen alone: the grouped list is made once for the modes read, again when they change', (t) => {
  const panel = mounted(t, false)
  const { view } = toolsOf(panel)
  const entry = DIAGNOSTICS.visibility
  let looked = 0
  const watch = (read: PropertyDescriptor) =>
    Object.defineProperty(DIAGNOSTICS, 'visibility', {
      configurable: true,
      enumerable: true,
      ...read,
    })
  watch({ get: () => (looked++, entry) })
  t.after(() => watch({ value: entry, writable: true }))
  panel.tick()
  panel.tick()
  view.dispatch('pointerdown')
  assert.equal(looked, 0, 'the same modes: no mode looked up again')
  ;(panel.world.diagnostic as { modes: readonly string[] }).modes = ['beauty', 'visibility', 'lod']
  view.dispatch('pointerdown')
  assert.ok(looked > 0, 'other modes: the list made again')
  assert.deepEqual(
    optionsOf(view).map(([mode]) => mode),
    ['beauty', 'visibility', 'lod'],
  )
  panel.stop()
})

test('a mode chosen is written to the world, which draws again; one it refuses is greyed', (t) => {
  const panel = mounted(t, false)
  const { view } = toolsOf(panel)
  choose(view, 'visibility')
  assert.deepEqual(
    [panel.view.mode, panel.view.invalidated, view.value],
    ['visibility', 1, 'visibility'],
  )
  assert.equal(
    view.title,
    'Green: every page drawn this frame.',
    "what the mode shows (its words), the choice's title: no line under it comes or goes",
  )
  choose(view, 'xray')
  assert.equal(panel.view.mode, 'visibility', 'the world kept the mode it had')
  assert.equal(view.value, 'visibility', 'and the control says so')
  assert.deepEqual(optionsOf(view)[2], ['xray', 'x-ray — refused by this world', true])
  panel.stop()
})

test('the view and the freeze stand in the panel whatever the details window shows, and the freeze toggles', async (t) => {
  const panel = mounted(t, false)
  panel.tab('Why').dispatch('click')
  await opening()
  const { box, freeze } = toolsOf(panel)
  assert.equal(box.parent?.className, 't3s-fixed', 'in the panel, out of the details window')
  freeze.dispatch('click')
  assert.deepEqual([panel.view.freeze, freeze.getAttribute('aria-pressed')], [true, 'true'])
  freeze.dispatch('click')
  assert.equal(panel.view.freeze, false)
  panel.stop()
})

test('the freeze is a switch named by its row: no text, on by aria-pressed, its hint its title', (t) => {
  const panel = mounted(t, false)
  const { freeze } = toolsOf(panel)
  assert.deepEqual(
    [freeze.className, freeze.textContent, freeze.getAttribute('aria-label')],
    ['t3s-switch', '', 'Freeze culling'],
  )
  assert.match(freeze.title, /^Holds the cut/)
  assert.equal(freeze.getAttribute('aria-pressed'), 'false')
  panel.stop()
})

test('a row the world lacks stays laid out, greyed with a dash, its control disabled; never hidden', (t) => {
  const panel = mounted(t, false)
  const { box, view, viewRow, freezeRow } = toolsOf(panel)
  const diagnostic = panel.world.diagnostic as { modes: readonly string[]; freeze?: boolean }
  assert.deepEqual([greyed(viewRow), greyed(freezeRow)], [false, false])
  delete diagnostic.freeze
  panel.tick()
  assert.deepEqual([greyed(viewRow), greyed(freezeRow)], [false, true])
  diagnostic.modes = []
  view.dispatch('pointerdown')
  assert.ok(greyed(viewRow), 'no mode to choose')
  assert.deepEqual(
    [viewRow.line.hidden, freezeRow.line.hidden, box.hidden],
    [false, false, false],
    'every row and the group stay',
  )
  diagnostic.freeze = false
  diagnostic.modes = ['beauty', 'xray']
  view.dispatch('pointerdown')
  assert.deepEqual([greyed(viewRow), greyed(freezeRow)], [false, false], 'given back')
  assert.deepEqual([view.disabled, view.hidden], [false, false])
  panel.stop()
})
