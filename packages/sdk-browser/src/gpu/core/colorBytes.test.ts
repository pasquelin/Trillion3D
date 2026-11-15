import test from 'node:test'
import assert from 'node:assert/strict'
import { colorBytesPerSample, holdsColorTargets } from './colorBytes.ts'

test('colour bytes per sample follow WebGPU: each cost aligned to its own alignment, in order', () => {
  // An 8-bit four-channel target costs 8; a 32-bit one aligns to 4 after an 8-bit one.
  assert.equal(colorBytesPerSample(['rgba8unorm']), 8)
  assert.equal(colorBytesPerSample(['r8uint', 'r32uint']), 8)
  assert.equal(colorBytesPerSample(['rgba16float', undefined, 'rg8unorm', 'rgba8unorm']), 18)
  // A two-channel 32-bit target (the TAA resolve's) costs 8, aligned to 4.
  assert.equal(colorBytesPerSample(['r8uint', 'rg32uint']), 12)
  // The blend pass's every target (`blendTargets`): colour, request, share, display layers and the
  // responsiveness, within WebGPU's 32 — the responsive target four channels would cost 38.
  const blend = ['rgba16float', 'r32uint', 'rg8unorm', 'rgba8unorm', 'rgba8unorm'] as const
  assert.equal(colorBytesPerSample([...blend, 'r8unorm']), 31)
  assert.equal(colorBytesPerSample([...blend, 'rgba8unorm']), 38)
  // A format no device renders to without a feature has no cost: a target of it is refused.
  assert.throws(() => colorBytesPerSample(['rgba8snorm']), /no colour byte cost/)
  // The front pass of the lit front layer: its covering depth, flags, normal, lobes and base colour.
  assert.equal(
    colorBytesPerSample(['r32float', 'r32uint', 'rgba16float', 'rgba32uint', 'rgba16float']),
    40,
  )
})

test('a device holds the targets of one pass within its colour bytes a sample, the bound itself included', () => {
  const lit = ['r32float', 'r32uint', 'rgba16float', 'rgba32uint', 'rgba16float'] as const
  // WebGPU's default 32 holds the lit front layer's first four (32), not its five (40); 40 holds them.
  assert.equal(holdsColorTargets({ maxColorAttachmentBytesPerSample: 32 }, lit.slice(0, 4)), true)
  assert.equal(holdsColorTargets({ maxColorAttachmentBytesPerSample: 32 }, lit), false)
  assert.equal(holdsColorTargets({ maxColorAttachmentBytesPerSample: 40 }, lit), true)
})
