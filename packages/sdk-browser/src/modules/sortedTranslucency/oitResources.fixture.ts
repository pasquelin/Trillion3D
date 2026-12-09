// The sorted translucency pool's session on a fake device, shared by the buffers' tests.
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { dropSubmitted, openEncoder } from '../../gpu/core/frameRetire.ts'
import { BUDGET_EXCEEDED } from '../../gpu/core/ledgerBooks.ts'
import { oitPoolWords } from '../../blend/oit/oitLayout.ts'
import { disposeOit, oitBuffersAwaited, oitBuffersOf } from './oitResources.ts'
import type { LandingGate } from '../../lighting/deferred/compileLedger.ts'

export const PIXELS = 10_000
export const SAMPLES = 4
const POOL = 'Trillion3D sorted translucency pool'

/** A device whose pool buffers above `limit` bytes are refused, as `how` says; the warnings it is told of are counted, and the causes its answers
 *  draw the view again by, unless they go to `gate`. */
export function session(
  limit: number,
  how: 'oom' | 'throw' | 'budget' = 'oom',
  gate?: LandingGate,
) {
  const refusing = { limit }
  const gpu = fakeDevice({
    refuse: (descriptor) =>
      descriptor.label === POOL && (descriptor as GPUBufferDescriptor).size > refusing.limit
        ? how === 'budget'
          ? undefined
          : how
        : undefined,
  })
  if (how === 'budget') {
    const create = gpu.device.createBuffer.bind(gpu.device)
    Object.assign(gpu.device, {
      createBuffer(descriptor: GPUBufferDescriptor) {
        if (descriptor.label === POOL && descriptor.size > refusing.limit)
          throw Object.assign(new Error('budget'), { code: BUDGET_EXCEEDED })
        return create(descriptor)
      },
    })
  }
  const warnings: string[] = []
  const diagnostics: string[] = []
  const causes: number[] = []
  const host = {
    diag: { engineDiagnostic: (phase: string) => void diagnostics.push(phase) },
    run: { gate: gate ?? { resourcesChanged: (cause: number) => void causes.push(cause) } },
  } as Parameters<typeof oitBuffersOf>[5]
  const warn = console.warn
  console.warn = (text: string) => void warnings.push(text)
  const owner = {}
  const encode = () => openEncoder(gpu.device, () => gpu.device.createCommandEncoder())
  /** One image: a new encoder, the buffers asked for it, the answers of the device awaited. */
  const image = async () => {
    const encoder = encode()
    const buffers = oitBuffersOf(gpu.device, owner, encoder, PIXELS, SAMPLES, host)
    for (let wait = 0; wait < 6; wait++) await new Promise((resolve) => setImmediate(resolve))
    dropSubmitted(encoder)
    return buffers
  }
  const finish = () => {
    console.warn = warn
    disposeOit(gpu.device, owner)
  }
  return { gpu, owner, warnings, diagnostics, causes, host, refusing, image, encode, finish }
}

export const poolBytes = (nodes: number) => oitPoolWords(PIXELS, SAMPLES, SAMPLES, nodes) * 4

/** The buffers the session holds once the first grant is adopted. */
export async function started(s: ReturnType<typeof session>) {
  assert.equal(await s.image(), undefined)
  const buffers = await s.image()
  assert.ok(buffers)
  return buffers
}

const HEAD = 'Trillion3D sorted translucency head'
export const settle = async () => {
  for (let wait = 0; wait < 8; wait++) await new Promise((resolve) => setImmediate(resolve))
}
/** One image of `pixels` pixels drawn with `owner` (the session's own, else a view's group): a new
 *  encoder, the buffers asked for it, the device's answers awaited. */
export async function imageAt(
  s: ReturnType<typeof session>,
  pixels: number,
  owner: Parameters<typeof oitBuffersOf>[1] = s.owner,
) {
  const encoder = s.encode()
  const buffers = oitBuffersOf(s.gpu.device, owner, encoder, pixels, SAMPLES, s.host)
  const awaited = oitBuffersAwaited(owner)
  await settle()
  dropSubmitted(encoder)
  return { buffers, awaited }
}

/** The head buffers made and destroyed on a device, counted by their label. */
export function headsOf(s: ReturnType<typeof session>) {
  let made = 0
  const create = s.gpu.device.createBuffer.bind(s.gpu.device)
  Object.assign(s.gpu.device, {
    createBuffer(descriptor: GPUBufferDescriptor) {
      if (descriptor.label === HEAD) made++
      return create(descriptor)
    },
  })
  return {
    made: () => made,
    destroyed: () => s.gpu.destroyed.filter((resource) => resource.label === HEAD).length,
  }
}
