import { defineModule } from '../descriptor.ts'

/**
 * The terrain module: a world's height-field landscapes (`terrain.create`), their components,
 * levels, painted layers and collision, and the grass grown on them, a part of its own. On unless
 * a source switches it off, so a page that says nothing makes its terrains as ever; its code is
 * fetched by the first terrain. Off, it holds nothing: every terrain's components, meshes,
 * textures, collision, grass, frame steps and budget let go, the terrains left in the scene,
 * declared, and built again when it is switched back on; a terrain or grass asked for while it is
 * off is refused (`MODULE_OFF`) before its code is fetched.
 */
export const TERRAIN_MODULE = defineModule({
  name: 'terrain',
  summary:
    'The height-field landscapes of a world, with their levels, painted layers and collision, and the grass grown on them.',
  enabledByDefault: true,
  requires: [],
  parts: ['grass'],
})
