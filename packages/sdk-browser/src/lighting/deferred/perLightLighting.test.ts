// The lit image with the shadowed local lights lit one by one (`shadowOnePassProjection` false): the
// batched local pass leaves them out, and each is drawn in a pass of its own after its mask is made, the indirect
// light drawn first, before every light, in the pass of the batched ones. A frame that finds the path's pipelines
// missing is lit as the batched path lights it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { functionsOf } from '../../materials/texture/shaderRule.fixture.ts'
import { frameOf, kindsOf, perLightLights } from './perLightFrames.fixture.ts'
import { PAGED_SHADOW_LIGHT_GRID_WGSL } from '../shadows/pagedShadow/projection/lightGridWgsl.ts'
import { LOCAL_SHADOWED_WGSL } from '../direct/shadowSlice.ts'
import type { PerLightLights } from '../../modules/shadows/engine.ts'
import { FULL_CONTRACT } from './contractCuts.ts'
import { localPassWgsl } from './lightPassWgsl.ts'
import { lobelessLighting } from './recorder.fixture.ts'
import { TILE_CLASS } from './tileClass.ts'
import { litSteps } from './litProgram.ts'
import { perLightPassWgsl } from './perLightPassWgsl.ts'
import { pipelinesSettled } from './compileLedger.ts'
import { SURFACE_COLOUR_PASS } from '../../diagnostic/time/stage/passLabels.ts'

const KEY = { ...FULL_CONTRACT, lobeless: true, contactless: true }
const CLASS = TILE_CLASS.simple

test('the default local pass knows nothing of the per-light path', () => {
  assert.doesNotMatch(wgslModule(localPassWgsl(KEY, CLASS)), /perLight|PerLight/)
})

test('a shadowed light leaves the batched local loop, an unshadowed one stays', () => {
  const batched = functionsOf(wgslModule(localPassWgsl(KEY, CLASS)), ['localLighting'])
  const module = wgslModule(localPassWgsl(KEY, CLASS, { loop: 'unbatched' }))
  const skip = 'if(isSun(directLights.items[rank])){continue;}'
  // The same loop, one statement longer: a local light of a shadow slot is left to its draw.
  assert.ok(batched.includes(skip))
  assert.equal(
    functionsOf(module, ['localLighting']),
    batched.replace(skip, `${skip}\n  if(lightHasLocalShadow(rank)){continue;}`),
  )
  const held = functionsOf(module, ['lightHasLocalShadow'])
  assert.match(held, /let slice=i32\(directLights\.items\[rank\]\.params\.y\);/)
  assert.match(held, /return slice>=0&&!shadowSliceIsSun\(slice\);/)
  // The pruned grid lists the same lights: the shadowed local lights, by the one test.
  assert.ok(PAGED_SHADOW_LIGHT_GRID_WGSL.deps.includes(LOCAL_SHADOWED_WGSL))
  assert.match(PAGED_SHADOW_LIGHT_GRID_WGSL.text, /return lightHasLocalShadow\(rank\)&&/)
})

