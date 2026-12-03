import test from 'node:test'
import assert from 'node:assert/strict'

// The volume the surfaces read holds the ambient and the directional light in the two halves of one texture (`giSampleVolume`) in place of two
// textures (`giSampleVolumes`, gone): the same depth coordinate, held half a slice inside, so that the trilinear filter never mixes the halves.
test('a point read in the stacked volume is the point read in each of the two textures, at the edges of the depth as inside it', () => {
  const slices = 5
  const ambient = [0.1, 0.9, 0.3, 0.7, 0.5]
  const directional = [-2, 4, -6, 8, -10]
  const stacked = [...ambient, ...directional]
  /** The hardware's linear filter along the depth of a texture of `texels`, the edge held: a coordinate in [0, 1] of the texture's depth. */
  const filtered = (texels: number[], coordinate: number) => {
    const at = coordinate * texels.length - 0.5
    const first = Math.floor(at)
    const t = at - first
    const read = (k: number) => texels[Math.min(Math.max(k, 0), texels.length - 1)]
    return read(first) * (1 - t) + read(first + 1) * t
  }
  const inside = (w: number) => Math.min(Math.max(w * slices, 0.5), slices - 0.5)
  for (const w of [
    0,
    0.5 / slices,
    0.1,
    0.2,
    0.37,
    0.5,
    0.75,
    1 - 0.5 / slices,
    0.999,
    1,
    1.2,
    -0.3,
  ]) {
    const separate = [ambient, directional].map((texels) => filtered(texels, inside(w) / slices))
    const halves = [0, 1].map((slab) =>
      filtered(stacked, (inside(w) + slab * slices) / (2 * slices)),
    )
    halves.forEach((value, k) =>
      assert.ok(Math.abs(value - separate[k]) < 1e-12, `w ${w}, half ${k}`),
    )
  }
})
