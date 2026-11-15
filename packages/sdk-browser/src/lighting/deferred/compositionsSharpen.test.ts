// The lit chain's sharpening a pipeline drops (`SHARPENS`): the pipelines a frame that does not
// sharpen composes with, and the shader's own tests those pipelines stand for. The rest of the
// compositions is read in `compositions.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createCompositions } from './compositions.ts'
import { pipelinesSettled } from './compileLedger.ts'
import { CONTRACT_COMPOSITIONS, UNLIT_COMPOSITIONS } from './shaders.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'

// The lit chain's sharpening at a strength of 0 — the default (`DEFAULT_SHARPNESS`) — is a branch
// no pixel takes: the pipeline told so compiles none of it; at the display's size and with no
// fringe it is the image's own, every test dropped. An unlit program declares no sharpening: it
// keeps its pipelines whatever the frame answers, and is never handed the constant.
test('a frame that does not sharpen composes with the pipeline that drops the sharpening, a lit one alone', async () => {
  const { device } = fakeDevice()
  const lit = await createCompositions(device, CONTRACT_COMPOSITIONS, 'LIT')
  lit.composesFinish(() => assert.fail('compiles'))
  await new Promise((resolve) => setTimeout(resolve))
  const fragment = (made: unknown) => (made as GPURenderPipelineDescriptor).fragment!
  const every = lit.pipeline('flagless', true, 'present')
  assert.equal(lit.pipeline('flagless', true, 'present', true, true, false), every, 'compiling')
  assert.equal(lit.canvas('flagless', true, false, false, false), undefined, 'compiling')
  await pipelinesSettled(device)
  const unsharpened = lit.pipeline('flagless', true, 'present', true, true, false)
  assert.notEqual(unsharpened, every)
  assert.deepEqual(fragment(unsharpened).constants, { UPSCALES: 1, FRINGES: 1, SHARPENS: 0 })
  const canvas = lit.canvas('flagless', true, false, false, false)
  assert.deepEqual(fragment(canvas).constants, { UPSCALES: 0, FRINGES: 0, SHARPENS: 0 })
  lit.canvas('flagless', true, false, false, true)
  await pipelinesSettled(device)
  const sharpened = lit.canvas('flagless', true, false, false, true)
  assert.notEqual(sharpened, canvas, 'a pipeline of its own')
  assert.deepEqual(fragment(sharpened).constants, { UPSCALES: 0, FRINGES: 0, SHARPENS: 1 })
  // An unlit program keeps its own pipelines, and drops the source's test with no other constant.
  const unlit = await createCompositions(device, UNLIT_COMPOSITIONS, 'UNLIT')
  const plain = unlit.pipeline('flagless', false, 'draw')
  assert.equal(unlit.pipeline('flagless', false, 'draw', true, true, false), plain)
  unlit.pipeline('flagless', false, 'draw', false, true, false)
  await pipelinesSettled(device)
  assert.equal(unlit.pipeline('flagless', false, 'draw', true, true, false), plain, 'compiled')
  assert.deepEqual(
    fragment(unlit.pipeline('flagless', false, 'draw', false, true, false)).constants,
    { UPSCALES: 0 },
  )
})

// The frame tells the pipeline the answers of its uniforms' tests in JavaScript: the words those
// read and the tests the shader makes of them must stay one test (`writeSource`, `fringeOn`,
// `sharpens`, the last pinned on the word in `view.test.ts`).
test('the tests a pipeline drops are the shader’s own: the source at the display’s size, the fringe’s word, the sharpening’s strength', () => {
  const finishing = CONTRACT_COMPOSITIONS.finish.flagless
  assert.match(finishing, /fn fringeActive\(\)->bool\{return finish\.fringe\.w!=0\.0;\}/)
  assert.match(finishing, /if\(!FRINGES\|\|!fringeActive\(\)\)\{return sourceValue\(at\);\}/)
  for (const code of [finishing, CONTRACT_COMPOSITIONS.plain.flagless]) {
    assert.match(
      code,
      /if\(!UPSCALES\|\|all\(view\.source\.xy==vec2f\(1\.0\)\)\)\{return textureLoad\(hdr,vec2i\(at\),0\);\}/,
    )
    // The strength is the viewport's fourth word, and the sharpening the one path past this test.
    assert.match(code, /let strength=view\.viewport\.w;/)
    assert.match(
      code,
      /if\(!SHARPENS\|\|strength==0\.0\|\|view\.viewport\.z!=0\.0\)\{return composeAt\(at,value,gain\);\}/,
    )
    assert.equal(code.match(/composeAt\(at,/g)?.length, 2, 'the test, and the sharpened pixel')
  }
  assert.doesNotMatch(UNLIT_COMPOSITIONS.plain.flagless, /SHARPENS/, 'an unlit one has none')
})
