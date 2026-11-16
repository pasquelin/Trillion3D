// Every blend program's entry points hand over at most the sixteen inter-stage variables a device
// grants by default (`maxInterStageShaderVariables`), counted in the shipped text as WebGPU counts
// them: a vertex stage's user outputs and its clip distances' slots (`ceil(n / 4)`); a fragment
// stage's user inputs, and one for each of the front-face flag, the sample index and mask. The
// programs are each variant of what lays a lane past the thirteen every program holds — the fog per
// vertex and the clouds (`reads`), the object's own shadow (`translucentLightVolume` with `objectShadow`),
// the water body's lane (`waterExcludes`) — with or without the sorted translucency (`oit`) and
// each way of cutting at the view's plane (`clipping`): the heaviest, two extras with the front
// face, holds sixteen; the layers' motion pass, whose interpolants keep none of the extras, adds none
// (`vsMovedWgsl`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { blendShader } from './shader.ts'
import { transmitWgsl } from './transmission/transmitWgsl.ts'
import type { Clipping } from '../gpu/core/clipDistances.ts'

/** WebGPU's default `maxInterStageShaderVariables`. */
const DEFAULT_INTER_STAGE = 16
const FLAGS = [false, true]

/** The variables each entry point of `text` hands over or takes, by name. */
function interStage(text: string) {
  const structs = new Map(
    Array.from(text.matchAll(/struct (\w+)\{([^}]*)\}/g), ([, name, body]) => [name, body]),
  )
  const located = (type: string) => (structs.get(type)?.match(/@location\(\d+\)/g) ?? []).length
  const clipSlots = (type: string) => {
    const n = /@builtin\(clip_distances\) \w+:array<f32,(\d+)>/.exec(structs.get(type) ?? '')
    return n ? Math.ceil(Number(n[1]) / 4) : 0
  }
  const counts: [string, number][] = []
  for (const [, name, type] of text.matchAll(/@vertex fn (\w+)\([^{]*\)->(\w+)\{/g))
    counts.push([name, located(type) + clipSlots(type)])
  for (const [, name, params] of text.matchAll(/@fragment fn (\w+)\((.*?)\)(?:->[^{]*)?\{/g)) {
    let count = 0
    for (const param of params.split(/,(?![^(]*\))/)) {
      const builtin = /@builtin\((\w+)\)/.exec(param)?.[1]
      if (builtin)
        count += ['front_facing', 'sample_index', 'sample_mask'].includes(builtin) ? 1 : 0
      else if (param.includes('@location(')) count++
      else count += located(/:\s*(\w+)/.exec(param)?.[1] ?? '')
    }
    counts.push([name, count])
  }
  return counts
}

test("every blend program's entry points hand over no more than the inter-stage variables a default device grants", () => {
  let heaviest = 0,
    motion = 0
  for (const clouds of FLAGS)
    for (const fog of FLAGS)
      for (const shadow of FLAGS)
        for (const water of FLAGS)
          for (const oit of FLAGS)
            for (const clipping of [undefined, 'distance', 'pixel'] as (Clipping | undefined)[]) {
              const reads = { clouds, fog }
              const text = blendShader(
                {},
                {
                  stage: transmitWgsl({}, false, undefined, reads, false, undefined, oit),
                  reads,
                  translucentLightVolume: shadow,
                  objectShadow: shadow ? 'packed' : undefined,
                  waterExcludes: water,
                  oit,
                  clipping,
                },
              )
              const what = `${JSON.stringify({ clouds, fog, shadow, water, oit, clipping })}`
              for (const [entry, count] of interStage(text)) {
                assert.ok(count <= DEFAULT_INTER_STAGE, `${entry} ${what}: ${count}`)
                heaviest = Math.max(heaviest, count)
                if (/Moved$/.test(entry)) motion = Math.max(motion, count)
              }
            }
  // The count's own witness: the heaviest variant meets the limit, the motion pass stays under it.
  assert.equal(heaviest, DEFAULT_INTER_STAGE)
  assert.equal(motion, 15, 'thirteen, its last place and the front face (or the clip distance)')
})