test('the per-light draw lights one light of its record through the batched light term, its shadow its layer of the mask', () => {
  const draw = wgslModule(perLightPassWgsl(KEY, CLASS))
  const main = functionsOf(draw, ['perLightMain', 'perLightLighting'])
  assert.match(
    main,
    /perLightLighting\(albedo,base\.a,normal\.a,N,V,P,screenOcclusionAt\(coord\),perLight\.rank\)/,
  )
  assert.match(main, /declaredLight\(rank,rgb,metal,rough,N,V,P,ao,shading\)/)
  assert.equal(draw.match(/fn declaredLight\(/g)?.length, 1, 'the one light term')
  assert.equal(draw.match(/fn shadowFactor\(/g)?.length, 1, 'the one shadow read of the family')
  // The shadow is the layer's blue channel squared; no lane of a packed mask is read.
  assert.match(
    functionsOf(draw, ['shadowFactor']),
    /let encoded=textureLoad\(pagedShadowPerLightMask,pagedShadowMaskPixel,perLight\.layer,0\)\.z;\n return encoded\*encoded;/,
  )
  assert.doesNotMatch(draw, /pagedShadowLocalFactor|pagedShadowMaskLaneOf|pagedShadowSunMask/)
  assert.match(draw, /var<uniform> perLight:PerLightRecord;/)
})

test('the one-light local pass lights the light of its record directly, no walk of the cell’s list, reading the packed mask as the whole loop does', () => {
  const batched = functionsOf(wgslModule(localPassWgsl(KEY, CLASS)), ['localLighting'])
  const module = wgslModule(localPassWgsl(KEY, CLASS, { loop: 'one' }))
  const one = functionsOf(module, ['localLighting'])
  // The batched loop's term, on the record's rank: the same call the loop makes of a listed light.
  const term = batched
    .match(/declaredLight\(rank,[^;]*;/)![0]
    .replace('declaredLight(rank,', 'declaredLight(perLight.rank,')
  assert.ok(one.includes(`return ${term.replace(/;$/, '')};`), 'the one light term of the record')
  assert.doesNotMatch(one, /for\(|listedLight|listedDrawn|isSun/, 'no walk of the list')
  assert.match(module, /var<uniform> perLight:PerLightRecord;/)
  assert.match(
    module,
    /pagedShadowMaskAt\(coord,record\);/,
    'the lane is found in the pixel’s cell',
  )
  assert.doesNotMatch(module, /pagedShadowPerLightMask/)
  assert.doesNotMatch(wgslModule(localPassWgsl(KEY, CLASS)), /PerLightRecord/)
})

/** The lit frames of a lobeless lighting, drawn with and without the per-light lights, and the frame entry's ask of their path
 *  (`askPerLight`, as `askPerLightLights` makes it). */
async function frames() {
  const made = await lobelessLighting()
  const { gpu, draw, lighting } = made
  const { perLight, packed, projected } = perLightLights(gpu)
  const frame = (lights?: PerLightLights) =>
    frameOf(gpu, () => draw({ lobeless: true, perLight: lights }))
  const ask = (lights: PerLightLights) =>
    lighting.askPerLight({ lights: {} as GPUBuffer, lobeless: true }, !lights.mask)
  return { ...made, perLight, packed, frame, ask, compiling: () => void (projected.ready = false) }
}

test('without per-light lights the lit image is one pass: the indirect light, the suns, the local lights', async () => {
  const { frame } = await frames()
  const { loads, labels } = await frame()
  assert.deepEqual(loads, ['clear'])
  assert.deepEqual(kindsOf(labels[0]), ['INDIRECT', 'SUN', 'LOCAL'])
  assert.equal(labels[0].filter((label) => /UNBATCHED|PER_LIGHT/.test(label)).length, 0)
})

test('with them, each light is drawn after its mask in a pass of its own, the indirect light in the pass of the batched ones', async () => {
  const { frame, ask, perLight, device } = await frames()
  // The pipelines of the path compile once the frame's entry asks them: a frame that finds them missing is lit as the batched path
  // lights it, one pass, every local light by the whole loop, no mask encoded and no light drawn alone.
  const waiting = await frame(perLight)
  assert.deepEqual(waiting.order, [`render ${SURFACE_COLOUR_PASS}`], 'no mask is encoded')
  assert.deepEqual(waiting.loads, ['clear'])
  assert.deepEqual(kindsOf(waiting.labels[0]), ['INDIRECT', 'SUN', 'LOCAL'])
  ask(perLight)
  await pipelinesSettled(device)
  const { order, loads, labels } = await frame(perLight)
  const colour = `render ${SURFACE_COLOUR_PASS}`
  assert.deepEqual(order, [colour, 'mask 0', colour, 'mask 1', colour])
  assert.deepEqual(loads, ['clear', 'load', 'load'])
  assert.deepEqual(
    kindsOf(labels[0]),
    ['INDIRECT', 'SUN', 'LOCAL_UNBATCHED'],
    'the indirect light and the batched lights, without the shadowed',
  )
  assert.deepEqual(kindsOf(labels[1]), ['PER_LIGHT'])
  assert.deepEqual(kindsOf(labels[2]), ['PER_LIGHT'])
})

test('lights that read the packed mask are drawn one after the other in the pass of the batched ones, with no mask between them', async () => {
  const { frame, ask, packed, device } = await frames()
  ask(packed)
  await pipelinesSettled(device)
  const { order, loads, labels } = await frame(packed)
  assert.deepEqual(
    order,
    [`render ${SURFACE_COLOUR_PASS}`],
    'no mask is encoded and the pass is not ended',
  )
  assert.deepEqual(loads, ['clear'])
  assert.deepEqual(kindsOf(labels[0]), ['INDIRECT', 'SUN', 'LOCAL_UNBATCHED', 'LOCAL_ONE'])
  assert.equal(labels[0].filter((label) => /_LOCAL_ONE_/.test(label)).length > 0, true)
  assert.equal(labels[0].filter((label) => /PER_LIGHT/.test(label)).length, 0)
})

test('while the lights’ projection compiles the frame is lit as the batched path lights it: no mask encoded, no per-light draw', async () => {
  const { frame, ask, perLight, device, compiling } = await frames()
  ask(perLight)
  await pipelinesSettled(device)
  compiling()
  const { order, loads, labels } = await frame(perLight)
  assert.deepEqual(order, [`render ${SURFACE_COLOUR_PASS}`], 'no mask is encoded')
  assert.deepEqual(loads, ['clear'])
  assert.deepEqual(kindsOf(labels[0]), ['INDIRECT', 'SUN', 'LOCAL'])
})

test('the steps of the lit image: the indirect light first, then the batched lights, the per-light draws after the local lights, the views apart', () => {
  assert.deepEqual(litSteps(0), ['indirect', 'suns', 'locals'])
  assert.deepEqual(litSteps(3, 2), ['indirect', 'suns', 'locals', 0, 1])
  assert.deepEqual(litSteps(2, 2), ['visibility'], 'the shadows’ view lights nothing one by one')
  assert.deepEqual(litSteps(1, 2), ['indirect'])
  assert.equal(litSteps(0, 2), litSteps(0, 2), 'one order for a count, held')
})
