// A view parked or disposed gives back its share of the shadows (`releaseShadowsView`,
// `PassSlotCode.releaseView`): the translucent object shadows' depth pass of the view among it — its
// draws', materials' and instances' buffers, retired —, so a parked view holds none of it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import { viewKey } from '../../frame/backend/state/viewKey.ts'
import {
  objectShadowDrawStates,
  type ObjectShadowDrawState,
} from '../../blend/objectShadow/objectShadowDraw.ts'
import { releaseShadowsView } from './life.ts'

test("a parked view holds none of the per-object shadows' depth pass: its buffers are given back, retired", () => {
  installGpuGlobals()
  const gpu = fakeDevice()
  const { device } = gpu
  const view = { viewKey: {} }
  const made = ['draws', 'materials', 'instances'].map((label) =>
    device.createBuffer({ label, size: 16, usage: GPUBufferUsage.STORAGE }),
  )
  const [draws, materials, instances] = made
  const state = { device, draws, materials, instances } as unknown as ObjectShadowDrawState
  objectShadowDrawStates.set(viewKey(view), state)
  releaseShadowsView(view)
  assert.equal(objectShadowDrawStates.has(viewKey(view)), false, 'the view holds no depth pass')
  destroyRetired(device)
  assert.equal(made.filter((buffer) => gpu.destroyed.includes(buffer)).length, 3)
})
