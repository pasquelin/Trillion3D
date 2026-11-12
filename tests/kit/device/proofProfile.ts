// The machine a GPU proof stands for, read once from `TRILLION3D_PROOF_PROFILE`: one of the bench's profiles
// (`bench/dawn/report/profiles.ts`) — `desktop` by default, all this GPU grants; `mobile`, a device held to the limits
// the WebGPU specification gives every device, its adapter clamped to them and a device asked past them refused, as such
// an adapter would. Every proof opens its GPU through the kit (`onDawn.ts`, `benchDevice.ts`), so every proof runs at the
// profile with no edit of its own.
import { PROFILES, profiledAdapter } from '../../../bench/dawn/report/profiles.ts'

/** The proof's profile, by its name: the limits its adapter is held to (`null`: the GPU's own). */
export const PROOF_PROFILE = (() => {
  const name = process.env.TRILLION3D_PROOF_PROFILE ?? 'desktop'
  const profile = PROFILES[name]
  if (!profile)
    throw new Error(
      `TRILLION3D_PROOF_PROFILE=${name}: not a bench profile (${Object.keys(PROFILES).join(', ')})`,
    )
  return { name, limits: profile.limits }
})()

/** Holds every adapter `gpu` gives from now on to the proof's profile (`profiledAdapter`): nothing where the profile
 *  keeps the GPU's own limits. The adapter handed out is an object over the profile's, so that a proof's hook written
 *  onto it (`onGrantedDevices` replaces its `requestDevice`) lands on that object and not on the adapter beneath, whose
 *  own `requestDevice` the profile's calls: written there, the two would call each other for ever. */
export function holdToProofProfile(gpu: GPU) {
  const { limits } = PROOF_PROFILE
  if (!limits) return
  const requestAdapter = gpu.requestAdapter.bind(gpu)
  gpu.requestAdapter = async (options?: GPURequestAdapterOptions) => {
    const adapter = await requestAdapter(options)
    return adapter && (Object.create(profiledAdapter(adapter, limits, [], () => {})) as GPUAdapter)
  }
}
