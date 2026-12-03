/** Stand-in resources for bind group layout entries on `device`: a buffer, a sampler or a view of
 *  one texture, by what each entry asks. */
export function resourcesOn(device: GPUDevice) {
  const texture = device.createTexture({ size: [64, 64], format: 'rgba8unorm', usage: 4 })
  return (entries: GPUBindGroupLayoutEntry[]) =>
    entries.map(({ binding, buffer, sampler }) => ({
      binding,
      resource: buffer
        ? { buffer: device.createBuffer({ size: 256, usage: 64 | 128 }) }
        : sampler
          ? device.createSampler()
          : texture.createView(),
    }))
}
