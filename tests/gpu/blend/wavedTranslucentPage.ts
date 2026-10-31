// Page of the waved translucent proof: a sheet the waves carry, opaque then translucent, then the
// translucent one at rest, each the only thing a world on Dawn draws under a plain sky. Its colour
// is read: a blended surface's vertices are its results, which no decode lists.
import { WaterSurface } from '../../../packages/sdk-core/src/fluids/waterSurface.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import { frame, open } from '../world/appendProof.ts'

const water = new WaterSurface({
  level: 0,
  waves: [{ direction: [1, 0], wavelength: 2.5, amplitude: 0.2, steepness: 0.3 }],
})

/** The share of the image a sheet paints red, `translucent` or opaque, carried by `waves` or at rest. */
async function covered(translucent: boolean, waves: boolean) {
  const { world, close } = open()
  try {
    await world.ready
    const paint = material.meshStandard({
      color: 0xff0000,
      roughness: 0.6,
      ...(translucent ? { transparent: true, opacity: 0.8, depthWrite: false } : {}),
    })
    const sheet = object.mesh(geometry.plane(8, 6, 40, 30), paint)
    sheet.quaternion.setFromAxisAngle({ x: 1, y: 0, z: 0 }, -HALF_PI)
    if (waves) sheet.waves = water
    world.scene.add(sheet)
    await frame(world)
    const pixels = new Uint8Array(await sessionOf(world).capture())
    let red = 0
    for (let at = 0; at < pixels.length; at += 4) {
      const warm = Math.max(pixels[at], pixels[at + 2])
      if (warm > 40 && warm > pixels[at + 1] * 1.6) red++
    }
    return red / (pixels.length / 4)
  } finally {
    close()
  }
}

export const run = async () => ({
  opaque: await covered(false, true),
  translucent: await covered(true, true),
  rest: await covered(true, false),
  errors: [],
})
