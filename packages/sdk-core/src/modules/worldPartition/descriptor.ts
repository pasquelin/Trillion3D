import { defineModule } from '../descriptor.ts'

/**
 * The world partition module: the page's control of a partitioned scene's streaming
 * (`world.partition()`, its code fetched by the first call) — streaming sources beside the camera,
 * each grid's loading range at run time, each cell's events and the streaming's completion —, and,
 * a part of its own (`hlod`), the HLOD actors, a switch over the `hlodEnabled` setting. The
 * streaming itself is the engine's: the camera streams the cells by the compiled ranges whatever it
 * says. On unless a source switches it off, so a page that says nothing streams and draws as it
 * always did. Off, `world.partition()` and the calls of a partition handle kept from before are
 * refused (`MODULE_OFF`) before anything is fetched, the page's sources, ranges and cell listeners
 * are let go, and no HLOD cell is held, read or drawn; its start takes nothing back: the page asks
 * again. The part `hlod` off holds, reads and draws no HLOD cell, every cell file streaming on its
 * main grid alone, as `hlodEnabled: false` does; on, the setting decides.
 */
export const WORLD_PARTITION_MODULE = defineModule({
  name: 'worldPartition',
  summary:
    "The page's control of a partitioned scene's streaming — its own streaming sources, the grids' loading ranges, the cells' events — and the HLOD actors.",
  enabledByDefault: true,
  requires: [],
  parts: ['hlod'],
  switches: { hlodEnabled: false },
})
