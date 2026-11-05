// The scene trace's ray flags: what a ray meets, the sky and the translucent primitives it skips, the faces it culls.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  RAY_TRACING_FLAG_ALL_TRANSLUCENT,
  RAY_TRACING_FLAG_SKY,
  RAY_TRACING_FLAG_TRANSLUCENT,
} from '../../../../../sdk-core/src/contracts/rayTracingAbi.ts'
import { SCENE_TRACE_PROBE } from './sceneTraceProbe.fixture.ts'
import { TRACED_MATERIAL_FLAGS } from '../../reflections/translucency/materialWords.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { wgslConstants } from '../../../materials/texture/shaderRule.fixture.ts'
import { NO_INDEX } from '../../../../../math/src/constants.ts'

/** The probe's translucent-skip function compiled as it is written, with the program's `ST_` constants it reads. */
const skipsTranslucentProgram = () => {
  const body = /fn stSkipsTranslucent\(flags:u32\)->bool\{\n return (.*);\n\}/.exec(
    SCENE_TRACE_PROBE,
  )?.[1]
  assert.ok(body)
  const constants = Object.fromEntries(
    [...SCENE_TRACE_PROBE.matchAll(/const (ST_\w+):u32=(\d+)u;/g)].map(([, name, value]) => [
      name,
      Number(value),
    ]),
  )
  const run = new Function(
    ...Object.keys(constants),
    'stRay',
    'stParams',
    'flags',
    `return ${body.replace(/(\d+)u\b/g, '$1')};`,
  )
  return { constants, run }
}

