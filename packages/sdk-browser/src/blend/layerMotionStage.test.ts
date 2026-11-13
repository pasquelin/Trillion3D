// The layers' motion stage (`fsBlendMoved`, `layerStagesWgsl.ts`) in the shipped blend program: the
// item's rank in the stage's fourth flat word (`ITEM_WORD`), the motion read at it (`layerMotionOf`),
// the layer covering wherever its opacity is above none — whether the history follows it is the
// temporal pass's share rule alone —, its own group past every binding of the reflections' group;
// none in a program that sorts its layers per pixel.
import test from 'node:test'
import assert from 'node:assert/strict'
import { blendShader } from './shader.ts'
import {
  LAYER_MOTION_BINDINGS,
  LAYER_MOTION_GROUP,
  LAYER_MOTION_ITEMS,
  LAYER_MOTION_UNIFORM_BYTES,
  LAYER_MOTION_WGSL,
} from './layerMotionWgsl.ts'
import { wgslSource } from '../../../math/src/wgsl/source.fixture.ts'
import { NO_LAYER_MOTION } from './responsive.ts'

test('the blend program draws the motion each layer drew, read at its item, covering wherever its opacity is above none', () => {
  const text = blendShader({})
  assert.match(text, /@fragment fn fsBlendMoved\(in:VSOut,@builtin\(front_facing\) front:bool\)->Moved/)
  assert.ok(text.includes('let motion=layerMotionOf(in.view,in.words.w);'))
  // A window of opacity 0.3 whose reflection adds 0.7 of the pixel's light covers it: the temporal
  // pass follows its motion there (`followedVector.test.ts`, the cabin held at a share above a half).
  assert.ok(text.includes('return Moved(vec4f(motion,0.0,select(0.0,1.0,opacity>0.0)));'))
  assert.ok(text.includes('out.words.w=slot.x&'), "the vertex stage hands over the item's rank")
  assert.match(text, /struct Moved\{@location\(0\) motion:vec4f,\}/)
  for (const [name, binding] of Object.entries(LAYER_MOTION_BINDINGS))
    assert.ok(
      text.includes(`@group(${LAYER_MOTION_GROUP}) @binding(${binding})`),
      `${name} at its binding`,
    )
})

test("a layer's motion is the step between its point in the last image and in this one, none told where its matrix is zeros", () => {
  const text = wgslSource(LAYER_MOTION_WGSL)
  // The item's matrix takes the point to where it stood, the last image's view-projection to its clip
  // space: one matrix an item, the view's once, all in one uniform — no storage buffer beside the
  // eight the blends' fragment stage holds —, an item past what it holds told none.
  assert.ok(
    text.includes(
      `struct LayerMotionView{now:mat4x4f,before:mat4x4f,render:vec4f,steps:array<mat4x4f,${LAYER_MOTION_ITEMS}>}`,
    ),
  )
  assert.ok(text.includes(`var<uniform> layerMotionView:LayerMotionView;`))
  assert.doesNotMatch(text, /var<storage/)
  assert.ok(text.includes(`if(item>=${LAYER_MOTION_ITEMS}u){return vec2f(${NO_LAYER_MOTION}.0);}`))
  assert.ok(text.includes('let before=layerMotionView.before*(layerMotionView.steps[item]*vec4f(world,1.0));'))
  assert.ok(LAYER_MOTION_UNIFORM_BYTES <= 65536, 'within the uniform binding every device grants')
  assert.ok(text.includes(`if(before.w<=0.0){return vec2f(${NO_LAYER_MOTION}.0);}`))
  assert.ok(text.includes('let now=layerMotionView.now*vec4f(world,1.0);'))
  assert.ok(
    text.includes(
      'return (now.xy/now.w-before.xy/before.w)*vec2f(0.5,-0.5)*layerMotionView.render.xy;',
    ),
  )
})
