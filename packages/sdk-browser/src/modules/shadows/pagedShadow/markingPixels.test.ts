// The marking pixel pass: the translucent front layer, the unlit pixels and the water, each in a program of its own. What the marks are
// against the reads is run in `markedReceiver.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PAGED_SHADOW_FRONT_BINDING,
  PAGED_SHADOW_WATER_BINDING,
  pagedShadowPixelPageMarkingWgsl,
} from '../../../lighting/shadows/pagedShadow/markingWgsl.ts'
import { frontStamp } from '../../../lighting/reflections/frontLayer.ts'
import { markingFrontLayer } from './frame/pagedShadowFrontLayer.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { pagedShadowLayout } from '../../../lighting/shadows/pagedShadow/layout.ts'
import { AS_IS_FLAG, UNLIT_FLAG } from '../../../materials/surface/surfaceModelWord.ts'

const layout = pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 63, sunMapCapacity: 18 })
const plain = pagedShadowPixelPageMarkingWgsl(layout),
  front = pagedShadowPixelPageMarkingWgsl(layout, true),
  water = pagedShadowPixelPageMarkingWgsl(layout, false, true),
  both = pagedShadowPixelPageMarkingWgsl(layout, true, true)
const kernelOf = (code: string) => code.slice(code.indexOf('fn pagedShadowMarkPagesFromPixels'))
/** The names of the textures a program binds. */
const texturesOf = (code: string) =>
  [...code.matchAll(/@group\(\d+\) @binding\(\d+\) var (\w+):texture_/g)].map(([, name]) => name)

test('a program binds the layers it marks and no other: a scene without a transparent nor a water reads neither', () => {
  const layers = ['frontDepth', 'frontFlags', 'frontNormals'],
    waters = ['waterDepth', 'waterReceivers']
  const own = texturesOf(plain)
  for (const name of [...layers, ...waters, 'pagedShadowMarkSunsAt', 'pagedShadowReceiverPoint('])
    assert.ok(!plain.includes(name), `the plain program has no ${name}`)
  assert.deepEqual(texturesOf(front), [...own, ...layers])
  assert.deepEqual(texturesOf(water), [...own, ...waters])
  assert.deepEqual(texturesOf(both), [...own, ...layers, ...waters])
  const bindings = [
    ...Object.values(PAGED_SHADOW_FRONT_BINDING),
    ...Object.values(PAGED_SHADOW_WATER_BINDING),
  ]
  assert.equal(new Set(bindings).size, bindings.length)
})

test('the marks write no colour and no depth: the program is a compute pass with no texture to write', () => {
  assert.doesNotMatch(both, /texture_storage|textureStore|@fragment|frag_depth/)
})

test('the surfaces in front are marked before an unlit pixel leaves, the front layer first', () => {
  const kernel = kernelOf(both)
  const layer = kernel.indexOf('pagedShadowMarkTranslucent(coord,svPosition,deviceZ,marginSide);'),
    surface = kernel.indexOf('pagedShadowMarkWater(coord,svPosition,deviceZ,marginSide);'),
    leaves = kernel.indexOf('if(!lit){return;}')
  assert.ok(kernel.indexOf('let deviceZ=') < layer, 'the pixel depth is read first')
  assert.ok(layer > 0 && surface > layer && leaves > surface)
  assert.ok(kernel.indexOf('textureLoad(normalRough') < leaves)
})

test('an unlit or as-is pixel marks no page, as the deferred format leaves unlit pixels out', () => {
  const kernel = kernelOf(plain)
  const skip = `if(surfaceModel<=1u||surfaceModel==${AS_IS_FLAG}u){return;}`
  assert.ok(UNLIT_FLAG <= 1, 'the unlit model is under the skip')
  assert.ok(kernel.includes(skip))
  assert.ok(
    kernel.indexOf('textureLoad(normalRough') < kernel.indexOf(skip),
    'after the depth and the normal are read',
  )
  // The programs with a front layer or water mark those surfaces first, then leave the same pixels.
  assert.ok(both.includes(`let lit=surfaceModel>1u&&surfaceModel!=${AS_IS_FLAG}u;`))
})

test('the marking reads the front layer drawn in its own image, and only that', () => {
  const layer = { drawn: 0 }
  const setup = { translucentShadow: { quality: 1 } },
    run = { frame: 5 }
  const rt = { gpu: { reflection: { front: layer } }, run, setup } as unknown as WebgpuPagesRuntime
  assert.equal(markingFrontLayer(rt), undefined, 'no front pass drawn yet')
  layer.drawn = frontStamp(5)
  assert.equal(markingFrontLayer(rt), layer)
  run.frame = 6
  assert.equal(
    markingFrontLayer(rt),
    undefined,
    'the layer of the image before is not what this one reads',
  )
  layer.drawn = frontStamp(6)
  setup.translucentShadow.quality = 0
  assert.equal(markingFrontLayer(rt), undefined, 'the project traces no translucent shadow')
})