test('a ray’s flags choose what it meets: the first hit, the front faces, the shadow rules', () => {
  const flag = (name: string, value: number) =>
    assert.match(SCENE_TRACE_PROBE, new RegExp(`const ${name}:u32=${value}u;`))
  // The literals pin the ray flags' ABI on purpose: any-hit 1, cull-front 2, shadow 4.
  flag('ST_ANY_HIT', 1)
  flag('ST_CULL_FRONT', 2)
  flag('ST_SHADOW', 4)
  // An any-hit ray answers the hit alone: its normal is not turned into the world.
  assert.match(SCENE_TRACE_PROBE, /if\(best\.hit&&\(ray\.flags&ST_ANY_HIT\)==0u\)\{/)
  assert.match(SCENE_TRACE_PROBE, /\(stRay\.flags&ST_CULL_FRONT\)!=0u&&front&&!inst\.twoSided/)
  // A mesh translucent whole is left out of every ray; a ray that asks it leaves the other translucent primitives out where the image tests the mesh sections' visibility, and meets them as opaque ones else.
  assert.match(
    SCENE_TRACE_PROBE,
    /fn stSkipsTranslucent\(flags:u32\)->bool\{\n return \(\(flags&ST_ALL_TRANSLUCENT\)!=0u&&\(stRay\.flags&ST_MEET_TRANSLUCENT\)==0u\)\|\|\(\(stRay\.flags&ST_SKIP_TRANSLUCENT\)!=0u&&stParams\.skipsTranslucentSections!=0u&&\(flags&ST_TRANSLUCENT\)!=0u\)\|\|\(\(flags&ST_SKY\)!=0u&&\(stParams\.excludesSky!=0u\|\|\(stRay\.flags&ST_PATH_RAY\)!=0u\)&&\(stRay\.flags&ST_MEET_SKY\)==0u\);/,
  )
  // The translucent primitive left out, unless the ray meets the panes the cards hold (`stLeavesOut`; an HLOD actor's, `sceneTraceWgsl.test.ts`).
  assert.match(SCENE_TRACE_PROBE, /\n if\(stLeavesOut\(w,record,flags\)\)\{return best;\}/)
  assert.match(
    SCENE_TRACE_PROBE,
    /\(stRay\.flags&ST_SHADOW\)!=0u&&\(entry\.mark&ST_CASTS_NO_SHADOW\)!=0u/,
  )
})

test('a sky primitive is left out of every ray but the path tracer’s camera ray while the project excludes the sky', () => {
  const { constants, run } = skipsTranslucentProgram()
  assert.equal(constants.ST_SKY, RAY_TRACING_FLAG_SKY)
  const skips = (flags: number, ray: number, excludesSky: boolean) =>
    run(
      ...Object.values(constants),
      { flags: ray },
      { skipsTranslucentSections: 1, excludesSky: excludesSky ? 1 : 0 },
      flags,
    )
  assert.equal(skips(RAY_TRACING_FLAG_SKY, 0, true), true)
  assert.equal(
    skips(RAY_TRACING_FLAG_SKY, constants.ST_MEET_SKY, true),
    false,
    'a path tracer meets the sky',
  )
  assert.equal(skips(RAY_TRACING_FLAG_SKY, 0, false), false, 'the option off includes it')
  assert.equal(
    skips(RAY_TRACING_FLAG_SKY, constants.ST_PATH_RAY, false),
    true,
    'a path tracer ray that is not the camera’s goes through it, whatever the option',
  )
  assert.equal(
    skips(RAY_TRACING_FLAG_SKY, constants.ST_PATH_RAY | constants.ST_MEET_SKY, false),
    false,
    'the camera’s ray meets it',
  )
  assert.equal(skips(0, 0, true), false)
})

test('a mesh translucent whole is skipped whatever the option, a translucent primitive of a mixed mesh is met as opaque only with it off', () => {
  // The function's own text, run: its constants read from the program, the ray's flags and the option given.
  const { constants, run } = skipsTranslucentProgram()
  const skips = (flags: number, ray: number, option: boolean) =>
    run(
      ...Object.values(constants),
      { flags: ray },
      { skipsTranslucentSections: option ? 1 : 0 },
      flags,
    )
  const [translucent, whole] = [
    RAY_TRACING_FLAG_TRANSLUCENT,
    RAY_TRACING_FLAG_TRANSLUCENT | RAY_TRACING_FLAG_ALL_TRANSLUCENT,
  ]
  const asks = constants.ST_SKIP_TRANSLUCENT
  for (const option of [false, true]) {
    // Translucent whole: out of the rays that ask and of those that do not.
    assert.equal(skips(whole, asks, option), true, `whole, asking, option ${option}`)
    assert.equal(skips(whole, 0, option), true, `whole, not asking, option ${option}`)
    // An opaque primitive is never left out.
    assert.equal(skips(0, asks, option), false, `opaque, option ${option}`)
  }
  // A translucent primitive of a mesh with an opaque one: left out only where the image tests the sections, and the ray asks.
  assert.equal(skips(translucent, asks, true), true)
  assert.equal(skips(translucent, asks, false), false, 'met as opaque with the option off')
  assert.equal(skips(translucent, 0, true), false, 'a ray that does not ask meets it')
})

test('a ray’s flags also cull the back faces, skip the translucent primitives and pass the near hits by', () => {
  const flag = (name: string, value: number) =>
    assert.match(SCENE_TRACE_PROBE, new RegExp(`const ${name}:u32=${value}u;`))
  // The literals pin the ABI on purpose: they follow any-hit 1, cull-front 2, shadow 4.
  flag('ST_CULL_BACK', 8)
  flag('ST_SKIP_TRANSLUCENT', 16)
  flag('ST_SKIP_NEAR', 32)
  flag('ST_MEET_WORLD_SPACE', 64)
  flag('ST_WORLD_SPACE_ROOT', 2048)
  // The back faces of a primitive that is not two-sided, as the front faces are.
  assert.match(SCENE_TRACE_PROBE, /\(stRay\.flags&ST_CULL_BACK\)!=0u&&!front&&!inst\.twoSided/)
  // The near hits: a two-sided primitive's under its distance, a one-sided one's back face under its own; after the ray's tMin.
  assert.match(
    SCENE_TRACE_PROBE,
    /\(stRay\.flags&ST_SKIP_NEAR\)!=0u&&select\(!front&&t<stParams\.skipBackFaceDistance,t<stParams\.skipTwoSidedDistance,inst\.twoSided\)/,
  )
  const triangle = SCENE_TRACE_PROBE.slice(SCENE_TRACE_PROBE.indexOf('fn stTriangle'))
  assert.ok(triangle.indexOf('t<stRay.tMin') < triangle.indexOf('ST_SKIP_NEAR'))
  // A hit passed by was a step of the trace, as one culled is.
  assert.ok(triangle.indexOf('!stStep()') < triangle.indexOf('ST_CULL_BACK'))
  // The translucent primitives are left out by their own flag, not the shadow's.
  assert.doesNotMatch(SCENE_TRACE_PROBE, /shadow&&\(flags&ST_TRANSLUCENT\)/)
})

test('a ray that asks it meets a translucent primitive whose surface the cards hold, and one that does not reads nothing of the table', () => {
  const constants = wgslConstants(SCENE_TRACE_PROBE)
  assert.equal(constants.ST_MEET_CARDED, 65536)
  assert.equal(constants.ST_MATERIAL_CARDED, TRACED_MATERIAL_FLAGS.carded)
  const WORD = 40
  const leavesOut = (ray: number, materialFlags: number, word = WORD) => {
    let asked = 0
    const table: number[] = []
    table[WORD + constants.ST_MATERIAL_FLAGS_AT!] = materialFlags
    const run = shaderRun<{
      stLeavesOut: (placement: number, record: number, flags: number) => boolean
    }>(SCENE_TRACE_PROBE, ['stLeavesOut'], {
      stRay: { flags: ray },
      stTable: table,
      stSkipsTranslucent: () => true,
      stMaskWord: () => (asked++, word),
    })
    return { out: run.stLeavesOut(3, 5, 0), asked }
  }
  const pane =
    TRACED_MATERIAL_FLAGS.worn | TRACED_MATERIAL_FLAGS.translucent | TRACED_MATERIAL_FLAGS.carded
  const blended = TRACED_MATERIAL_FLAGS.worn | TRACED_MATERIAL_FLAGS.translucent
  const mirror = constants.ST_SKIP_TRANSLUCENT! | constants.ST_MEET_CARDED!
  assert.equal(leavesOut(mirror, pane).out, false, 'a mirror ray meets the pane')
  assert.equal(leavesOut(mirror, blended).out, true, 'a surface the cards do not draw is passed')
  assert.equal(leavesOut(mirror, pane, NO_INDEX).out, true, 'an actor naming no material is passed')
  const shadow = leavesOut(constants.ST_SKIP_TRANSLUCENT!, pane)
  assert.equal(shadow.out, true, 'a ray that does not ask passes the pane, as a shadow ray must')
  assert.equal(shadow.asked, 0, 'and reads nothing of the table')
})
