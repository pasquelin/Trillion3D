// The layers' motion stage in the shipped blend program (`layerStagesWgsl.ts`, `vertexWgsl.ts`): its own
// vertex stage (`vsMoved`) hands down where each point stood in the last image (`layerBefore`), at the
// item's placement — none for a deformed item or one an offset moves —, on the pass's interpolants,
// the stage's own but its extras (`VSMoved`); the fragment reads the motion of it (`layerMotionOf`),
// covering wherever its opacity is above none; its own group past every binding of the reflections'
// group, a uniform both stages read and the two pose tables the vertex stage reads, no storage buffer;
// none of it in a program that sorts its layers per pixel.
import test from 'node:test'
import assert from 'node:assert/strict'
import { blendShader } from './shader.ts'
import { transmitWgsl } from './transmission/transmitWgsl.ts'
import { LAYER_MOTION_BINDINGS, LAYER_MOTION_GROUP, LAYER_MOTION_WGSL } from './layerMotionWgsl.ts'
import { NO_PLACEMENT } from './items.ts'
import { wgslSource } from '../../../math/src/wgsl/source.fixture.ts'

const CLOUDS = { clouds: true, fog: true }

test("the blend program's motion pass takes each point's place in the last image from its own vertex stage, at the item's placement", () => {
  const text = blendShader({}, { stage: transmitWgsl({}, false) })
  assert.match(
    text,
    /@vertex fn vsMoved\(@builtin\(vertex_index\) vertexIndex:u32,@builtin\(instance_index\) instance:u32\)->VSMoved\{/,
  )
  assert.ok(
    text.includes(
      `return vsMovedOf(out,layerBefore(select(it.placement,${NO_PLACEMENT}u,it.deform!=0u||it.wpo!=0u),out.view));`,
    ),
    'deformed or moved by an offset: none',
  )
  assert.ok(text.includes('return vsMovedOf(out,vec4f(0.0));'), 'a dropped lane hands none down')
  for (const kind of ['Blend', 'Transmit']) {
    assert.ok(
      text.includes(
        `@fragment fn fs${kind}Moved(in:VSMoved,@builtin(front_facing) front:bool)->Moved{return fs${kind}MovedBody(sceneVsOut(vsOutOfMoved(in)),front,in.before);}`,
      ),
      kind,
    )
  }
  assert.ok(text.includes('let motion=layerMotionOf(in.view,before);'))
  // A window of opacity 0.3 whose reflection adds 0.7 of the pixel's light covers it: the temporal
  // pass follows its motion there (`followedVector.test.ts`, the cabin held at a share above a half).
  assert.ok(text.includes('return Moved(vec4f(motion,0.0,select(0.0,1.0,opacity>0.0)));'))
  assert.match(text, /struct Moved\{@location\(0\) motion:vec4f,\}/)
  for (const [name, binding] of Object.entries(LAYER_MOTION_BINDINGS))
    assert.ok(
      text.includes(`@group(${LAYER_MOTION_GROUP}) @binding(${binding})`),
      `${name} at its binding`,
    )
  assert.ok(!text.includes('out.words.w'), 'no item rank handed to the fragments')
})

test("the motion pass's interpolants are the stage's but its extras, the point's last place in the first extra's location; its vertex stage works out no extra", () => {
  const text = blendShader({}, { stage: transmitWgsl({}, false, undefined, CLOUDS), reads: CLOUDS })
  const struct = (name: string) => new RegExp(`struct ${name}\\{([^}]*)\\}`).exec(text)![1]
  const locations = (name: string) => struct(name).match(/@location\(\d+\)/g)!.length
  assert.equal(locations('VSOut'), 15, 'the colour: two extras')
  assert.equal(locations('VSMoved'), 14, 'the motion: none, its last place beside')
  assert.match(struct('VSMoved'), /@location\(13\) before:vec4f,$/)
  const vertex = /@vertex fn vsMoved\([^]*?\n\}/.exec(text)![0]
  for (const extra of ['fogLaidFar', 'cloudShadeAt', 'extras0', 'extras1'])
    assert.ok(!vertex.includes(extra), extra)
})

test('the motion read is one uniform and two pose tables, no storage buffer, no table of items', () => {
  const text = wgslSource(LAYER_MOTION_WGSL)
  assert.ok(
    text.includes(
      'struct LayerMotionView{now:mat4x4f,before:mat4x4f,render:vec4f,eye:vec4f,exactEye:array<vec4u,2>}',
    ),
  )
  assert.doesNotMatch(text, /var<storage/)
  assert.match(
    text,
    new RegExp(`@binding\\(${LAYER_MOTION_BINDINGS.worlds}\\) var worlds:texture_2d_array<u32>`),
  )
  assert.match(
    text,
    new RegExp(
      `@binding\\(${LAYER_MOTION_BINDINGS.previous}\\) var previous:texture_2d_array<u32>`,
    ),
  )
})

test('a program that sorts its layers per pixel holds no motion vertex stage nor its interpolants', () => {
  const sorted = blendShader(
    {},
    { oit: true, stage: transmitWgsl({}, false, undefined, undefined, false, undefined, true) },
  )
  for (const gone of ['vsMoved', 'VSMoved', 'layerBefore', 'layerMotionView'])
    assert.ok(!sorted.includes(gone), gone)
})
