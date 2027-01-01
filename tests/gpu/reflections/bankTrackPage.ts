// The page of the bank track's reflection proof (`bank-track.gpu.ts`): the posts of `bankCase` at rest, each playing the one
// track of the regime's bank (`Mesh.bank`) — its clock owned by the posts, so the world steps it —, drawn until the track ends and
// the world holds, then the reflection target read back at the family's grid.
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { createBankClock } from '../../../packages/sdk-core/src/world/animation/engine.ts'
import {
  bankTrack,
  type AnimationBanks,
} from '../../../packages/sdk-core/src/scene/core/animationBanks.ts'
import { familyWorld } from './runtimeFamilyWorld.ts'
import { readReflection, type ReflectionReading } from './reflectionRead.ts'
import { bankCase, bankOf, type Regime } from './bankTrackCases.ts'

/** The bank's reading, with the second the track drew last. */
type BankReading = ReflectionReading & { time: number }

async function draw(regime: Regime, limit: number): Promise<BankReading> {
  const decoded = bankOf(regime)
  const banks: AnimationBanks = { ...decoded, clock: createBankClock(decoded) }
  const track = bankTrack(banks, 0)
  const reading = await readReflection(
    `bank-track-${regime}`,
    (canvas) => {
      // The posts made at rest — their skeletons' bones never moved —: the track alone bends them.
      const made = familyWorld(canvas, bankCase([0, 0, 0]))
      for (const mesh of made.meshes) {
        mesh.bank = track
        banks.clock.own(mesh)
      }
      return made
    },
    limit,
  )
  return { ...reading, time: banks.clock.time[0] }
}

export const run = ({ regime, limit }: { regime: Regime; limit: number }) =>
  runOnDevice<BankReading>(async (_device, _events, result) => {
    Object.assign(result, await draw(regime, limit))
  })
