/** What the engine does with an explorer on/off option (`MeasuredWorldOptions`) the host leaves
 *  out; the LLM schema of the options advertises the same values. */
const EXPLORER_SWITCHES = {
  interactive: false,
  bounce: true,
  importedLights: true,
  stageProfile: false,
} as const

/** The name of an explorer switch. */
export type ExplorerSwitch = keyof typeof EXPLORER_SWITCHES

/** The explorer's options (`MeasuredWorldOptions`) a world does not take (`createWorld`): the
 *  manifest and the asset scope of the one scene an explorer opens (a world loads its models
 *  itself), the imported lights a world always holds as its models' nodes, the replicas of a bench,
 *  and the clear colour, which a world's `scene.background` is. The one list both the world's
 *  schema (`WORLD_OPTIONS_SCHEMA`) and the options a world hands its sessions (`sessionOptions`)
 *  leave out, so an explorer option added reaches both. */
export const EXPLORER_ONLY_OPTIONS = [
  'manifestUrl',
  'scope',
  'importedLights',
  'replicaCount',
  'clearColor',
] as const

/** The default of switch `key`, as a call: a module that reads it through a call marked pure is
 *  still dropped from a bundle that never uses it, where a property read would be kept. */
export const explorerSwitchDefault = (key: ExplorerSwitch): boolean => EXPLORER_SWITCHES[key]

/** Switch `key` of `options`, as the engine has always read it: a switch on by default is turned
 *  off only by `false`; one off by default is turned on by `true`, except `interactive`, which the
 *  engine has always turned on for any truthy value (a JavaScript host passing `1`). A missing
 *  value keeps the default. */
export const explorerSwitch = (
  options: { readonly [K in ExplorerSwitch]?: boolean },
  key: ExplorerSwitch,
): boolean => {
  const value = options[key]
  if (EXPLORER_SWITCHES[key]) return value !== false
  return key === 'interactive' ? !!value : value === true
}
