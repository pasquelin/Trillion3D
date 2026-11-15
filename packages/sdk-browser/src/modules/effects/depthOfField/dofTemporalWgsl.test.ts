// The depth of field's temporal accumulation (`dofTemporalWgsl.ts`), read from the shipped text:
// its colour is handed to its half float history already cut to a half float's bits, so every
// device stores the value its draw rounded to (`ditherIntoFloat`, whose rounding
// `colorSpaceWgsl.test.ts` runs).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { wgslSource } from '../../../../../math/src/wgsl/source.fixture.ts'
import { dofTemporalShader } from './dofTemporalWgsl.ts'

test('the accumulated colour is rounded into its half float history and cut to its ten bits before its store', () => {
  assert.match(
    wgslSource(dofTemporalShader()),
    /rgb=cutToFloat\(ditherFloat\(rgb,frameRandom\(h,view\.counts\.z\)\.x,vec3f\(0\.000976562500,0\.000976562500,0\.000976562500\)\),vec3u\(0xffffe000u,0xffffe000u,0xffffe000u\)\);\n textureStore\(colorOut,h,vec4f\(rgb,alpha\)\);/,
  )
})
