import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { layoutProblems } from '../../../gpu/core/wgslLayoutMatch.fixture.ts'

export function assertStagesMatchLayout(
  stagesOf: (device: GPUDevice) => object,
  programs: Record<string, string>,
): void {
  const { device, bindGroupLayouts } = fakeDevice()
  const stages = stagesOf(device as unknown as GPUDevice)
  assert.equal(bindGroupLayouts.length, Object.keys(stages).length)
  Object.keys(stages).forEach((name, at) => {
    const entries = bindGroupLayouts[at]!.entries as GPUBindGroupLayoutEntry[]
    assert.deepEqual(layoutProblems(programs[name]!, [entries]), [], name)
  })
}
