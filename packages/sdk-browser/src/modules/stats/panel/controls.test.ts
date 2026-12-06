// The panel's controls drawn on a document in Node: one form under the summary, every row a
// summary line's (label left, control right) always laid out, its label column as wide as the
// longest label, one that does not apply greyed with a dash, the switches on by aria-pressed, the
// actions three buttons of an icon and a word, the instruments' state `ok` while it has nothing to
// say, the Details button last; the role choice in the details window's Why tab; each changes
// what the instruments are asked.
import test from 'node:test'
import assert from 'node:assert/strict'
import { opening, whyImage, whyWindow } from '../stats.fixture.ts'
import { choose, greyed, mounted, optionElements, optionsOf } from './mounted.fixture.ts'
import { maxOf } from '../../../../../math/src/sequence/lists.ts'

test('the controls are one form under the summary: each a row as a summary line reads, its label left, its control right; a thin line between the groups', (t) => {
  const panel = mounted(t, false)
  const groups = panel.byClass('t3s-group')
  const [summary] = panel.byClass('t3s-sum')
  const fixed = summary.parent!
  assert.equal(fixed.className, 't3s-fixed', 'in the fixed block, whatever the tab')
  assert.deepEqual(
    groups.map((group) => fixed.children.indexOf(group) - fixed.children.indexOf(summary)),
    [1, 2, 3, 4],
    'right under the summary, one group after the other',
  )
  const labels = groups.map((group) =>
    panel
      .byClass('t3s-field', group)
      .filter((line) => !line.hidden)
      .map((line) => line.children[0].textContent),
  )
  assert.deepEqual(labels, [
    ['View', 'Freeze culling', 'Resolution', 'Quality'],
    [
      ...['Lights', 'Shadows', 'Bounced light', 'Surface atlas', 'Reflections', 'Cube captures'],
      ...['Temporal antialiasing', 'Ambient occlusion', 'Volumetric fog', 'Atmosphere and clouds'],
      ...['Light shafts', 'Bloom', 'Motion blur', 'Depth of field', 'Local exposure'],
      ...['Traced translucency', 'Subsurface scattering'],
    ],
    ['GPU timed', 'Measure the still pose', 'World'],
    ['Actions', 'Capture', 'Series', 'Instruments'],
  ])
  const [open] = panel.byClass('t3s-open')
  assert.equal(fixed.lastElementChild, open, 'the Details button last of the form')
  assert.equal(open.textContent, 'Details \u2197')
  assert.equal(open.getAttribute('aria-haspopup'), 'dialog')
  assert.ok(greyed(panel.field('World')), 'a page of one world: the row greyed, never removed')
  for (const line of panel.byClass('t3s-field')) {
    assert.ok(line.className.split(' ').includes('t3s-line'), "the summary line's own pattern")
    assert.equal(line.children.length, 2, 'a label, then the value')
    assert.ok(line.title, 'its hint on the row')
  }
  panel.stop()
})

test('every row reads one label column, as wide as the longest label: none wraps', (t) => {
  const panel = mounted(t, false)
  panel.tick(1000)
  const [frame] = panel.byClass('t3s-frame')
  const width = Number(/^(\d+)ch$/.exec(String(frame.style['--label-w']))?.[1])
  const labels = panel.byClass('t3s-line').map((line) => line.children[0].textContent)
  assert.ok(labels.includes('Measure the still pose'))
  assert.equal(width, maxOf(labels.map((label) => label.length)))
  panel.stop()
})

