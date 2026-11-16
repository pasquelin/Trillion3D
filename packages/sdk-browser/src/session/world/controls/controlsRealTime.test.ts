// Whether `world.controls` steps on the real time (`realTime`): a camera's controller does by
// default, a avatar's does not, as Unreal's debug camera alone ticks while its world is paused; a page
// may say either, and `null` gives the kind's back; anything else is refused by name.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createControlsLoop } from './controlsLoop.ts'
import { controlState } from './controlsSlot.ts'
import { controlSettingAccessors } from './controlsAccessors.ts'
import { CONTROL_SETTINGS, type ControlSetting } from './controlsSettings.ts'
import type { WorldControls } from '../camera.ts'

test('a camera’s controller steps on the real time by default, a avatar’s on the world’s', () => {
  const viewers: WorldControls[] = ['orbit', 'fly', 'firstPerson', 'trackball', 'panZoom']
  const avatars: WorldControls[] = ['character', 'vehicle', 'avatar']
  /** Whether controls of `kind` holding `realTime` step on the real time. */
  const steps = (kind: WorldControls, realTime: boolean | null) =>
    createControlsLoop(controlState(kind), () => {}, { ...CONTROL_SETTINGS, realTime }).realTime
  for (const kind of viewers) assert.equal(steps(kind, null), true, kind)
  for (const kind of avatars) assert.equal(steps(kind, null), false, kind)
  for (const kind of [...viewers, ...avatars]) {
    assert.equal(steps(kind, true), true, `${kind}: told so`)
    assert.equal(steps(kind, false), false, `${kind}: told not`)
  }
})

test('`realTime` takes true, false or null, and refuses anything else by name', () => {
  const kept: Record<string, unknown> = { ...CONTROL_SETTINGS }
  const controls = controlSettingAccessors(
    (name: ControlSetting) => kept[name],
    (name, value) => void (kept[name] = value),
  )
  assert.equal(controls.realTime, null, 'its kind’s by default')
  controls.realTime = false
  assert.equal(controls.realTime, false)
  controls.realTime = null
  assert.equal(controls.realTime, null)
  for (const value of [1, 'yes', undefined])
    assert.throws(
      () => (controls.realTime = value as never),
      { name: 'TypeError', message: /realTime must be true, false or null/ },
      String(value),
    )
  assert.equal(controls.realTime, null, 'nothing refused was kept')
})

test('the world’s loop reads its controls’ `realTime` as they hold it, their kind changed too', () => {
  const settings = { ...CONTROL_SETTINGS } as Record<ControlSetting, unknown>
  const state = controlState('orbit')
  const loop = createControlsLoop(state, () => {}, settings)
  assert.equal(loop.realTime, true, 'an orbit’s')
  state.kind = 'character'
  assert.equal(loop.realTime, false, 'a character’s')
  settings.realTime = true
  assert.equal(loop.realTime, true, 'told so')
})
