// The words of the view's tiles the penumbra lists its own by (`sunTilesFor`): the image's projection writes them where its suns'
// disk spreads a penumbra, for the opaque surfaces and for the nearest translucent layer, into the buffer their tile list is
// marked from; an image of no penumbra asks for none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import { pipelinesSettled } from '../../../../lighting/deferred/compileLedger.ts'
import type { DenoiseHolder } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import { fakeHizDepth } from '../../../../lighting/shadows/pagedShadow/hizDepth.fixture.ts'
import { sunTilesFor } from '../denoise/denoisePass.ts'
import { projectionKit } from '../projection/projectionKit.fixture.ts'
import { camera, sun } from '../projection/projectionScene.fixture.ts'
import { PAGED_SHADOW_PROJECTION_BINDING } from '../projection/projectionWgsl.ts'
import { projectFront } from './pagedShadowFrontShadow.ts'
import { fillTarget } from './pagedShadowProject.ts'

const [WIDTH, HEIGHT] = [64, 32]
const PENUMBRA = { suns: new Float32Array(16), occluders: 1 }
const view = (label: string) => ({ label }) as unknown as GPUTextureView

test('the opaque projection is handed the tiles’ words where the image draws a penumbra, none where it draws none', () => {
  const { device } = projectionKit()
  const pagedShadow = {}
  const scratch = { target: {} } as Parameters<typeof fillTarget>[2]
  const fill = (penumbra: object | undefined) =>
    fillTarget(
      { rt: {}, cam: {}, device, pagedShadow } as never,
      {} as never,
      scratch,
      { context: { width: WIDTH, height: HEIGHT, lights: [] }, mask: {}, penumbra } as never,
      { capsule: false, hair: false } as never,
      [],
    ).sunTiles
  const words = fill(PENUMBRA)
  assert.equal(words?.label, 'pagedShadow.denoise.tiles.stats', 'the words the marks read')
  assert.equal(words, sunTilesFor(device, pagedShadow, WIDTH, HEIGHT), 'its tile list’s own')
  // The target is kept from an image to the next: the words go with the penumbra.
  assert.equal(fill(undefined), undefined)
})

test('the front layer’s projection writes the tiles’ words where the image draws a penumbra, a stand-in where it draws none', async () => {
  const kit = projectionKit()
  const { device, res, encoder } = kit
  kit.project([sun])
  await pipelinesSettled(device)
  const suns = device.createTexture({
    size: [WIDTH, HEIGHT, 2],
    format: 'r32float',
    usage: GPUTextureUsage.STORAGE_BINDING,
  })
  const gate = { resourcesChanged() {} }
  const pagedShadow: DenoiseHolder & { res: typeof res } = { res }
  const front = {
    shadowRow: 0,
    views: Object.fromEntries(
      ['depth', 'normals', 'flags', 'traced'].map((name) => [name, view(`front ${name}`)]),
    ),
  }
  const project = (penumbra: object | undefined) => {
    const steps = new ComputeRun().begin(encoder)
    const before = kit.bindGroups.length
    projectFront(
      { rt: { run: { gate } }, device, pagedShadow } as never,
      steps,
      {
        context: {
          ...{ device, gate, hizDepth: fakeHizDepth, width: WIDTH, height: HEIGHT, camera },
          ...{ frameIndex: 1, integrates: true, lights: [sun] },
        },
        source: { subsurface: view('subsurface'), lobes: view('lobes') },
        ...{ mask: { suns }, suns: 1, penumbra, denoise: undefined },
      } as never,
      front as never,
    )
    steps.end()
    return kit.bindGroups
      .slice(before)
      .flatMap((group) => [...group.entries])
      .findLast(({ binding }) => binding === PAGED_SHADOW_PROJECTION_BINDING.sunTiles)?.resource as
      { buffer: GPUBuffer } | undefined
  }
  project(PENUMBRA)
  await pipelinesSettled(device)
  const words = sunTilesFor(device, pagedShadow, WIDTH, HEIGHT)
  assert.equal(project(PENUMBRA)?.buffer, words, 'the words the layer’s tile list is marked from')
  assert.equal(project(undefined)?.buffer.size, 8, 'the stand-in of one tile')
})
