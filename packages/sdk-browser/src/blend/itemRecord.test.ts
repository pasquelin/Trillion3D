// The blend item record is one field table (`items.ts`): the WGSL struct, its size and the words the
// writer fills are made of it. The struct is the very text the shaders compiled, and each field's
// word is where WGSL's struct rules put it — a vec2 on an even word, a vec4 and the matrix on a
// multiple of four, the record rounded to four words.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BLEND_COPY_ITEM_WGSL, BLEND_ITEM_WGSL, BLEND_ITEM_WORDS, blendItemWords } from './items.ts'
import { fieldLayout } from '../gpu/core/fieldLayout.ts'
import { followsItemLayout } from './resources.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { BLEND_ITEM_SHIPPED } from './itemLayout.fixture.ts'
import { wgslSource } from '../../../math/src/wgsl/source.fixture.ts'

test('the item record table yields the shipped struct and its WGSL offsets', () => {
  // Its world, first vertex, flags and deformation, its surface's record by rank — none of its
  // surface's values, which the material table holds once (`../materials/table/materialTable.ts`) —,
  // the words of its offset a page row carries (`PageInfo.wpo` and the three beside it), and its
  // root's placement, at which the layers' motion reads its poses (`layerMotionWgsl.ts`).
  assert.equal(
    wgslSource(BLEND_ITEM_WGSL),
    'struct BlendItem{world:mat4x4f,vertexBase:u32,flags:u32,deform:u32,material:u32,wpo:u32,wpoDisableSq:f32,wpoMost:f32,placement:u32,wpoCentre:vec3f,opacityClip:f32,}',
  )
  assert.equal(BLEND_ITEM_WORDS, 28)
  // The shipped struct's fields, laid out again by the one table rule the writer's words come from.
  const layout = BLEND_ITEM_SHIPPED
  assert.equal(layout.wgsl, wgslSource(BLEND_ITEM_WGSL))
  assert.equal(layout.words, BLEND_ITEM_WORDS)
  const ITEM = layout.at
  assert.deepEqual(
    [ITEM.world, ITEM.vertexBase, ITEM.flags, ITEM.deform, ITEM.material],
    [0, 16, 17, 18, 19],
  )
  assert.deepEqual(
    [ITEM.wpo, ITEM.wpoDisableSq, ITEM.wpoMost, ITEM.placement, ITEM.wpoCentre],
    [20, 21, 22, 23, 24],
    'the placement in the word the vec3 on a multiple of four leaves before it, the record rounded to four words',
  )
  assert.equal(ITEM.opacityClip, 27, 'in the word the vec3 leaves')
})

test('the copies’ record, the programs’ of a session one of whose graphs reads a copy: the same fields at the same words, the copy’s two beside', () => {
  const copies = wgslSource(BLEND_COPY_ITEM_WGSL)
  assert.equal(
    copies,
    'struct BlendItem{world:mat4x4f,vertexBase:u32,flags:u32,deform:u32,material:u32,wpo:u32,wpoDisableSq:f32,wpoMost:f32,placement:u32,wpoCentre:vec3f,opacityClip:f32,random:f32,fade:u32,}',
  )
  // Its words, as WGSL lays the struct out: the random number and the fade past the clip, the record
  // rounded to 32 words.
  type FieldType = Parameters<typeof fieldLayout>[1][number][1]
  const layout = fieldLayout(
    'BlendItem',
    Array.from(copies.matchAll(/(\w+):(\w+),/g), ([, n, t]) => [n, t as FieldType] as const),
  )
  assert.deepEqual([layout.at.random, layout.at.fade, layout.words], [28, 29, 32])
  for (const [field, word] of Object.entries(BLEND_ITEM_SHIPPED.at))
    assert.equal(layout.at[field as keyof typeof layout.at], word, `${field} where it ever was`)
  // A session whose graphs read no copy keeps the record of 28 words.
  assert.deepEqual(
    [blendItemWords(false), blendItemWords(undefined), blendItemWords(true)],
    [BLEND_ITEM_WORDS, BLEND_ITEM_WORDS, 32],
  )
  assert.equal(BLEND_ITEM_WORDS, 28)
})

test('the records are laid out again where the programs in place read the other record', () => {
  const rt = (words: number, copies: boolean) =>
    ({
      blendState: { itemBuffer: {}, itemWords: words },
      vis: { blendPipelines: { copies } },
    }) as unknown as WebgpuPagesRuntime
  assert.deepEqual(
    [
      followsItemLayout(rt(BLEND_ITEM_WORDS, false)),
      followsItemLayout(rt(BLEND_ITEM_WORDS, true)),
      followsItemLayout(rt(32, true)),
      followsItemLayout(rt(32, false)),
    ],
    [false, true, false, true],
  )
})
