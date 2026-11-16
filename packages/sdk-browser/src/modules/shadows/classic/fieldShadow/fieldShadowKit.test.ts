import assert from 'node:assert/strict'
import test from 'node:test'
import {
  cascadeSuns,
  createCascadeSuns,
  sameRun,
  writeParams,
  type CascadeSun,
} from './fieldCascadeSuns.ts'
import type { FieldKit, PreparedField } from './fieldShadowKit.ts'
import { PAGED_SHADOW_DEFAULT_SHADOWS } from '../../../../lighting/shadows/pagedShadow/mapSettings.ts'
import type { PagedShadowFrame } from '../../pagedShadow/frame/pagedShadowProject.ts'
import type { SceneLight } from '../../../../../../sdk-core/src/scene/light/contracts.ts'

const sun = (far = 100): CascadeSun => ({
  block: 0,
  layer: 0,
  cascade: {
    near: 1,
    far,
    fadePlane: 90,
    fadeLength: 10,
    nearFadeLength: 0,
    centre: 50,
    radius: 60,
  },
  tanLight: 0.01,
  toLight: [0, 1, 0],
  traceDistance: 150,
  startOffset: 0.5,
  fadeNear: 0,
})
const prepared = { stamp: [1, 2, 640, 360, 0], suns: [sun()], count: 1 } as unknown as PreparedField

test('the lists stand while the stamp and the suns are the same numbers', () => {
  assert.equal(sameRun(prepared, [1, 2, 640, 360, 0], [sun()]), true)
})

test('a stamp, a cascade or a direction that moved makes the lists again', () => {
  assert.equal(sameRun(prepared, [1, 3, 640, 360, 0], [sun()]), false)
  assert.equal(sameRun(prepared, [1, 2, 640, 360, 0], [sun(120)]), false)
  assert.equal(sameRun(prepared, [1, 2, 640, 360, 0], []), false)
  const turned = { ...sun(), toLight: [0, 0, 1] as [number, number, number] }
  assert.equal(sameRun(prepared, [1, 2, 640, 360, 0], [turned]), false)
})

test('a sun with the cascade fades its shadow out from the last share of the cascade’s reach, and its uniform says where', () => {
  const light: SceneLight = {
    id: 'sun',
    kind: 'directional',
    color: [1, 1, 1],
    castsShadow: true,
    direction: [0, -1, 0],
    fieldShadowDistance: 600,
    shadowDistanceFadeoutFraction: 0.25,
  }
  const frame = {
    rt: { lights: { store: { light: () => light } } },
    plan: {
      projected: [{ id: 'sun', clipmap: { light: { shadow: true, direction: [0, -1, 0] } } }],
    },
    cam: { near: 0.1 },
  } as unknown as PagedShadowFrame
  const shadows = {
    ...PAGED_SHADOW_DEFAULT_SHADOWS,
    distanceFieldShadowing: true,
    fieldShadowQuality: 1,
  }
  const into = createCascadeSuns()
  assert.equal(cascadeSuns(frame, shadows, 1, [1, 1], into), 1)
  const [found] = into
  // 600 m of reach, its last quarter fading: from 450 m.
  assert.equal(found!.cascade.far, 60000)
  assert.equal(found!.fadeNear, 45000)
  assert.equal(found!.block, 0)
  const words = new Uint32Array(28)
  const kit = { words, floats: new Float32Array(words.buffer) } as unknown as FieldKit
  writeParams(kit, found!, { factor: 1, low: [0, 0], window: [8, 8], forward: [0, 0, 1] })
  assert.equal(kit.floats[19], 450)
})
