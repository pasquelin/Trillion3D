// What one depth of field holds between images (`dofHeld.ts`), driven as the kind draws one: a
// lens animated image by image stopped the world's drawing ("Cannot set properties of undefined"),
// its groups kept by slot with none at the first (`gpu/bind/bindIdentity.ts`).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DepthOfField } from '../../../../../sdk-core/src/world/effect/depthOfField.ts'
import { DEPTH_OF_FIELD_RULES } from '../../../../../sdk-core/src/contracts/depthOfFieldRules.ts'
import { resolveSettings } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import type { ResolveFrame } from '../webgpuKinds.ts'
import { fitHistory, markDrawn } from './dofHistory.ts'
import { newHeld, planOf, stepsOf, writeUniforms, type Held } from './dofHeld.ts'
import { commitSubmitted, dropSubmitted } from '../../../gpu/core/frameRetire.ts'

/** Whatever the GPU is asked for: itself, called, read or built, a number where one is read. */
const anything: unknown = new Proxy(function () {}, {
  get: (_target, key) =>
    key === 'then' ? undefined : key === Symbol.toPrimitive ? () => 1 : anything,
  apply: () => anything,
  construct: () => anything as object,
})
const gpu = anything as GPUDevice & GPUTextureView
Object.assign(globalThis, {
  GPUBufferUsage: anything,
  GPUTextureUsage: anything,
  GPUShaderStage: anything,
})

const SETTINGS = resolveSettings(DEPTH_OF_FIELD_RULES, {})
const KIT = { device: gpu, programs: anything as never }

/** A 320 × 180 image, a 40-degree field, accumulated in time or not. */
const frameOf = (temporal: boolean) =>
  ({
    size: [320, 180],
    extent: [320, 180],
    display: [320, 180],
    render: [320, 180],
    camera: { projection: [1.5, 0, 0, 0, 0, 2.7], perspective: true, near: 0.1, exposure: 1 },
    temporal: { active: temporal, cut: false, jitter: [0, 0], slot: 0 },
    depth: gpu,
    vectors: gpu,
  }) as unknown as ResolveFrame

/** One image of `pass` as the kind draws it (`webgpuDepthOfField.ts`): its plan, its images, its
 *  history, its uniforms and its steps; whether the plan kept the groups of the image before. */
function draw(held: Held, pass: DepthOfField, frame: ResolveFrame) {
  const before = held.groups
  const plan = planOf(held, pass, frame, SETTINGS)
  const kept = before === plan.groups
  if (plan.idle) return kept
  held.targets.ensure(plan)
  fitHistory(gpu, held, plan)
  writeUniforms(gpu, held, frame, pass, SETTINGS, false)
  stepsOf(KIT, held, frame, gpu, gpu, false)
  markDrawn(held, plan, frame)
  return kept
}

// The editor's shot, the focus pulled from 15 m to 0.4 m image by image. The lens alone moves: the
// plan is made again and keeps its groups, each made for an identity of what they name; under a
// metre the background is blurred too, and the groups are made again, then kept as the pull goes on.
test('a lens animated image by image keeps drawing, accumulated in time or not', () => {
  for (const temporal of [false, true]) {
    const held = newHeld(gpu)
    const pass = new DepthOfField({ focusDistance: 15, aperture: 2 })
    const frame = frameOf(temporal)
    const kept: boolean[] = []
    for (let image = 0; image <= 29; image++) {
      pass.focusDistance = 15 * 0.88 ** image
      kept.push(draw(held, pass, frame))
    }
    assert.ok(kept.slice(1).includes(false), `${temporal}: the groups made again in the pull`)
    assert.ok(kept.at(-1), `${temporal}: and kept after, the lens alone moving: ${kept}`)
    assert.ok([...held.made].every(Boolean), `${temporal}: groups for each identity, none missing`)
  }
})

// The bokeh tables are filled for a bokeh once the frame whose passes fill them is submitted
// (`commitOnSubmit`): a frame dropped filled nothing, and the next image fills them again — where the
// bokeh was recorded as the passes were encoded, tables just made, blank, or of the bokeh before
// were drawn through until the lens moved again.
test('the bokeh tables a frame dropped was to fill are filled by the next image', () => {
  const held = newHeld(gpu)
  const plan = planOf(held, new DepthOfField({ focusDistance: 2 }), frameOf(false), SETTINGS)
  held.targets.ensure(plan)
  const { bokeh } = plan
  assert.equal(held.targets.tablesStale(bokeh), true, 'the tables of its blades made, unfilled')
  const dropped = {} as GPUCommandEncoder
  held.targets.tablesBuilt(dropped, bokeh)
  assert.equal(held.targets.tablesStale(bokeh), false, 'filled for the passes after them')
  dropSubmitted(dropped)
  assert.equal(held.targets.tablesStale(bokeh), true, 'no pass filled them: filled again')
  const submitted = {} as GPUCommandEncoder
  held.targets.tablesBuilt(submitted, bokeh)
  commitSubmitted(submitted)
  assert.equal(held.targets.tablesStale(bokeh), false, 'filled for its bokeh')
})
