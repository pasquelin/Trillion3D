// The ray that avoids the geometry it starts on (`avoidWgsl.ts`): the three modes, the retrace once and the hair past a two-sided hit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SELF_INTERSECTION } from '../../surfaceAtlas/lighting/layout.ts'
import { sceneTraceAvoidWgsl } from './avoidWgsl.ts'

const { text } = sceneTraceAvoidWgsl(2, 0)

test('the modes are cull 0, retrace 1, skip 2 and the retrace is made once', () => {
  assert.deepEqual(SELF_INTERSECTION, { cull: 0, retrace: 1, skip: 2 })
  assert.match(text, /const ST_AVOID_CULL:u32=0u;/)
  assert.match(text, /const ST_AVOID_RETRACE:u32=1u;/)
  assert.match(text, /const ST_AVOID_SKIP:u32=2u;/)
  assert.match(text, /if\(avoid==ST_AVOID_CULL\)\{flags\|=ST_CULL_BACK;\}/)
  assert.match(text, /if\(avoid>=ST_AVOID_SKIP\)\{flags\|=ST_SKIP_NEAR;\}/)
  assert.match(text, /if\(avoid!=ST_AVOID_RETRACE\|\|!hit\.hit\|\|trace==1u\)\{break;\}/)
  // The retrace: from past a two-sided hit nearer than its distance (a hair beyond it) or a back face nearer than its own (at it).
  assert.match(
    text,
    /hit\.distance<stParams\.skipTwoSidedDistance\)\{past=hit\.distance\+0\.01\/100\.0;\}/,
  )
  assert.match(
    text,
    /!hit\.frontFace&&hit\.distance<stParams\.skipBackFaceDistance\)\{past=stParams\.skipBackFaceDistance;\}/,
  )
  assert.match(text, /if\(past<=0\.0\)\{break;\}\n {2}tMin=past;/)
})
