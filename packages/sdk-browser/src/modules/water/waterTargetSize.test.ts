// The image of a scene that holds thin water, drawn at a size whose sides are no multiple of eight, lies in the
// corner of targets made larger (`renderExtent`, `renderAllocation`). On the kit's device, over the shapes of the
// water that change its passes: every attachment of a pass has one size, a copy of a depth texture covers the
// whole of it, both as WebGPU demands, and every draw of the water over a target of the image's size is held to the
// image (its viewport). The uniform its programs read says where the image lies: a fraction of the image, times
// what it says, lands on the image's own texel of the copy, never in the margin.
import test from 'node:test'
import assert from 'node:assert/strict'
import { waterSession } from './waterSession.fixture.ts'
import { WATER_AT } from './waterLayout.ts'

/** The display, and the scale the image is drawn at in it: 46 × 38 in targets of 48 × 40, then 45 × 37. */
const SHAPES = [
  { viewport: [92, 76], drawn: [46, 38], settings: {} },
  { viewport: [90, 74], drawn: [45, 37], settings: {} },
  { viewport: [90, 74], drawn: [45, 37], settings: { thinWaterRefractionDownsample: 2 } },
  { viewport: [90, 74], drawn: [45, 37], settings: { thinWaterDepthPrepass: false } },
  { viewport: [90, 74], drawn: [45, 37], settings: { thinWaterRefractionFresnelCulling: 0.5 } },
] as const
const ALLOCATED = [48, 40]

type Size = readonly [number, number]
interface Pass {
  label: string
  sizes: Size[]
  viewports: number[][]
}

/** Records on `device` the render passes, with each attachment's size and the viewports they set, and the copies
 *  of depth textures that leave a part of one out. */
function watchPasses(device: GPUDevice) {
  const passes: Pass[] = [],
    partial: string[] = []
  const sizes = new WeakMap<object, Size>()
  const createTexture = device.createTexture.bind(device)
  device.createTexture = (descriptor) => {
    const texture = createTexture(descriptor),
      createView = texture.createView.bind(texture)
    texture.createView = (view) => {
      const made = createView(view),
        level = view?.baseMipLevel ?? 0
      sizes.set(made, [Math.max(1, texture.width >> level), Math.max(1, texture.height >> level)])
      return made
    }
    return texture
  }
  const createCommandEncoder = device.createCommandEncoder.bind(device)
  device.createCommandEncoder = (descriptor) => {
    const encoder = createCommandEncoder(descriptor)
    const beginRenderPass = encoder.beginRenderPass.bind(encoder)
    encoder.beginRenderPass = (asked) => {
      const views = [...asked.colorAttachments, asked.depthStencilAttachment].map((a) => a?.view)
      const pass: Pass = {
        label: asked.label ?? '',
        sizes: views.flatMap((view) => {
          const size = view && sizes.get(view)
          return size ? [size] : []
        }),
        viewports: [],
      }
      passes.push(pass)
      const begun = beginRenderPass(asked),
        setViewport = begun.setViewport.bind(begun)
      begun.setViewport = (x, y, width, height, near, far) => {
        pass.viewports.push([x, y, width, height])
        setViewport(x, y, width, height, near, far)
      }
      return begun
    }
    const copy = encoder.copyTextureToTexture.bind(encoder)
    encoder.copyTextureToTexture = (from, to, extent) => {
      const [width, height] = extent as readonly number[]
      for (const { texture } of [from, to])
        if (
          texture.format.startsWith('depth') &&
          (texture.width !== width || texture.height !== height)
        )
          partial.push(`${texture.label}: ${width}×${height} of ${texture.width}×${texture.height}`)
      copy(from, to, extent)
    }
    return encoder
  }
  return { passes, partial }
}

for (const { viewport, drawn, settings } of SHAPES)
  test(`thin water drawn at ${drawn.join(' × ')} in targets of ${ALLOCATED.join(' × ')}: ${JSON.stringify(settings)}`, async () => {
    const session = waterSession(settings, true, undefined, {
      viewport: [...viewport],
      renderScale: 0.5,
    })
    const { passes, partial } = watchPasses(session.gpu.device)
    try {
      await session.backend.prepare()
      await session.draw(4)
      const { gpu, blendState } = session.rt
      assert.deepEqual([...gpu.targetSize], drawn)
      assert.deepEqual([...gpu.allocatedSize], ALLOCATED)
      assert.deepEqual(partial, [], 'a depth texture is copied whole')
      const uneven = passes.filter(({ sizes }) => new Set(sizes.map(String)).size > 1)
      assert.deepEqual(uneven, [], 'the attachments of a pass have one size')

      const water = passes.filter(({ label }) => label.startsWith('Trillion3D water'))
      assert.ok(water.length > 3, 'the water is drawn')
      const targets = blendState.waterTargets!,
        copy = drawn.map((side) => Math.ceil(side / targets.factor))
      for (const { label, sizes, viewports } of water) {
        const held = sizes[0]![0] === ALLOCATED[0] ? drawn : copy
        assert.deepEqual(viewports, [[0, 0, ...held]], `${label} is held to the image`)
      }

      const words = targets.paramWords,
        ints = targets.paramInts
      assert.deepEqual([...ints.subarray(WATER_AT.tiles, WATER_AT.tiles + 4)], [6, 5, ...drawn])
      for (const axis of [0, 1]) {
        // The centre of the image's pixel, as a fraction of the image, then as a texel of the copy's texture.
        const texelOf = (pixel: number) =>
          ((pixel + 0.5) / drawn[axis]!) *
          words[WATER_AT.scene + axis]! *
          words[WATER_AT.scene + 2 + axis]! *
          (axis ? targets.sceneColor.height : targets.sceneColor.width)
        for (let pixel = 0; pixel < drawn[axis]!; pixel++)
          assert.equal(Math.floor(texelOf(pixel)), Math.floor(pixel / targets.factor))
        // The gather at the safe range's end reads the image's last texel, not the one after it.
        const last = words[WATER_AT.bounds + 2 + axis]! * words[WATER_AT.scene + axis]!
        assert.ok(
          Math.floor(last - 0.5) + 1 <= copy[axis]! - 1,
          'the last gather stays in the image',
        )
      }
    } finally {
      await session.close()
    }
  })
