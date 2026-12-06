// What the effect chain on the WebGPU path hands on: a view left as it is (diagnostic, capture, lamp-less) and an empty chain
// show the engine's image; a composition gets the last bloom's glow; an outline draws only with objects; the finishing's group carries the film.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EffectChain } from '../../../../sdk-core/src/world/effect/chain.ts'
import { effect } from '../../../../sdk-core/src/world/effect/index.ts'
import { encodeEffects, encodeOverlayEffects } from './encodeEffects.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { computePasses, drawing, encoder, framed, input, passes } from './encodeEffects.fixture.ts'
import { askLocalPrograms } from '../../post/finish/local.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  pipelinesSettled,
  swapsSettled,
} from '../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { finishAnimated, finishedGroup, finishMoving } from '../../post/finish/frame.ts'
import { FINISH } from '../../post/finish/finishLayout.ts'
import { halton } from '../../../../math/src/sequence/halton.ts'
import { commandArgs } from '../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import type { PostFrame } from '../../post/finish/finish.ts'
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { atImage } from '../loop/imageCount.fixture.ts'

test('a view left as it is and an empty chain make nothing and hand the input on', () => {
  const { device, textures } = fakeDevice()
  const chain = new EffectChain()
  const rt = drawing(chain)
  assert.equal(
    encodeEffects(rt, device, encoder, input, {} as PostFrame, rt.gpu.displaySize),
    input,
  )
  assert.equal(rt.gpu.effects, undefined, 'an empty chain has no targets and no programs')
  chain.add(effect.bloom())
  Object.assign(rt.run, { diagnostic: 'normals' })
  assert.equal(framed(rt, device), undefined, 'a diagnostic view is not finished')
  assert.equal(encodeEffects(rt, device, encoder, input, undefined, rt.gpu.displaySize), input)
  Object.assign(rt.run, { diagnostic: 'beauty' })
  rt.capture.capturing = true
  assert.equal(framed(rt, device), undefined, 'nor a capture')
  assert.equal(encodeEffects(rt, device, encoder, input, undefined, rt.gpu.displaySize), input)
  rt.capture.capturing = false
  Object.assign(rt.lights.store, { unlit: true })
  assert.equal(framed(rt, device), undefined, 'nor a view that shows the albedo')
  assert.equal(encodeEffects(rt, device, encoder, input, undefined, rt.gpu.displaySize), input)
  assert.deepEqual([rt.gpu.effects, textures.length], [undefined, 0])
  assert.equal(rt.gpu.effectsRevision, chain.revision, 'the revision drawn is kept all the same')
})

test('a composition that adds the last bloom gets its glow, and reads the image it read', async () => {
  const { device } = fakeDevice()
  const rt = drawing(new EffectChain().add(effect.bloom()))
  let composes = false
  const asked: unknown[] = []
  Object.assign(rt.gpu, {
    deferred: joined(rt.gpu.deferred!, {
      composesFinish: (sink: unknown) => (asked.push(sink), composes),
    }),
  })
  encodeEffects(rt, device, encoder, input, framed(rt, device), rt.gpu.displaySize)
  await rt.gpu.effects!.settled()
  const compiling = encodeEffects(
    rt,
    device,
    encoder,
    input,
    framed(rt, device),
    rt.gpu.displaySize,
  )
  assert.equal(compiling?.glow, undefined, 'still compiling')
  composes = true
  const composed = encodeEffects(rt, device, encoder, input, framed(rt, device), rt.gpu.displaySize)
  // The colour alone: no as-is share rides with it since a debug view's as-is pixels are read from
  // the surfaces at the composition.
  assert.equal(composed?.color, input.color)
  assert.ok(composed?.glow, 'the glow the composition adds')
  assert.ok(asked.length > 0)
})

test('the local exposure draws its layers before the chain, and the bloom sets up with them', async () => {
  const { device } = fakeDevice()
  const rt = drawing(new EffectChain().add(effect.bloom()))
  askLocalPrograms(device)
  // Asked before the session's first image: the first image waits for them.
  await pipelinesSettled(device, true)
  encodeEffects(rt, device, encoder, input, framed(rt, device), rt.gpu.displaySize)
  await rt.gpu.effects!.settled()
  passes.length = computePasses.length = 0
  const post = framed(rt, device)
  assert.equal(post?.local, true, 'the settings ask for it, its programs are compiled')
  // The grid, one workgroup a tile of the half-size image; then the scene's levels the blur
  // reads — the half-size image and four more —, the log luminance and its two blur passes.
  assert.equal(computePasses.length, 1)
  assert.equal(passes.length, 5 + 1 + 2)
  encodeEffects(rt, device, encoder, input, post, rt.gpu.displaySize)
  // The bloom's setup, which applies the layers, the five levels under it, the six blurs.
  assert.equal(passes.length, 5 + 1 + 2 + 1 + 5 + 12)
  const setup = passes[5 + 1 + 2]
  const groups = commandArgs(setup.commands, 'setBindGroup')
  assert.equal(groups[1][1], post?.layers, 'the finishing’s group, with the layers, at 1')
  assert.notEqual(post?.layers, post?.bare)
})

