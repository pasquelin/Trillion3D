// The panel's group of the engine's systems, drawn on a document in Node: each switch turns its
// system off at the page's priority — its module's word, its effect part, its level or its setting —
// and, turned back on, clears what it wrote, so the other sources and the preset decide again; a
// world that lacks a system's switch greys its row; beside each, the GPU time the engine's timer by
// stage gave its stage or its passes, a dash while it gave none.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { StatsReport, StatsRow } from '../../../../../sdk-core/src/modules/stats/report.ts'
import { greyed, mounted } from './mounted.fixture.ts'
import { installDocument } from './dom.fixture.ts'
import { panelWords } from './panelWords.ts'
import { buildSystemRows, renderSystemRows } from './systemRows.ts'
import { PANEL_SYSTEMS, systemCost } from './systems.ts'

/** A world's modules as `world.modules` holds them, each word the page wrote kept, every write
 *  recorded. */
function modulesOf() {
  const words = new Map<string, unknown>()
  const writes: unknown[][] = []
  return {
    writes,
    set(name: string, value: unknown) {
      writes.push(['set', name, value])
      words.set(name, value)
    },
    clear(name: string) {
      writes.push(['clear', name])
      words.delete(name)
    },
    state(name: string) {
      const word = words.get(name)
      const parts = typeof word === 'object' ? (word as Record<string, unknown>) : {}
      return { enabled: word !== false, parts }
    },
  }
}

/** A family of settings as `world.<member>` holds it: read, its values over the page's; written, the
 *  page's values, `null` clearing one; every write recorded. */
function familyOf(world: object, member: string, values: Record<string, unknown>) {
  const writes: unknown[] = []
  const page: Record<string, unknown> = {}
  Object.defineProperty(world, member, {
    configurable: true,
    get: () => ({ ...values, ...page }),
    set(written: Record<string, unknown>) {
      writes.push(written)
      for (const [field, value] of Object.entries(written))
        if (value === null) delete page[field]
        else page[field] = value
    },
  })
  return writes
}

/** The group of the systems on `panel`: each row by its label, its switch and its GPU time. */
const systemRow = (panel: ReturnType<typeof mounted>, label: string) => {
  const row = panel.field(label)
  return { ...row, button: row.controls[0], cost: row.controls[1] }
}

const pressed = (button: { getAttribute(name: string): string | null }) =>
  button.getAttribute('aria-pressed')

test('a module switched off writes its page word false; back on, the word is cleared', (t) => {
  const panel = mounted(t, false)
  const modules = modulesOf()
  Object.assign(panel.world, { modules })
  panel.tick()
  const shadows = systemRow(panel, 'Shadows')
  assert.equal(pressed(shadows.button), 'true')
  shadows.button.dispatch('click')
  panel.tick()
  assert.deepEqual(modules.writes, [['set', 'shadows', false]])
  assert.equal(pressed(shadows.button), 'false')
  shadows.button.dispatch('click')
  assert.deepEqual(modules.writes.at(-1), ['clear', 'shadows'])
})

test("the effects' parts share the module's one word: each part off named in it, cleared once none is", (t) => {
  const panel = mounted(t, false)
  const modules = modulesOf()
  Object.assign(panel.world, { modules })
  panel.tick()
  systemRow(panel, 'Bloom').button.dispatch('click')
  systemRow(panel, 'Motion blur').button.dispatch('click')
  systemRow(panel, 'Bloom').button.dispatch('click')
  systemRow(panel, 'Motion blur').button.dispatch('click')
  assert.deepEqual(modules.writes, [
    ['set', 'effects', { bloom: false }],
    ['set', 'effects', { bloom: false, motionBlur: false }],
    ['set', 'effects', { motionBlur: false }],
    ['clear', 'effects'],
  ])
})

test("a setting switched off writes its off value at the page's priority; back on, it is cleared", (t) => {
  const panel = mounted(t, false)
  const lights = familyOf(panel.world, 'simpleLight', { directLights: true })
  const sky = familyOf(panel.world, 'skyQuality', { atmosphereOn: true, cloudsOn: true })
  let level: string | null = 'high'
  Object.defineProperty(panel.world, 'temporalAntialiasing', {
    get: () => level ?? 'high',
    set: (next: string | null) => void (level = next),
  })
  panel.tick()
  for (const label of ['Lights', 'Atmosphere and clouds', 'Temporal antialiasing'])
    for (let click = 0; click < 2; click++) {
      systemRow(panel, label).button.dispatch('click')
      panel.tick()
    }
  assert.deepEqual(lights, [{ directLights: false }, { directLights: null }])
  assert.deepEqual(sky, [
    { atmosphereOn: false, cloudsOn: false },
    { atmosphereOn: null, cloudsOn: null },
  ])
  assert.equal(level, null, "the level given back to the preset after 'off'")
})

test('a world without a system’s switch greys its row', (t) => {
  const panel = mounted(t, false)
  panel.tick()
  const row = systemRow(panel, 'Shadows')
  assert.ok(greyed(row))
  assert.ok(greyed(systemRow(panel, 'Surface atlas')))
})

/** A GPU section of the timer: the stage `shadows`, and the stage `effects` holding a bloom's two
 *  passes and the local exposure's. */
function timed(): StatsReport {
  const pass = (key: string, value: number | null): StatsRow => ({
    ...{ key, raw: true, value, max: value, unit: 'ms', share: null },
  })
  const rows: StatsRow[] = [
    { key: 'gpu.shadows', value: 1.25, max: 2, unit: 'ms', share: 0.1 },
    {
      ...{ key: 'gpu.effects', value: 0.9, max: 1, unit: 'ms', share: 0.1 },
      children: [
        pass('Trillion3D bloom', 0.5),
        pass('Trillion3D bloom setup', 0.25),
        pass('Trillion3D local exposure', null),
      ],
    },
  ]
  return { sections: [{ id: 'gpu', total: 10, unit: 'ms', rows }] } as unknown as StatsReport
}

const system = (id: string) => PANEL_SYSTEMS.find((one) => one.id === id)!

test("the cost is the timer's: a stage's own row, or the sum of a system's passes; none while unmeasured", () => {
  const report = timed()
  assert.equal(systemCost(system('shadows'), report), 1.25)
  assert.equal(systemCost(system('bloom'), report), 0.75)
  assert.equal(systemCost(system('localExposure'), report), null, 'its pass drew nothing')
  assert.equal(systemCost(system('bounce'), report), null, 'its stage was not timed')
  assert.equal(systemCost(system('shadows'), null), null, 'no report')
  const off = { sections: [] } as unknown as StatsReport
  assert.equal(systemCost(system('shadows'), off), null, 'the timer off')
})

test('each row shows its cost beside its switch, a dash where the timer gave none', (t) => {
  const page = installDocument()
  t.after(page.restore)
  const rows = buildSystemRows(panelWords(undefined))
  renderSystemRows(rows, {}, timed())
  const cost = (id: string) => rows.rows.find((row) => row.system.id === id)!.cost.textContent
  assert.deepEqual(['shadows', 'bloom', 'localExposure'].map(cost), ['1.25 ms', '0.75 ms', '—'])
})
