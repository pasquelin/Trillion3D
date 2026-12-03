import { defineModule } from '../descriptor.ts'

/**
 * The compiler module: the model compiler run in the page — the native compiler built for
 * WebAssembly, its threads in workers, its GPU steps on a device of its own —, behind
 * `prepareInBrowser`, `listNodesInBrowser` and a ragdoll's fit (`ragdoll.refit`,
 * `ragdoll.fitPart`), its code fetched by the first of them. On unless a source switches it off, so
 * a page that says nothing compiles as it always did. A world holds of it only the stop of its
 * ragdoll fits under way — the compiled module is the page's, kept once compiled, each run's
 * workers its call's —: its start makes a new stop and fetches nothing, its stop refuses those fits
 * at once (`MODULE_OFF`), their runs stopped. Off, a ragdoll's fit on a root under that world's
 * scene is refused before anything is fetched; `prepareInBrowser` and `listNodesInBrowser` name no
 * world, and no world's switch refuses them. It has no parts.
 */
export const COMPILER_MODULE = defineModule({
  name: 'compiler',
  summary:
    "The model compiler run in the page, in WebAssembly with its workers and its GPU steps, behind prepareInBrowser, listNodesInBrowser and a ragdoll's fit, its code fetched by the first of them.",
  enabledByDefault: true,
  requires: [],
  parts: [],
})