test('the GPU sampling says its choices short beside its label, and the header says it whole', async (t) => {
  const panel = mounted(t, false)
  const [every] = panel.field('GPU timed').controls
  assert.deepEqual(optionsOf(every), [
    ['auto', 'Auto', false],
    ['1', 'every image', false],
    ['3', '1 in 3', false],
    ['12', '1 in 12', false],
  ])
  assert.equal(every.value, 'auto', "none chosen: the panel's own")
  assert.match(optionElements(every)[0].title, /^Now 1 in 12: the panel's own sampling/)
  assert.match(every.title, /1 in 12 by default/)
  choose(every, '3')
  await opening()
  panel.tick(1000)
  assert.equal(panel.byClass('t3s-tag')[2].textContent, 'GPU timed 1 in 3')
  panel.stop()
})

test("the sampling shows the cadence in force: the panel's own times every image while the details are open; 1 in 12 chosen holds, the report says both", async (t) => {
  const panel = mounted(t, false)
  await opening()
  const [every] = panel.field('GPU timed').controls
  panel.openDetails()
  await opening()
  assert.deepEqual([every.value, optionsOf(every)[0]], ['auto', ['auto', 'Auto', false]])
  assert.match(
    optionElements(every)[0].title,
    /^Now every image:/,
    'its title the cadence in force',
  )
  assert.deepEqual(panel.opened.time.at(-1), { every: 1 })
  choose(every, '12')
  await opening()
  assert.deepEqual(
    panel.opened.time.at(-1),
    { every: 12 },
    'chosen: the details do not override it',
  )
  assert.equal(every.value, '12')
  const { asked, timed } = panel.instruments!.report
  assert.deepEqual([asked.every, timed], [12, { every: 12 }], 'what was asked, what is in force')
  choose(every, 'auto')
  assert.deepEqual(panel.instruments!.report.timed, { every: 1 })
  panel.stop()
})

test("opening and closing the details keeps the header's figures; the time reader opens again only when what it reads with changes", async (t) => {
  const panel = mounted(t, false)
  await opening()
  panel.tick(1000)
  const [rate] = panel.byClass('t3s-big')
  assert.equal(rate.textContent, '60')
  panel.openDetails()
  assert.equal(rate.textContent, '60', 'opened again with every image timed: no dash meanwhile')
  panel.byClass('t3x-close')[0].dispatch('click')
  assert.equal(rate.textContent, '60')
  choose(panel.field('GPU timed').controls[0], '3')
  await opening()
  const closed = panel.counted.timeClosed
  panel.openDetails()
  panel.byClass('t3x-close')[0].dispatch('click')
  assert.equal(panel.counted.timeClosed, closed, '1 in 3 chosen: the reader stays as it is')
  panel.stop()
})

test('a switch says it is on by aria-pressed alone, named by its row, its hint its title', (t) => {
  const panel = mounted(t, false)
  const [still] = panel.field('Measure the still pose').controls
  assert.deepEqual(
    [still.className, still.textContent, still.getAttribute('aria-label')],
    ['t3s-switch', '', 'Measure the still pose'],
  )
  assert.match(still.title, /^While on, every image the view would hold is drawn again/)
  assert.equal(still.getAttribute('aria-pressed'), 'false')
  still.dispatch('click')
  assert.equal(still.getAttribute('aria-pressed'), 'true')
  panel.stop()
})

test('the actions are one row of three buttons, each an icon and its word, hinted; the pause offers to resume while paused', (t) => {
  const panel = mounted(t, false)
  const actions = panel.field('Actions').controls
  assert.deepEqual(
    actions.map((one) => [one.textContent, one.getAttribute('aria-label')]),
    [
      ['\u23F8\uFE0E Pause', 'Pause'],
      ['\u21BA Reset', 'Reset'],
      ['\u2913 JSON', 'JSON'],
    ],
  )
  assert.match(actions[1].title, /^Forgets the images and counts read so far/)
  actions[0].dispatch('click')
  assert.deepEqual(
    [actions[0].textContent, actions[0].getAttribute('aria-pressed')],
    ['\u25B6\uFE0E Resume', 'true'],
  )
  assert.match(actions[0].title, /^The figures shown follow the instruments again/)
  actions[0].dispatch('click')
  assert.equal(actions[0].textContent, '\u23F8\uFE0E Pause')
  panel.stop()
})

test("the instruments' state stays laid out in its row while both read: ok, nothing else to say", async (t) => {
  const panel = mounted(t, false)
  await opening()
  panel.tick(1000)
  const [state] = panel.field('Instruments').controls
  assert.deepEqual(panel.instruments!.report.readers, { why: 'reading', time: 'reading' })
  assert.equal(state.hidden, false, 'never hidden')
  assert.deepEqual([state.textContent, state.className], ['ok', 't3s-state'])
  assert.equal(state.getAttribute('title'), 'Both instruments read the world.')
  panel.stop()
})

test("the role choice stands in the details window's Why tab, greyed with one role to choose, each role in the panel's words", async (t) => {
  const panel = mounted(t, false)
  const counted = () =>
    panel.byClass('t3s-field').filter((line) => line.children[0].textContent === 'View counted')
  assert.deepEqual(counted(), [], 'not in the panel: the Why tab is made when it opens')
  panel.tab('Why').dispatch('click')
  await opening()
  const row = panel.field('View counted')
  const [role] = row.controls
  assert.ok(greyed(row), 'one role read, the main view: nothing to choose, greyed')
  panel.windows.why = whyWindow([whyImage(4)])
  panel.tick(1000)
  assert.equal(greyed(row), false)
  assert.deepEqual(optionsOf(role), [
    ['main', 'main view', false],
    ['planarReflection', 'planar reflection', false],
  ])
  assert.equal(counted().length, 1, 'one row, in the Why pane')
  panel.stop()
})

test('a control changes what the instruments are asked, and the header says it', async (t) => {
  const panel = mounted(t, false)
  panel.windows.why = whyWindow([whyImage(4)])
  panel.tab('Why').dispatch('click')
  await opening()
  panel.tick(1000)
  const [every] = panel.field('GPU timed').controls
  const [role] = panel.field('View counted').controls
  const control = (label: string) => panel.field(label).controls[0]
  control('Measure the still pose').dispatch('click')
  choose(every, '3')
  await opening()
  assert.deepEqual(panel.opened.time.at(-1), { every: 3, drawStill: true })
  assert.equal(control('Measure the still pose').getAttribute('aria-pressed'), 'true')
  assert.equal(panel.byClass('t3s-tag')[2].textContent, 'still measured · GPU timed 1 in 3')
  assert.deepEqual(
    optionsOf(role).map(([value]) => value),
    ['main', 'planarReflection'],
    'the roles read',
  )
  choose(role, 'planarReflection')
  assert.equal(role.value, 'planarReflection')
  const closed = panel.counted.whyClosed
  panel.field('Actions').controls[1].dispatch('click')
  assert.equal(
    panel.counted.whyClosed,
    closed + 1,
    'the window starts again: its reader opens anew',
  )
  panel.stop()
})

test("a tick that throws says its message on the controls' line, and the clock ticks on", async (t) => {
  const panel = mounted(t, false)
  panel.tab('Why').dispatch('click')
  await opening()
  t.mock.method(console, 'error', () => {})
  panel.windows.why = {
    get counts(): never {
      throw new Error('broken window')
    },
  } as never
  panel.tick(1000)
  panel.windows.why = whyWindow([whyImage(4)])
  panel.tick(250)
  const [state] = panel.byClass('t3s-state')
  assert.deepEqual(
    [state.textContent, state.className],
    ['faulted: broken window', 't3s-state t3s-warn'],
  )
  assert.equal(state.hidden, false)
  panel.stop()
})
