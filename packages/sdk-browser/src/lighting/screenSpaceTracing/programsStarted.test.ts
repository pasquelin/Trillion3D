// The screen reflections hold no image, the first one included (#1677): the programs a plan binds are
// started, never asked of a frame, and the view is drawn without them until every one landed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { gatedDevice, tellingGate } from '../deferred/gatedDevice.fixture.ts'
import { pipelinesCompiling } from '../deferred/compileLedger.ts'
import { stepUntil } from '../../../../../tests/kit/turns.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { screenReflectionProgramsStarted, type ScreenReflectionPlan } from './frame.ts'

const plan = (over: Partial<ScreenReflectionPlan> = {}): ScreenReflectionPlan => ({
  quality: 'medium',
  tiles: false,
  show: false,
  stencil: false,
  compute: false,
  denoise: false,
  ...over,
})

for (const [name, made] of [
  ['the full-view draw', plan()],
  ['the stenciled draw', plan({ stencil: true })],
  ['the tiles', plan({ tiles: true })],
  ['the compute pass', plan({ compute: true })],
] as const)
  test(`before the session's first image, ${name}'s programs are started, no frame held, and read landed once compiled`, async () => {
    installGpuGlobals()
    const { device, compiled, land } = gatedDevice()
    const gate = tellingGate()
    assert.equal(screenReflectionProgramsStarted(device, gate, made, true, true), false)
    assert.ok(compiled.async > 0, 'the compiles are started')
    assert.equal(compiled.sync, 0, 'nothing compiles on the frame')
    assert.equal(pipelinesCompiling(device), false, 'no frame waits for them')
    const landed = () => screenReflectionProgramsStarted(device, gate, made, true, true)
    await stepUntil(landed, 20, land)
    assert.equal(landed(), true)
    assert.ok(gate.told.includes(CAUSE.programLanded), 'their landing draws the view again')
    assert.equal(pipelinesCompiling(device), false)
  })
