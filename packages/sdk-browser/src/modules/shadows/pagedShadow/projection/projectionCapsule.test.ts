// The local lights' one-pass projection reads the body shadows only in the program that asks: without them its text is the one it always was.
import test from 'node:test'
import assert from 'node:assert/strict'
import { pagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import {
  pagedShadowLocalsProjectionWgsl,
  PAGED_SHADOW_PROJECTION_BINDING,
} from './projectionWgsl.ts'

const layout = pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 127, sunMapCapacity: 35 })

test('the capsule cut adds one binding and one min where a light’s share is packed, and only there', () => {
  const plain = pagedShadowLocalsProjectionWgsl(layout, 'r32uint')
  assert.equal(plain, pagedShadowLocalsProjectionWgsl(layout, 'r32uint', 'gbuffer', false))
  assert.ok(!plain.includes('pagedShadowCapsule'))
  const capsule = pagedShadowLocalsProjectionWgsl(layout, 'r32uint', 'gbuffer', true)
  assert.ok(
    capsule.includes(
      `@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.capsule}) var pagedShadowCapsule:texture_2d_array<f32>;`,
    ),
  )
  assert.ok(capsule.includes('share=min(share,held*held)'))
  assert.equal((capsule.match(/pagedShadowCapsule/g) ?? []).length, 3)
})
