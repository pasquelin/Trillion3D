// A view let go gives back its translucency volume's textures retired on the session's device
// (`disposeViewPasses`, `disposeTranslucencyGi`): an image still encoded may name them, so they
// stand until it settles, and none is destroyed under it; with no device, none can, and they go
// at once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { destroyRetired, openEncoder } from '../../gpu/core/frameRetire.ts'
import { disposeViewPasses } from '../../frame/backend/state/viewSwitch.ts'

/** A view's share of the GPU group holding a volume whose textures' destroy counts on `destroyed`. */
const holding = (destroyed: { count: number }) => ({
  translucencyGi: { resources: { bytes: 64, destroy: () => void destroyed.count++ } },
})

test('a view let go retires its translucency volume, destroyed once the image that may name it settled', () => {
  const device = {} as GPUDevice
  const destroyed = { count: 0 }
  const gpu = holding(destroyed)
  const image = openEncoder(device, () => ({}) as GPUCommandEncoder)
  disposeViewPasses(gpu as never, device)
  assert.equal(gpu.translucencyGi, undefined, 'the view holds none')
  assert.equal(destroyed.count, 0, 'standing while an image encoded may name it')
  destroyRetired(device, image)
  assert.equal(destroyed.count, 1, 'destroyed once that image settled')
})

test('with no device, a view let go destroys its translucency volume at once', () => {
  const destroyed = { count: 0 }
  disposeViewPasses(holding(destroyed) as never, undefined)
  assert.equal(destroyed.count, 1)
})
