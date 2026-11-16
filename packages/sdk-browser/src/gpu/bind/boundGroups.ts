import { createWebgpuBindIdentity } from './bindIdentity.ts'

/**
 * Bind groups kept while the pipeline they are made for and the resources they name stay the same
 * (`createWebgpuBindIdentity`, the engine's one bind-group cache): `depth` is how many pipelines
 * take turns with the resources, each its own group (the pipelines' layouts are their own,
 * `'auto'`). The returned reader gives the group of `pipeline` over `a`, `b` and `c`, made by `make`
 * when one of them moved; it allocates nothing. A group whose identity is forgotten (`ROUNDS_HELD`)
 * is let go with it, what it names with it, and every one at `clear`. The reader belongs to the
 * resources it binds: it is made with them and goes when they do.
 */
export function boundGroups<A, B, C, D = undefined>(
  depth: number,
  make: (
    device: GPUDevice,
    pipeline: GPUComputePipeline | GPURenderPipeline,
    a: A,
    b: B,
    c: C,
    d: D,
  ) => GPUBindGroup,
) {
  const groups: (GPUBindGroup | undefined)[] = []
  const identity = createWebgpuBindIdentity(depth, (slot) => (groups[slot] = undefined))
  const read = (
    device: GPUDevice,
    pipeline: GPUComputePipeline | GPURenderPipeline,
    a: A,
    b: B,
    c: C,
    d?: D,
  ) => {
    const { next } = identity
    next[0] = pipeline
    next[1] = a
    next[2] = b
    next[3] = c
    next[4] = d
    if (identity.moved()) groups[identity.slot] = make(device, pipeline, a, b, c, d as D)
    return groups[identity.slot]!
  }
  /** Every identity forgotten, its group and what the reader named last let go: an image that
   *  binds none of them — a pass skipped, its resources released — keeps nothing reached. */
  return Object.assign(read, { clear: identity.clear })
}
