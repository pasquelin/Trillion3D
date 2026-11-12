// A setting written at a still view is drawn (`followSettings`, `gateState.ts`): every setting of every family the rule table holds
// (`SETTING_FAMILIES`), read from the table — a family or a setting added tomorrow is in this test —, written through the writer a
// session's setter is (`settingWriter`) into a tracked context, draws the view again at its next frame entry, every view's, and the
// view then rests; written with the value it holds, it draws nothing; written in another world's context, nothing either.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import {
  settingFits,
  settingWriter,
  trackSettings,
  type SettingRule,
} from '../../../../sdk-core/src/contracts/settingRules.ts'
import { SETTING_FAMILIES } from '../../../../sdk-core/src/runtime/settingFamilies.ts'
import { createFrameGateCore } from './gateCore.ts'
import { creeRig } from '../../../../../tests/kit/device/cameraRig.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { createWhyRecord, type WhyRecord } from '../../diagnostic/why/record.ts'
import { openWhy } from '../../diagnostic/why/window.ts'

/** A value `rule` takes that is not its default. */
function another(rule: SettingRule): unknown {
  if (rule.kind === 'flag') return !rule.default
  if (rule.kind === 'choice') return rule.choices.find((name) => name !== rule.default)
  if (rule.kind === 'text') return `${rule.default}+`
  if (rule.kind === 'vector') return undefined
  const { range } = rule
  return [rule.default + 1, rule.default - 1, range[0], range[1], (range[0] + range[1]) / 2].find(
    (value) => value !== rule.default && settingFits(rule, value),
  )
}

/** A still view's frames on a gate: each its entry, then its keep, held once two of them match. */
function stillView(context: object, why?: WhyRecord) {
  const gate = createFrameGateCore(1, why),
    { camera } = creeRig(),
    source = new Object3D()
  const image = (read = context) => {
    const held = gate.enterFrame(read as never, camera, [800, 600], source, [])
    gate.keep()
    return held
  }
  /** Frames until the view holds again: how many were drawn, at most `within`. */
  const rest = (within = 4) => {
    let drawn = 0
    while (drawn < within && !image()) drawn++
    return drawn
  }
  return { gate, image, rest }
}

test('every setting of every family, written at a still view, draws it again once and then it rests; written with the value it holds, nothing', () => {
  const context = trackSettings({}) as Record<string, unknown>
  const view = stillView(context)
  const opened = view.gate.revisions.resources
  assert.ok(view.rest() < 4, 'the view rests before any write')
  assert.equal(view.gate.revisions.resources, opened, 'the first reading draws nothing again')
  let written = 0
  // The context is flat: a field two families held would be written twice, the second the value held.
  const fields = new Set<string>()
  for (const [name, family] of Object.entries(SETTING_FAMILIES)) {
    const write = settingWriter(family.rules, context as never)
    for (const [field, rule] of Object.entries(family.rules)) {
      assert.ok(!fields.has(field), `${name}.${field}: a field of another family too`)
      fields.add(field)
      const value = another(rule)
      assert.notEqual(value, undefined, `${name}.${field}: no value besides its default`)
      const resources = view.gate.revisions.resources
      write(field as never, value as never)
      assert.equal(view.image(), false, `${name}.${field} written at rest: drawn`)
      assert.equal(view.gate.revisions.resources, resources + 1, `${name}.${field}: moved once`)
      assert.ok(view.rest() < 4, `${name}.${field}: the view rests again`)
      write(field as never, value as never)
      assert.equal(view.image(), true, `${name}.${field} written with its value: still`)
      written++
    }
  }
  assert.ok(written > 100, `the table's settings, every one: ${written}`)
})

test('a setting written while a second view rests draws that view again too, each view on its own hold', () => {
  const context = trackSettings({}) as Record<string, unknown>
  const main = stillView(context),
    { gate } = main
  main.rest()
  const mainHold = gate.useViewHold(undefined)
  main.rest()
  const sideHold = gate.useViewHold(mainHold)
  assert.equal(main.image(), true, 'back on the main view, nothing written: still')
  gate.useViewHold(sideHold)
  assert.equal(main.image(), true, 'back on the second view, nothing written: still')
  gate.useViewHold(mainHold)
  const [name, family] = Object.entries(SETTING_FAMILIES)[0]!
  const [field, rule] = Object.entries(family.rules)[0]!
  settingWriter(family.rules, context as never)(field as never, another(rule) as never)
  assert.equal(main.image(), false, `${name}.${field}: the main view drawn`)
  gate.useViewHold(sideHold)
  assert.equal(main.image(), false, `${name}.${field}: the second view drawn too`)
})

test('the image a write at rest draws names it: `settingsWritten` among its causes, once', () => {
  const context = trackSettings({}),
    why = createWhyRecord(),
    view = stillView(context, why)
  openWhy(why)
  view.rest()
  const before = why.stamps[CAUSE.settingsWritten]!
  const [field, rule] = Object.entries(SETTING_FAMILIES.cut.rules)[0]!
  settingWriter(SETTING_FAMILIES.cut.rules, context as never)(
    field as never,
    another(rule) as never,
  )
  view.image()
  const stamped = why.stamps[CAUSE.settingsWritten]!
  assert.ok(stamped > before, 'the write is a cause of the image it draws')
  view.rest()
  assert.equal(why.stamps[CAUSE.settingsWritten], stamped, 'the images after it name it no more')
})

test('a setting written in another world’s context draws nothing here, every frame; its own world’s, read through a camera’s context over it, draws', () => {
  const mine = trackSettings({}),
    other = trackSettings({})
  // The view reads its camera's settings over its world's (`cameraPost.ts`): every write lands on the world's.
  const camera = trackSettings(Object.create(mine) as object, mine),
    view = stillView(camera)
  view.rest()
  const [field, rule] = Object.entries(SETTING_FAMILIES.raster.rules)[0]!
  const resources = view.gate.revisions.resources
  for (let frame = 0; frame < 3; frame++) {
    settingWriter(SETTING_FAMILIES.raster.rules, other as never)(
      field as never,
      (frame % 2 ? rule.default : another(rule)) as never,
    )
    assert.equal(view.image(), true, `another world’s write, frame ${frame}: still`)
  }
  assert.equal(view.gate.revisions.resources, resources, 'nothing drawn again')
  settingWriter(SETTING_FAMILIES.raster.rules, mine as never)(
    field as never,
    another(rule) as never,
  )
  assert.equal(view.image(), false, 'its own world’s write: drawn')
})

test('a context nothing tracks has no revision: a gate that reads one between two of the tracked context rests, drawing nothing for it', () => {
  const tracked = trackSettings({}),
    view = stillView(tracked)
  view.rest()
  for (let image = 0; image < 3; image++) {
    assert.equal(view.image({}), true, 'a context nothing tracks: still')
    assert.equal(view.image(), true, 'the tracked one again, unwritten: still')
  }
})
