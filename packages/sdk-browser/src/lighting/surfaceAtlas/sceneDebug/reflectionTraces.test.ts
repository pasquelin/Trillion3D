import assert from 'node:assert/strict'
import test from 'node:test'
import { assertProgramAssembles } from '../../../gpu/core/wgslNames.fixture.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { GpuLines } from './gpuLines.ts'
import { createReflectionTraces, reflectionTraceWgsl } from './reflectionTraces.ts'

test('an image staged that traced no reflection draws no ray and reads nothing of the trace', (t) => {
  const { device } = fakeDevice()
  const traces = createReflectionTraces(device)
  t.after(() => traces.dispose(undefined))
  // The module runs, the view holds its lit image, and the image staged traced none: the level
  // 'off', or the trace's code or kernels not yet landed.
  const reflection = {
    lit: { held: { valid: true } },
    frame: { settings: { enabled: false } },
    get traced(): never {
      throw new Error("the trace's grids read")
    },
  }
  const rt = {
    context: {},
    gpu: { reflection, deferred: {} },
    run: { frame: 1 },
  } as unknown as WebgpuPagesRuntime
  const encoder = device.createCommandEncoder()
  assert.equal(traces.encode(rt, encoder, {} as GpuLines, [4, 4], [8, 8]), false)
})

test('the kernel draws the ray of the grid texel under the cursor, its end crossed in yellow, and writes its texel, distance and radiance for the text', () => {
  // the kernel finds the ray of the grid texel under the cursor and draws it, its end crossed in yellow
  {
    assert.match(reflectionTraceWgsl, /fn debugReflectionTraces\(/)
    assert.match(
      reflectionTraceWgsl,
      /if\(query\.cursor\.x<0\.0\|\|query\.cursor\.y<0\.0\)\{return;\}/,
    )
    assert.match(reflectionTraceWgsl, /let g=pixel\/reflectionBlock\(\);/)
    assert.match(reflectionTraceWgsl, /if\(!\(depth>0\.0\)\)\{return;\}/)
    assert.match(
      reflectionTraceWgsl,
      /let end=point\+normalize\(reflectionRayAt\(vec2i\(g\)\)\.xyz\)\*hit;/,
    )
    assert.match(
      reflectionTraceWgsl,
      /gpuLineWorld\(point,end,pack4x8unorm\(vec4f\(saturate\(radiance\),1\.0\)\)\)/,
    )
    assert.match(reflectionTraceWgsl, /gpuLineCross\(end,0\.02,/)
  }
  // the kernel writes the texel, the distance and the radiance for the text
  {
    assert.match(reflectionTraceWgsl, /found\[0\]=vec4f\(vec2f\(g\),2\.0,hit\);/)
    assert.match(reflectionTraceWgsl, /found\[1\]=vec4f\(radiance,0\.0\);/)
  }
})

test("the kernel binds neither the lights nor the lobes' lighting it never reads, and assembles without them", () => {
  assert.doesNotMatch(
    reflectionTraceWgsl,
    /directLights|struct DirectLights|fn setLobes\(|toonTables/,
  )
  assertProgramAssembles(reflectionTraceWgsl)
})
