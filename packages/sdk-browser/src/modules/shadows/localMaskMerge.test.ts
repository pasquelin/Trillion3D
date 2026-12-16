import assert from 'node:assert/strict'
import test from 'node:test'
import { localMaskMerge } from './localMaskMerge.ts'

Object.assign(globalThis, { GPUTextureUsage: { STORAGE_BINDING: 8, TEXTURE_BINDING: 4 } })

type Gpu = Parameters<ReturnType<typeof localMaskMerge>['layersFor']>[0]

/** A device whose textures, named `prefix` then their label, are listed in `made` and, once
 *  destroyed, in `destroyed`. */
const deviceOf = (prefix = '') => {
  const made: string[] = [],
    destroyed: string[] = []
  const device = {
    createTexture: ({ label }: { label: string }) => {
      const name = `${prefix}${label}`
      made.push(name)
      return { label: name, createView: () => ({}), destroy: () => destroyed.push(name) }
    },
    queue: {},
  } as unknown as GPUDevice
  return { device, made, destroyed }
}

const mergeOfNothing = () =>
  localMaskMerge({
    label: 'merge',
    passLabel: 'merge',
    entry: 'main',
    module: () => ({}) as GPUShaderModule,
  })

test('the layers are kept a view: one view asking or letting go leaves the other’s textures', () => {
  const { device, made } = deviceOf()
  const merger = mergeOfNothing()
  const a = {} as Gpu
  const b = {} as Gpu
  const first = merger.layersFor(a, device, [4, 4], 2)
  const other = merger.layersFor(b, device, [4, 4], 2)
  assert.notEqual(first, other)
  assert.equal(merger.layersFor(a, device, [4, 4], 2), first)
  assert.equal(made.length, 2)
  merger.release(b)
  assert.equal(merger.layersFor(a, device, [4, 4], 1), first)
  assert.equal(merger.layersFor(b, device, [4, 4], 2) === other, false)
})

test('layers made on another device are destroyed at once and made again on the new one', () => {
  const old = deviceOf('old '),
    renewed = deviceOf('new ')
  const merger = mergeOfNothing()
  const view = {} as Gpu
  const first = merger.layersFor(view, old.device, [4, 4], 2)
  const moved = merger.layersFor(view, renewed.device, [4, 4], 2)
  assert.notEqual(moved, first)
  assert.deepEqual([old.destroyed, renewed.destroyed], [['old merge'], []])
})

type Layers = ReturnType<ReturnType<typeof localMaskMerge>['layersFor']>

// A keeping window holds the most a view asked in it, kept while it runs and at its end (the one
// that began at 0 ends at 120); the next window, which asks less, makes the layers again at 240.
for (const { name, lights, hits, kept, after } of [
  {
    name: 'the layers shrink to the most lights asked once a keeping window passes',
    lights: 8,
    hits: false,
    kept: [10, 119, 120],
    after: (layers: Layers) => assert.equal(layers.capacity, 2),
  },
  {
    name: 'the blockers’ distances stay while a window asks them and go when one ends without',
    lights: 2,
    hits: true,
    kept: [50, 120],
    after: (layers: Layers) => assert.equal(layers.hits, undefined),
  },
])
  test(name, () => {
    const { device } = deviceOf()
    const merger = mergeOfNothing()
    const view = {} as Gpu
    const first = merger.layersFor(view, device, [4, 4], lights, hits, 0)
    if (hits) assert.ok(first.hits)
    for (const at of kept) assert.equal(merger.layersFor(view, device, [4, 4], 2, false, at), first)
    const made = merger.layersFor(view, device, [4, 4], 2, false, 240)
    assert.notEqual(made, first)
    after(made)
  })
