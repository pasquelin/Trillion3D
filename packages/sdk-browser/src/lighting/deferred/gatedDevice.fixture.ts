import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { pipelineLabel, type LandingGate } from './compileLedger.ts'

/** A frame gate told nothing: what a test that reads no landing hands the passes. */
export const NO_GATE: LandingGate = { resourcesChanged() {} }

/** A frame gate that keeps the causes it is told (`told`), each landing's in turn. */
export function tellingGate() {
  const told: number[] = []
  return { told, resourcesChanged: (cause: number) => void told.push(cause) }
}

type Creates = Record<string, (descriptor: object) => unknown>

/**
 * `device`'s pipeline creations, counted: the synchronous ones — those a frame would make — and
 * the async ones, which land when the test says (`land`, each compile asked so far), or a task
 * after they are asked under `auto`. A device without the async forms is given them.
 */
export function gateCompiles(device: GPUDevice, { auto = false } = {}) {
  const creates = device as unknown as Creates
  const waiting: Array<() => void> = []
  const compiled = { sync: 0, async: 0 }
  const landed = () =>
    new Promise<void>((done) => (auto ? setTimeout(done) : void waiting.push(done)))
  for (const kind of ['createRenderPipeline', 'createComputePipeline']) {
    const create = creates[kind]?.bind(device)
    if (!create) continue
    creates[kind] = (descriptor) => (compiled.sync++, create(descriptor))
    creates[`${kind}Async`] = async (descriptor) => {
      compiled.async++
      await landed()
      return create(descriptor)
    }
  }
  /** Lands every compile asked so far, and lets them settle. */
  const land = async () => {
    for (const done of waiting.splice(0)) done()
    await new Promise((settled) => setImmediate(settled))
  }
  return { compiled, land }
}

/** The render pipelines of `device` labelled `label` held apart until the returned function is
 *  called, as a slower compile would be: the gate (`gateCompiles`) lands the others meanwhile, and
 *  these at its first landing after. */
export function holdApart(device: GPUDevice, label: string) {
  const build = device.createRenderPipelineAsync.bind(device)
  let release = () => {}
  const apart = new Promise<void>((done) => (release = () => done()))
  device.createRenderPipelineAsync = async (descriptor) => {
    if (descriptor.label === label) await apart
    return build(descriptor)
  }
  return release
}

/** The kit's recording device, its compiles gated (`gateCompiles`). */
export function gatedDevice(...options: Parameters<typeof fakeDevice>) {
  const fake = fakeDevice(...options)
  return { ...fake, ...gateCompiles(fake.device) }
}

/**
 * A device whose `createRenderPipelineAsync` distinguishes the variant by the module name (set by
 * `createCheckedShaderModule` via `${label}_LIGHTING` / `${label}_COMPOSE`): UNLIT resolves at
 * once, DIRECT and BOUNCE stay pending until `finishCompilation()` (or `failCompilation()`) has
 * been called, exactly like a real compilation that lasts several frames.
 */
export function deferredLightingHarness() {
  let resolveGate: () => void, rejectGate: (error: Error) => void
  const gate = new Promise<void>((resolve, reject) => {
    resolveGate = resolve
    rejectGate = reject
  })
  const { device } = fakeDevice()
  const compile = device.createRenderPipelineAsync
  device.createRenderPipelineAsync = async (descriptor) => {
    const label = pipelineLabel(descriptor)
    if (label.startsWith('DIRECT') || label.startsWith('BOUNCE')) await gate
    return compile.call(device, descriptor)
  }
  return {
    device,
    finishCompilation: () => resolveGate(),
    failCompilation: () => rejectGate(new Error('CONTRACT_COMPILE_FAILED')),
  }
}
