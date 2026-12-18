import type { GrassBladesStore } from './grass/bladesStore.ts'

/** A terrain of a world as its module builds and releases it: one made (`createTerrain`), or one a
 *  saved scene declared while the module was off (`saved/declared.ts`). */
export interface TerrainLife {
  /** Builds again what it draws and simulates: its frames followed, its components loaded. */
  build(): void
  /** Lets go of everything it built — components, meshes, textures, collision, frame steps,
   *  budget —, its node left in the scene, declared. */
  release(): void
  /** Its world disposed: what waits for its collision is refused, and every wait asked after,
   *  never solid again — where a stop alone keeps them for the start that loads it again. */
  end(): void
}

/** Grass grown on a terrain of the world (`createGrass`), as the module's part `grass` grows and
 *  releases it. */
export interface GrassLife {
  /** Grows it again: its frames followed, its copies grown near the eyes, its blades held. */
  grow(): void
  /** Lets every copy and its blades go and stops growing, its handle and its node kept. */
  release(): void
}

/**
 * THE TERRAINS OF ONE WORLD, as the terrain module starts and stops them (`worldModules.ts`): the
 * terrains and grass its family made, each holding itself here and forgetting itself once disposed,
 * and the saved ones declared while the module was off. Made with the world's modules, empty: a
 * world that makes no terrain holds nothing here, its module's start and stop touch nothing and
 * fetch nothing. `on` says whether the module runs — a terrain made while it is off is held
 * declared —, `grass` whether its grass part runs too; `blades` holds the varieties of blades its
 * growing grass draws on the GPU, none while the grass part is off.
 */
export function createWorldTerrains() {
  const terrains = new Set<TerrainLife>(),
    grasses = new Set<GrassLife>(),
    // Made here, its code none: the core holds no byte of the grass for it.
    blades: GrassBladesStore = { entries: [], revision: 0, pushers: null }
  let on = false,
    grass = false
  /** The grass part switched to `next`: each grass grown — its blades held — or released — let go
   *  —, once. */
  const grow = (next: boolean) => {
    if (next === grass) return
    grass = next
    for (const life of [...grasses])
      if (next) life.grow()
      else life.release()
  }
  return {
    /** Whether the module runs: a terrain made now is built at once. */
    get on() {
      return on
    },
    /** Whether the grass part runs: grass grown now grows at once. */
    get grass() {
      return grass
    },
    /** The varieties of blades its growing grass holds, which every session the world opens reads
     *  (`EngineContext.grassBlades`). */
    blades,
    /** The module started, its grass part on or off: every terrain built, in the order held, then
     *  its grass grown. */
    start(grassOn: boolean) {
      on = true
      for (const life of [...terrains]) life.build()
      grow(grassOn)
    },
    /** The module's grass part switched while it runs. */
    grow,
    /** The module stopped: the grass released first, then every terrain it grows on. */
    stop() {
      grow(false)
      on = false
      for (const life of [...terrains]) life.release()
    },
    /** The world disposed, its modules stopped: every terrain told it ends (`TerrainLife.end`),
     *  whether the module ran or not. */
    end() {
      for (const life of [...terrains]) life.end()
    },
    /** Holds a terrain's life; returns what forgets it, once the terrain is disposed. */
    hold(life: TerrainLife) {
      terrains.add(life)
      return () => void terrains.delete(life)
    },
    /** Holds a grass's life; returns what forgets it, once the grass is disposed. */
    holdGrass(life: GrassLife) {
      grasses.add(life)
      return () => void grasses.delete(life)
    },
  }
}

/** The terrains of one world (`createWorldTerrains`). */
export type WorldTerrains = ReturnType<typeof createWorldTerrains>
