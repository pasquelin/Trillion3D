// The page of the run-time proxy's family proof: the world of one case (`runtimeFamilyWorld.ts`) drawn until
// it is held — a moving case moved and held again —, the reflection target the engine wrote read back at a
// grid of its pixels, and the frames timed.
import { animationFrame } from '../../kit/device/frame.ts'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { familyCase } from './runtimeFamilyCases.ts'
import { familyWorld } from './runtimeFamilyWorld.ts'
import { readReflection, type ReflectionReading } from './reflectionRead.ts'

/** The case's reading, with the frames of its holds: a moving case holds twice, before and after its move. */
type FamilyReading = ReflectionReading & { frames: number }

async function draw(index: number, limit: number): Promise<FamilyReading> {
  const c = familyCase(index)
  const reading = await readReflection(
    `runtime-family-${index}`,
    (canvas) => familyWorld(canvas, c),
    limit,
    async ({ moved }, hold) => {
      const holds = [await hold()]
      if (!c.shapes.some((s) => s.move.some((v) => v !== 0))) return holds
      moved()
      await animationFrame()
      await animationFrame()
      return [...holds, await hold()]
    },
  )
  return { ...reading, frames: reading.holds.reduce((sum, [n]) => sum + n, 0) }
}

export const run = ({ index, limit }: { index: number; limit: number }) =>
  runOnDevice<FamilyReading>(async (_device, _events, result) => {
    Object.assign(result, await draw(index, limit))
  })
