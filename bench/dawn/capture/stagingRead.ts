// The last step every readback of the bench's instruments takes (#1598).

/** The words of `staging` once the pass that filled it has landed, and the validation error `scope` caught, if any (its
 *  first 400 characters). */
export async function readStaging(scope: Promise<GPUError | null>, staging: GPUBuffer) {
  const error = await scope
  await staging.mapAsync(GPUMapMode.READ)
  const words = new Uint32Array(staging.getMappedRange().slice(0))
  return { words, error: error ? error.message.slice(0, 400) : null }
}
