// The screen probes' young history's words in the frame, admitted on their own after the probes: refused, the bit of the mode word that
// lets the temporal pass set a pixel aside stays down; granted, it is up in that same image, over groups made on the words.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { SCREEN_PROBE_FLAGS as F, SCREEN_PROBE_PARAMS } from '../bounce/screen/screenProbeLayout.ts'
import { probesRuntime } from './screenProbesRuntime.fixture.ts'

/** The flags of the mode word (`mode.z`) the last write into `params` holds. */
function flagsWritten(
  writes: readonly { buffer: unknown; offset: number; data: unknown }[],
  params: unknown,
) {
  const last = writes.filter((write) => write.buffer === params).at(-1)!
  const data = last.data as ArrayBufferView | ArrayBuffer
  const bytes = ArrayBuffer.isView(data)
    ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice()
    : new Uint8Array(data.slice(0))
  return new Uint32Array(bytes.buffer)[SCREEN_PROBE_PARAMS.at.mode + 2 - last.offset / 4]!
}

test('the young history’s words refused leave the bit that sets pixels aside down; granted, it is up in that same image, over groups made on the words', async () => {
  const { h, rt, encode } = await probesRuntime()
  let refuse = true
  // The ledger counts the young history's words alone, and leaves them no room while the view's probes stand.
  installGpuDeviceLedger(h.device, {
    counts: (label) => !!label?.includes('young history'),
    limit: () => (refuse && rt.gpu.screenProbes ? 0 : Number.MAX_SAFE_INTEGER),
  })
  await encode()
  const view = rt.gpu.screenProbes!
  assert.equal(view.young, undefined, 'refused')
  assert.equal(
    flagsWritten(h.writes, view.resources.params) & F.youngHistory,
    0,
    'the bit down: no pixel set aside over the stand-in',
  )
  refuse = false
  const before = h.bindGroups.length
  await encode()
  assert.ok(view.young, 'granted at the next image')
  assert.equal(
    flagsWritten(h.writes, view.resources.params) & F.youngHistory,
    F.youngHistory,
    'the bit up in that image',
  )
  const words = view.resources.youngWords
  assert.ok(
    h.bindGroups
      .slice(before)
      .some((group) =>
        [...(group.entries as Iterable<GPUBindGroupEntry>)].some(
          (entry) => entry.resource === words,
        ),
      ),
    'that image’s groups made over the words',
  )
})
