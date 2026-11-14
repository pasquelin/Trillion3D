// WGSL's `textureGather` for the shader runner (`shaderRun.fixture.ts`), on the scope's own texture
// reads: the four texels a bilinear read of `coords` weighs, in WGSL's order, one component each.

/** What a scope reads a texture by: `textureLoad(t, texel, level)` — a texel's components, or a
 *  depth texture's one number — and `textureDimensions(t)`. */
interface TextureReads {
  readonly textureLoad?: (texture: unknown, texel: number[], level: number) => number[] | number
  readonly textureDimensions?: (texture: unknown) => number[]
}

/** A sampler's address mode on one axis (`GPUSamplerDescriptor.addressModeU/V`), clamp to edge by
 *  default as WebGPU's is: the texel `i` of an axis of `n` texels it reads. */
function addressed(i: number, n: number, mode: string | undefined) {
  if (mode === 'repeat') return ((i % n) + n) % n
  if (mode === 'mirror-repeat') {
    const period = ((i % (2 * n)) + 2 * n) % (2 * n)
    return period < n ? period : 2 * n - 1 - period
  }
  return Math.min(Math.max(i, 0), n - 1)
}

/**
 * `textureGather` over `scope`'s reads, as WGSL defines it: `textureGather(component, t, s, coords)`
 * of a sampled texture, `textureGather(t, s, coords)` of a depth texture (its one value). The texels
 * are those a bilinear read at `coords` weighs — `i0 = floor(u·width − 0.5)`, `j0 = floor(v·height −
 * 0.5)`, `i1 = i0 + 1`, `j1 = j0 + 1`, each placed by the sampler's address mode — and the result is
 * `(t(i0, j1), t(i1, j1), t(i1, j0), t(i0, j0))`: left bottom, right bottom, right top, left top. An
 * array layer or an offset is not ported: asked, it throws.
 */
export function gatherOver(scope: TextureReads) {
  return (...args: unknown[]) => {
    const depth = typeof args[0] !== 'number'
    const [component, texture, sampler, coords, ...rest] = depth ? [0, ...args] : args
    if (rest.length) throw new Error('textureGather: an array layer or an offset is not ported')
    if (!scope.textureLoad || !scope.textureDimensions)
      throw new Error(
        'textureGather reads the scope: it needs its textureLoad and textureDimensions',
      )
    const [width, height] = scope.textureDimensions(texture)
    const [u, v] = coords as number[]
    const i0 = Math.floor(u * width - 0.5),
      j0 = Math.floor(v * height - 0.5)
    const modes = (sampler ?? {}) as Pick<GPUSamplerDescriptor, 'addressModeU' | 'addressModeV'>
    const at = (i: number, j: number) => {
      const texel = scope.textureLoad!(
        texture,
        [addressed(i, width, modes.addressModeU), addressed(j, height, modes.addressModeV)],
        0,
      )
      return typeof texel === 'number' ? texel : texel[component as number]
    }
    return [at(i0, j0 + 1), at(i0 + 1, j0 + 1), at(i0 + 1, j0), at(i0, j0)]
  }
}
