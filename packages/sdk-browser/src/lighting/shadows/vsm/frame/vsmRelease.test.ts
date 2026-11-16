// The engine's maps let go while an image is encoded — the plan with `shadowDynamicDeallocationMode`
// 1 and no light casting, a set granted, regrown or refused in its place — are retired
// (`releaseEngineVsm`, `retireEngineVsm`): their pool, tables, mask and readbacks destroyed once that
// image is submitted, where they were destroyed at once while its commands might still bind them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyRetired, openEncoder } from '../../../../gpu/core/frameRetire.ts'
import type { EngineVsm } from '../../../../modules/shadows/engine.ts'
import { releaseEngineVsm } from './vsmRelease.ts'

/** A set whose parts say when they are destroyed. */
function heldSet(gone: string[]) {
  const part = (name: string) => ({ destroy: () => void gone.push(name) })
  return {
    ...{ marking: part('marking'), feedback: part('feedback'), res: part('set') },
    ...{ lightIds: part('lightIds'), directionalIds: part('directionalIds'), mask: undefined },
    ...{ statsReadback: part('stats'), accumulate: part('accumulate') },
  } as unknown as EngineVsm
}

const PARTS = ['marking', 'feedback', 'set', 'lightIds', 'directionalIds', 'stats', 'accumulate']

test('the maps let go during an image are retired, destroyed once that image is submitted', () => {
  const { device } = fakeDevice()
  const gone: string[] = []
  const rt = { lights: { vsm: heldSet(gone) as EngineVsm | undefined }, gpu: { device } }
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  releaseEngineVsm(rt as never)
  assert.equal(rt.lights.vsm, undefined, 'forgotten at once: the next frame makes a set anew')
  destroyRetired(device)
  assert.deepEqual(gone, [], 'the image encoded may still bind them')
  destroyRetired(device, encoder)
  assert.deepEqual(gone, PARTS, 'every part given back after its submit')
})

test('with no device, the maps go at once; with none held, nothing', () => {
  const gone: string[] = []
  const rt = { lights: { vsm: heldSet(gone) as EngineVsm | undefined }, gpu: { device: undefined } }
  releaseEngineVsm(rt as never)
  assert.deepEqual([rt.lights.vsm, gone], [undefined, PARTS])
  releaseEngineVsm(rt as never)
  assert.deepEqual(gone, PARTS, 'given back once')
})