test("the local exposure's programs compiling after the session's first image hold no frame: the image finished without it, a page's read waiting for them, their landing drawing the view again", async () => {
  const { device } = fakeDevice()
  const rt = drawing(new EffectChain().add(effect.bloom()))
  const told: number[] = []
  Object.assign(rt.run.gate, { resourcesChanged: (cause: number) => void told.push(cause) })
  noteFirstImage(device)
  askLocalPrograms(device)
  assert.equal(pipelinesCompiling(device), false, "the entry's ask holds no frame")
  assert.equal(framed(rt, device)?.local, false, 'compiling: finished without it, as with it off')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for them')
  const read = swapsSettled(device)
  assert.ok(read, "a page's read waits for them")
  await read
  assert.ok(told.length > 0, 'their landing draws the view again')
  assert.ok(told.every((cause) => cause === CAUSE.programLanded))
  const landings = told.length
  assert.equal(framed(rt, device)?.local, true, 'drawn with it')
  assert.equal(told.length, landings, 'compiled programs are only read')
})

test('the finishing’s group is made for an image that shows a film effect, with the grain’s texture only where the grain is drawn', () => {
  const { device, buffers, textures } = fakeDevice()
  const rt = drawing(new EffectChain())
  let post = framed(rt, device)
  const uniform = () => {
    const { data } = buffers.find(({ label }) => label === 'Trillion3D display finish')!
    return new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4)
  }
  const grains = () => textures.filter(({ label }) => label?.endsWith('finish grain')).length
  /** The group of the image the settings now written draw: the finishing reads them once, at its
   *  encode (`encodeFinish`). */
  const group = () => ((post = framed(rt, device)), finishedGroup(rt, post, undefined))
  const plain = finishedGroup(rt, post, undefined)
  assert.ok(plain && grains() === 0, 'the vignette and the dither are on: a group, and no grain')
  assert.equal(uniform()[FINISH.at.dither], Math.fround(1 / 255), 'the step of an 8-bit display')
  assert.deepEqual(
    [...uniform().subarray(FINISH.at.grainLevels, FINISH.at.grainLevels + 3)],
    [0, 0, 0],
  )
  atImage(rt.run, 3)
  finishedGroup(rt, post, undefined)
  assert.deepEqual(
    [uniform()[FINISH.at.dither + 1], uniform()[FINISH.at.dither + 2]],
    [halton(3, 2), halton(3, 3)].map(Math.fround),
    'the dither’s offset follows the image’s number',
  )
  assert.equal(finishAnimated(rt), false, 'no grain: a view at rest is held')
  Object.assign(rt.context, { filmGrainIntensity: 0.5 })
  assert.equal(finishAnimated(rt), true, 'a grain follows the image: drawn again')
  const grained = group()
  assert.notEqual(grained, plain, 'a group with the grain’s texture')
  assert.equal(grains(), 1)
  assert.equal(uniform()[FINISH.at.grainLevels], 0.5)
  assert.equal(group(), grained, 'kept while its images hold')
  assert.equal(grains(), 1, 'the texture is made once')
  Object.assign(rt.context, { filmGrainIntensity: 0 })
  assert.equal(group(), plain, 'the grain off, the first group again')
  assert.equal(grains(), 1, 'its texture is kept for the grain to come back')
  assert.equal(finishMoving(rt), false, 'the settings are those the image was drawn with')
  for (const moved of [{ vignetteSoftness: 3 }, { gaussianSampleScale: 0.6 }]) {
    Object.assign(rt.context, moved) // a film setting, or one the local exposure’s blur follows
    assert.equal(finishMoving(rt), true, `${Object.keys(moved)}: the view is drawn again`)
    assert.equal((group(), finishMoving(rt)), false)
  }
  // Its step too small to show, it is drawn all the same.
  Object.assign(rt.context, { quantizationDitheringBits: 32, tonemapperQuality: 1 })
  assert.ok(group(), 'the dither is a film effect that cannot be switched off')
  assert.equal(rt.gpu.finishPending, false)
})

test('an outline draws over the display only with objects, in the beauty view, outside a capture', async () => {
  const { device, textures } = fakeDevice()
  const chain = new EffectChain()
  const outline = effect.outline()
  const rt = drawing(chain.add(outline))
  const node = new Object3D()
  const world = { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }
  const view = device.createTexture({ size: [8, 4], format: 'r32uint', usage: 0x14 }).createView()
  Object.assign(rt.gpu, { displayView: view })
  Object.assign(rt, { setup: joined(rt.setup, { pixelRatio: () => 1 }) })
  // The selection's mask the image draws (`selectionMask.ts`, its own tests): a view stands for it.
  Object.assign(rt.gpu.images.overlay, {
    selection: { draw: () => view, bytes: 0, trim: () => {}, release: () => {} },
  })
  Object.assign(rt.layout, {
    selectionRoots: [{ pages: [{ drawSource: { node } }], world }],
    rootIndex: { revision: 0 },
  })
  const over = () => encodeOverlayEffects(rt, device, encoder, undefined)
  assert.equal(over(), 0, 'no object: idle')
  assert.deepEqual([textures.length - 1, rt.gpu.effects], [0, undefined], 'nothing made')
  outline.objects = [node]
  over()
  await rt.gpu.effects!.settled()
  assert.equal(over(), 2, 'the scan and the line')
  rt.capture.capturing = true
  assert.equal(over(), 0, 'a capture shows the image without it')
  rt.capture.capturing = false
  Object.assign(rt.run, { diagnostic: 'normals' })
  assert.equal(over(), 0, 'and a diagnostic view')
  Object.assign(rt.run, { diagnostic: 'beauty' })
  chain.remove(outline)
  assert.equal(over(), 0)
  assert.equal(rt.gpu.effects!.bytes, 0, 'a chain without it holds nothing for it')
})
