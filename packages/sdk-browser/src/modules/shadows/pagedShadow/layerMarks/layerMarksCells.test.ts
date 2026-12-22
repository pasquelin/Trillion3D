// The cells the layers' marks are drawn over (`layerMarksPass.ts`): one a stride of the marking, its centre on the pixel the stride keeps; the
// target of the pass, and the pass itself on a browser's device with no GPU behind it (`nullDevice.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { openNullDevice } from '../../../../../../../tests/kit/device/nullDevice.ts'
import { destroyRetired } from '../../../../gpu/core/frameRetire.ts'
import { blendGraphPrograms } from '../../../../gpu/core/engineShaders.blend.fixture.ts'
import { NO_WPO } from '../../../../materials/graph/wpoProgram.ts'
import { SUNS_LAYOUT } from '../../../../lighting/shadows/pagedShadow/layout.fixture.ts'
import { ASKED } from '../markedMaps.fixture.ts'
import { layerMarksShader } from './layerMarksWgsl.ts'
import { layerMarksCells, layerMarksViewport } from './layerMarksPass.ts'
import { layerMarksStage } from './layerMarksStage.ts'
import { ready } from './layerMarksSession.fixture.ts'

test('the centre of each cell drawn is that of a pixel the stride keeps, every one of them within the target', () => {
  for (const stride of [1, 2, 3, 5, 128])
    for (const size of [1, 2, 7, 64, 2294, 4112]) {
      const [x, , width] = layerMarksViewport([size, size], [stride, stride])
      const [cells] = layerMarksCells([size, size], [stride, stride])
      assert.ok(x >= 0 && x + width <= cells, 'a viewport the device takes')
      const kept = Math.ceil(size / stride)
      for (const cell of [0, kept - 1]) {
        const pixel = ((cell + 0.5 - x) / width) * size
        assert.ok(Math.abs(pixel - (cell * stride + 0.5)) < 1e-6, `${stride}, ${size}, ${cell}`)
      }
      assert.ok(kept + 0.5 >= x + width, 'no cell past the image')
    }
})

test('the target is kept for the size of the targets, grown with them alone and given back with the marking', async () => {
  const { rt, fake, draw, marking } = await ready()
  const made = () => fake.textures.filter(({ label }) => label === 'pagedShadow.marking.layerCells')
  draw()
  rt.gpu.targetSize = [48, 24]
  draw()
  assert.equal(made().length, 1, 'a scale within the targets makes none')
  rt.gpu.allocatedSize = [96, 32]
  draw()
  const grown = made().at(-1)!
  assert.deepEqual(
    [made().length, grown.width, grown.height],
    [2, 49, 21],
    'the largest of each side',
  )
  // A capture's size and the view's, in turn: each within the target held.
  for (const size of [
    [16, 16],
    [72, 40],
    [96, 40],
  ]) {
    rt.gpu.allocatedSize = size as [number, number]
    draw()
  }
  assert.equal(made().length, 2)
  marking.destroy()
  destroyRetired(rt.gpu.device!)
  assert.ok(made().every((texture) => fake.destroyed.includes(texture)))
})

test('a derivative of the stage is a pixel’s, those of a graph’s own coordinates with the maps’', () => {
  for (const graphs of [[], blendGraphPrograms()]) {
    const code = layerMarksShader(
      { graphs, offsets: NO_WPO, translucentShadow: ASKED },
      SUNS_LAYOUT,
      false,
    )
    const taken = [...code.matchAll(/(\S{0,20})\bdpd([xy])\(/g)]
    assert.ok(taken.length >= 8)
    for (const [, before, axis] of taken)
      assert.ok(before!.endsWith(`layerMarkPerPixel.${axis}*`), before)
    assert.doesNotMatch(code, /\bfwidth\(|dpd[xy](Fine|Coarse)/)
  }
})

test('a browser’s device takes the stage in the pass it is drawn in: its target, its viewport, no depth', async () => {
  const { draw, passes, fake } = await ready()
  draw()
  const [{ descriptor, viewport }] = passes as [(typeof passes)[number]]
  const target = fake.textures.find(({ label }) => label === 'pagedShadow.marking.layerCells')!
  const [cells] = [...descriptor.colorAttachments] as [GPURenderPassColorAttachment]
  const device = await openNullDevice()
  const stage = layerMarksStage(
    device,
    { graphs: [], offsets: NO_WPO, translucentShadow: ASKED },
    SUNS_LAYOUT,
    false,
  )
  await stage.prepare()
  const { width, height, format, usage } = target as unknown as GPUTexture
  const view = device.createTexture({ size: [width, height], format, usage }).createView()
  device.pushErrorScope('validation')
  const encoder = device.createCommandEncoder()
  const pass = encoder.beginRenderPass({ ...descriptor, colorAttachments: [{ ...cells, view }] })
  pass.setViewport(...(viewport as [number, number, number, number, number, number]))
  pass.setPipeline(stage.at(0)!)
  pass.end()
  encoder.finish()
  assert.equal((await device.popErrorScope())?.message, undefined)
  device.destroy()
})
