// The page's panel, headless: its settings at their declared start, and a control pressed by its
// name as a person presses it in the site's panel — a button runs the page's function, a setting
// takes its value and tells the page its key; what the panel cannot take is refused by name.
import test from 'node:test'
import assert from 'node:assert/strict'
import { controls, pressControl } from './controls.ts'
import { freshPanels } from './controls.fixture.ts'

test('the settings start at their declared value, and onChange runs once with no key', (t) => {
  freshPanels(t)
  const told: unknown[][] = []
  const values = controls(
    {
      speed: [1, 80, 4, 1],
      tint: '#AABBCC',
      help: 'a line',
      on: true,
      blow: ['bump', 'legSweep'],
      go: () => {},
    },
    (live, key) => void told.push([{ ...live }, key]),
  )
  assert.deepEqual(values, { speed: 4, tint: '#aabbcc', on: true, blow: 'bump' })
  assert.deepEqual(told, [[values, undefined]])
})

test('a button pressed by its name runs the page’s own function, at once', (t) => {
  freshPanels(t)
  const ran: string[] = []
  controls({ forwardRun: () => ran.push('forwardRun'), home: () => ran.push('home') })
  pressControl('forwardRun')
  pressControl('home')
  assert.deepEqual(ran, ['forwardRun', 'home'])
})

test('a setting pressed takes its value and tells onChange its key, as the site’s panel does', (t) => {
  freshPanels(t)
  const told: [unknown, unknown][] = []
  const values = controls(
    { blow: ['bump', 'legSweep'], felt: [0, 4, 1, 0.1], sweep: true, tint: '#000000' },
    (live, key) => void told.push([key, key === undefined ? null : live[key]]),
  )
  pressControl('blow', 'legSweep')
  pressControl('felt', 2.5)
  pressControl('sweep', false)
  pressControl('tint', '#FF8800')
  assert.deepEqual(values, { blow: 'legSweep', felt: 2.5, sweep: false, tint: '#ff8800' })
  assert.deepEqual(told.slice(1), [
    ['blow', 'legSweep'],
    ['felt', 2.5],
    ['sweep', false],
    ['tint', '#ff8800'],
  ])
})

test('the last panel declaring a name is the one pressed', (t) => {
  freshPanels(t)
  const ran: number[] = []
  controls({ reset: () => ran.push(1) })
  controls({ reset: () => ran.push(2) })
  pressControl('reset')
  assert.deepEqual(ran, [2])
})

test('a control no panel declares, or a value the control cannot take, is refused by name', (t) => {
  freshPanels(t)
  controls({
    push: () => {},
    shove: [0.5, 3, 1, 0.1],
    slide: true,
    blow: ['bump', 'legSweep'],
    tint: '#000000',
    help: 'a line',
  })
  const refused = (name: string, value: unknown, why: RegExp) =>
    assert.throws(() => pressControl(name, value as never), {
      message: new RegExp(`^BENCH_CONTROL: ${why.source}`),
    })
  refused('jump', undefined, /the page declares no control jump; it declares push, shove/)
  refused('push', 1, /push is a button: it takes no value/)
  refused('shove', undefined, /shove is a setting: it is given a value/)
  refused('shove', 4, /shove is a slider from 0.5 to 3/)
  refused('shove', '1', /shove is a slider/)
  refused('slide', 'yes', /slide is a toggle/)
  refused('blow', 'kick', /blow is a choice of bump, legSweep/)
  refused('tint', 'red', /tint is a colour/)
  refused('help', 'x', /help is a line of help/)
})

test('panels emptied twice by one test are given back as the test found them', async (t) => {
  const page = globalThis as { benchControls?: unknown }
  const found = page.benchControls
  const mark = {}
  page.benchControls = mark
  t.after(() => (page.benchControls = found))
  await t.test('empties them twice', (inner) => {
    freshPanels(inner)
    freshPanels(inner)
    assert.equal(page.benchControls, undefined)
  })
  assert.equal(page.benchControls, mark)
})
