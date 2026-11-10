// The share of an effect's rate at the world's effects quality (`ParticleSpawn.qualityShare`), as
// Niagara's emitter scalability scales its spawn count by quality level (`NiagaraEffectType.h`,
// `SpawnCountScale`): the world sets each pool's level at its frames (`ParticlePool.effects`), the
// step reads the share at each image (`PoolRing.share`). The shares are checked here, at the image,
// so the core adds nothing for them: a wrong one refuses its pool by name.
import type { ParticlePool } from '../../../../sdk-core/src/fluids/particles.ts'
import { QUALITY_PRESETS } from '../../../../sdk-core/src/runtime/qualityNames.ts'

/** Whether `share` is a finite number of 0 or more. */
const shareHeld = (share: unknown): share is number =>
  Number.isFinite(share) && (share as number) >= 0

/** The share of `pool`'s rate spawned at this image: none while the view culls it, else its share at
 *  the world's effects quality, all of it where it gives none; a wrong one, none. */
export function rateShare(pool: ParticlePool) {
  if (pool.culled) return 0
  const share = pool.spawn.qualityShare?.[pool.effects] ?? 1
  return shareHeld(share) ? share : 0
}

/** Whether `pool`'s shares each name a level of the world's quality and are a finite number of 0 or
 *  more; else the pool is refused (`PARTICLE_QUALITY`), told to `fail` — once: a refused pool no
 *  longer moves, nor is asked again. */
export function sharesHold(pool: ParticlePool, fail: (error: unknown) => void) {
  const shares = pool.spawn.qualityShare as Record<string, unknown> | undefined
  if (shares === undefined) return true
  let held = typeof shares === 'object' && shares !== null
  for (const level in shares)
    held &&= (QUALITY_PRESETS as readonly string[]).includes(level) && shareHeld(shares[level])
  if (!held)
    fail(
      new Error(
        `PARTICLE_QUALITY: a quality share names a level ${QUALITY_PRESETS.join(', ')} and is a finite number of 0 or more`,
      ),
    )
  return held
}
