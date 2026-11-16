// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { heldGroup } from '../../../../gpu/bind/bindIdentity.ts'
import { groupExtras, passGroupFor } from './projectionPass.ts'

// A projection pass's group, asked again over the same resources — a light's of the per-light path
// at each light — is found allocating nothing: its extras written into one record emptied for each
// ask (`groupExtras`), where each ask made one and the group's ask a second.

test('a pass group asked again over the same resources is found allocating nothing', () => {
  let made = 0
  const device = { createBindGroup: () => ({ made: ++made }) } as unknown as GPUDevice
  const state = { uniform: {}, blueNoiseView: {} } as never
  const hizDepth = { resources: [{}, {}, {}] } as never
  const source = { depth: {}, normalRough: {}, flags: {}, subsurface: {}, lobes: {} } as never
  const held = heldGroup()
  const layout = {} as GPUBindGroupLayout,
    mask = {} as GPUTextureView,
    records = {} as GPUBuffer,
    hairShadow = {} as GPUTextureView
  const ask = () => {
    const extras = groupExtras()
    extras.perLight = records
    extras.hairShadow = hairShadow
    return passGroupFor(device, state, held, layout, hizDepth, source, mask, extras)
  }
  const group = ask()
  assert.equal(made, 1)
  let other = 0
  const bytes = grown(() => {
    if (ask() !== group) other++
  }, [passGroupFor, groupExtras])
  assert.deepEqual([other, made], [0, 1], 'the same group, none made again')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} asks`)
})
