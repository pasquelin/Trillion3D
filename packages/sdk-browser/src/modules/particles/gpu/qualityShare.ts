// The share of an effect's rate at the world's effects quality (`ParticleSpawn.qualityShare`), as
// Niagara's emitter scalability scales its spawn count by quality level (`NiagaraEffectType.h`,
// `SpawnCountScale`): the world sets each pool's level at its frames (`ParticlePool.effects`), the
// step reads the share at each image (`PoolRing.share`). The shares are checked here, at the image,
// so the core adds nothing for them: a wrong one refuses its pool by name. A spawn's shares are read
// once — the spawn is made anew at each change —: the share record is the page's, of the page's
// shape, never read at an image (docs/engine/rules-across-files.md, "No garbage in a frame").
import type {
  ParticlePool,
  ResolvedSpawn,
} from '../../../../../sdk-core/src/modules/particles/particles.ts'
import { QUALITY_PRESETS } from '../../../../../sdk-core/src/runtime/qualityNames.ts'
import type { PoolRing } from './poolStep.ts'

/** Whether `share` is a finite number of 0 or more. */
const shareHeld = (share: unknown): share is number =>
  Number.isFinite(share) && (share as number) >= 0

/** Each spawn's share of its rate at each level of the world's effects quality, in
 *  `QUALITY_PRESETS`' order — its own where it holds, all of it where it gives none, none where it
 *  is wrong —, then 1 where every share it names is a level's and holds, else 0. */
const sharesBySpawn = new WeakMap<ResolvedSpawn, Float64Array>()
const HELD = QUALITY_PRESETS.length

/** `spawn`'s shares (`sharesBySpawn`), read from its record the first time. */
function sharesOf(spawn: ResolvedSpawn) {
  const known = sharesBySpawn.get(spawn)
  if (known) return known
  const named = spawn.qualityShare as Record<string, unknown> | null | undefined,
    made = new Float64Array(HELD + 1)
  for (let at = 0; at < HELD; at++) {
    const share = named?.[QUALITY_PRESETS[at]] ?? 1
    made[at] = shareHeld(share) ? share : 0
  }
  let held = false
  if (typeof named === 'object' && named !== null) {
    held = true
    for (const level in named)
      held &&= (QUALITY_PRESETS as readonly string[]).includes(level) && shareHeld(named[level])
  }
  made[HELD] = held ? 1 : 0
  sharesBySpawn.set(spawn, made)
  return made
}

/** Writes into `ring` the share of `pool`'s rate spawned at this image: none while the view culls
 *  it, else its share at the world's effects quality, all of it where it gives none; a wrong one,
 *  none. Written, not returned (docs/engine/rules-across-files.md, "No garbage in a frame"). */
export function shareInto(ring: PoolRing, pool: ParticlePool) {
  const { spawn } = pool
  ring.share = 1
  if (pool.culled) ring.share = 0
  else if (spawn.qualityShare !== undefined)
    ring.share = sharesOf(spawn)[QUALITY_PRESETS.indexOf(pool.effects)]
}

/** Whether `pool`'s shares each name a level of the world's quality and are a finite number of 0 or
 *  more; else the pool is refused (`PARTICLE_QUALITY`), told to `fail` — once: a refused pool no
 *  longer moves, nor is asked again. */
export function sharesHold(pool: ParticlePool, fail: (error: unknown) => void) {
  if (pool.spawn.qualityShare === undefined) return true
  const held = sharesOf(pool.spawn)[HELD] === 1
  if (!held)
    fail(
      new Error(
        `PARTICLE_QUALITY: a quality share names a level ${QUALITY_PRESETS.join(', ')} and is a finite number of 0 or more`,
      ),
    )
  return held
}
