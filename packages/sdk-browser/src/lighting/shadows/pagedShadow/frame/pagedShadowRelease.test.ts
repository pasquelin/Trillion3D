// The engine's maps let go while an image is encoded — the plan with `shadowDynamicDeallocationMode`
// 1 and no light casting, a set granted, regrown or refused in its place — are retired
// (`releaseEnginePagedShadow`, `retireEnginePagedShadow`): their pool, tables, mask and readbacks destroyed once that
// image is submitted, where they were destroyed at once while its commands might still bind them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyRetired, openEncoder } from '../../../../gpu/core/frameRetire.ts'
import type { EnginePagedShadow } from '../../../../modules/shadows/engine.ts'
import { releaseEnginePagedShadow } from './pagedShadowRelease.ts'

/** A set whose parts say when they are destroyed. */
function heldSet(gone: string[]) {
  const part = (name: string) => ({ destroy: () => void gone.push(name) })
  return {
    ...{ marking: part('marking'), feedback: part('feedback'), res: part('set') },
    ...{ lightIds: part('lightIds'), directionalIds: part('directionalIds'), mask: undefined },
    ...{ statsReadback: part('stats'), accumulate: part('accumulate') },
  } as unknown as EnginePagedShadow
}

const PARTS = ['marking', 'feedback', 'set', 'lightIds', 'directionalIds', 'stats', 'accumulate']

test('the maps let go during an image are retired, destroyed once that image is submitted', () => {
  const { device } = fakeDevice()
  const gone: string[] = []
  const rt = {
    lights: { pagedShadow: heldSet(gone) as EnginePagedShadow | undefined },
    gpu: { device },
  }
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  releaseEnginePagedShadow(rt as never)
  assert.equal(
    rt.lights.pagedShadow,
    undefined,
    'forgotten at once: the next frame makes a set anew',
  )
  destroyRetired(device)
  assert.deepEqual(gone, [], 'the image encoded may still bind them')
  destroyRetired(device, encoder)
  assert.deepEqual(gone, PARTS, 'every part given back after its submit')
})

test('with no device, the maps go at once; with none held, nothing', () => {
  const gone: string[] = []
  const rt = {
    lights: { pagedShadow: heldSet(gone) as EnginePagedShadow | undefined },
    gpu: { device: undefined },
  }
  releaseEnginePagedShadow(rt as never)
  assert.deepEqual([rt.lights.pagedShadow, gone], [undefined, PARTS])
  releaseEnginePagedShadow(rt as never)
  assert.deepEqual(gone, PARTS, 'given back once')
})
