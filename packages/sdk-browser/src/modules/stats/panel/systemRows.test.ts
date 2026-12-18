// The panel's group of the engine's systems, drawn on a document in Node: each switch turns its
// system off at the page's priority — its module's word, its level or its setting — and, turned
// back on, clears what it wrote (a real world's page words: `systemSwitch.test.ts`); a world that
// lacks a system's switch greys its row, and so does one whose system it is drawn by is off; beside
// each, the GPU time the engine's timer by stage gave its stages and its passes, a dash while it
// gave none.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { StatsReport, StatsRow } from '../../../../../sdk-core/src/modules/stats/report.ts'
import { greyed, mounted } from './mounted.fixture.ts'
import { installDocument } from './dom.fixture.ts'
import { panelWords } from './panelWords.ts'
import { buildSystemRows, renderSystemRows } from './systemRows.ts'
import { systemCost } from './systems.ts'
import { systemNamed } from './systems.fixture.ts'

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

/** A GPU section of the timer: the light lists; the shadows' maps and the atlas's suns traced
 *  through the fields; the surface atlas; the reflections' trace and the depth pyramid they share;
 *  a bloom's two passes and the local exposure's, which drew nothing; the air, its sky, and the
 *  height fog drawn where the air is not shown. */
function timed(): StatsReport {
  const pass = (key: string, value: number | null): StatsRow => ({
    ...{ key, raw: true, value, max: value, unit: 'ms', share: null },
  })
  const stage = (key: string, value: number, ...children: StatsRow[]): StatsRow => ({
    ...{ key, value, max: value, unit: 'ms', share: 0.1, children },
  })
  const rows: StatsRow[] = [
    stage('gpu.lightLists', 0.125),
    stage(
      'gpu.shadows',
      1.5,
      pass('pagedShadow.render.cull', 1),
      pass('pagedShadow.projection', 0.25),
      pass('Trillion3D sun field shadow', 0.25),
    ),
    stage('gpu.surfaceAtlas', 0.5),
    stage(
      'gpu.reflections',
      0.75,
      pass('Trillion3D reflection trace', 0.5),
      pass('Trillion3D reflections', 0.25),
    ),
    stage(
      'gpu.effects',
      0.9,
      pass('Trillion3D bloom', 0.5),
      pass('Trillion3D bloom setup', 0.25),
      pass('Trillion3D local exposure', null),
    ),
    stage(
      'gpu.sky',
      1,
      pass('Trillion3D air', 0.5),
      pass('Trillion3D sky', 0.25),
      pass('Trillion3D height fog', 0.25),
    ),
  ]
  return { sections: [{ id: 'gpu', total: 10, unit: 'ms', rows }] } as unknown as StatsReport
}

test("the cost is the timer's: a system's whole stages and its passes; none while unmeasured", () => {
  const report = timed()
  assert.equal(systemCost(systemNamed('lights'), report), 1.375, 'its lists, then its shadow maps')
  assert.equal(
    systemCost(systemNamed('shadows'), report),
    1.25,
    "the maps alone, not the atlas's suns",
  )
  assert.equal(
    systemCost(systemNamed('surfaceAtlas'), report),
    0.75,
    "its stage, and its suns' shadow",
  )
  assert.equal(
    systemCost(systemNamed('reflections'), report),
    0.5,
    'its trace, not the depth pyramid',
  )
  assert.equal(systemCost(systemNamed('bloom'), report), 0.75)
  assert.equal(systemCost(systemNamed('localExposure'), report), null, 'its pass drew nothing')
  assert.equal(systemCost(systemNamed('bounce'), report), null, 'its stage was not timed')
  assert.equal(
    systemCost(systemNamed('atmosphere'), report),
    0.75,
    'the air and its sky, never the height fog, which runs while the air is not shown',
  )
  assert.equal(systemCost(systemNamed('shadows'), null), null, 'no report')
  const off = { sections: [] } as unknown as StatsReport
  assert.equal(systemCost(systemNamed('shadows'), off), null, 'the timer off')
})

test('each row shows its cost beside its switch, a dash where the timer gave none', (t) => {
  const page = installDocument()
  t.after(page.restore)
  const rows = buildSystemRows(panelWords(undefined))
  renderSystemRows(rows, {}, timed())
  const cost = (id: string) => rows.rows.find((row) => row.system.id === id)!.cost.textContent
  assert.deepEqual(['shadows', 'bloom', 'localExposure'].map(cost), ['1.25 ms', '0.75 ms', '—'])
})

test("a refresh reads each module's state once, whatever rows ask it", (t) => {
  const page = installDocument()
  t.after(page.restore)
  const rows = buildSystemRows(panelWords(undefined))
  const modules = modulesOf()
  const reads = new Map<string, number>()
  const state = modules.state
  modules.state = (name) => (reads.set(name, (reads.get(name) ?? 0) + 1), state(name))
  renderSystemRows(rows, { modules } as never, null)
  assert.ok(reads.size > 1, 'the modules read')
  for (const [name, count] of reads) assert.equal(count, 1, name)
})

test('the light shafts are greyed while the lights are off: no light draws a shaft', (t) => {
  const panel = mounted(t, false)
  familyOf(panel.world, 'simpleLight', { directLights: true })
  familyOf(panel.world, 'skyQuality', { lightShafts: true })
  panel.tick()
  assert.ok(!greyed(systemRow(panel, 'Light shafts')), 'the lights on: its switch')
  systemRow(panel, 'Lights').button.dispatch('click')
  panel.tick()
  assert.ok(greyed(systemRow(panel, 'Light shafts')), 'the lights off: greyed')
})

test("the panel's close gives back the page's words its switches hold", (t) => {
  const panel = mounted(t, false)
  const modules = modulesOf()
  Object.assign(panel.world, { modules })
  panel.tick()
  systemRow(panel, 'Shadows').button.dispatch('click')
  panel.stop()
  assert.deepEqual(modules.writes, [
    ['set', 'shadows', false],
    ['clear', 'shadows'],
  ])
})
