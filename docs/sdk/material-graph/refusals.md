# Compile failures and late joins

- A graph that does not compile (a missing required input, a type error, a node the domain has no
  value for) raises `INVALID_MATERIAL` naming the node (`details.node`); `material.check` lists
  every node refused before a world draws it
  ([Checking a graph, its cost and its nodes](check-and-cost.md)).
- **The compiler not here yet is no refusal.** A world fetches the compiler as its scene first holds
  a graph; its first image waits for that download, so it wears every graph. A graph that comes to a
  world while the compiler is still on its way — or after its download failed
  (`FAMILY_LOAD_FAILED` on `world.diagnostic.error`, once a try) — is drawn as a material with no
  graph is, every other value written with it drawn at once (a light function's slot, a decal and a
  post-process material are drawn once it came); nothing is said of the graph, and the
  next try that brings the compiler draws it. The engine tries again, ten seconds after a failed
  try at the earliest, at the next image that wants it — a still view is drawn again then.
- A light function whose graph is refused is drawn from its parameters, as one with no graph is, and
  the engine names the refusal once (`light-function-graph-refused`) and says it as below.
- **A graph the pass refuses** (a node or output it cannot compile) is said by name, and the
  surface, the volume, the decal or the light function is drawn from the material's parameters: on
  the console (`[trillion3d] Material "Terrain" is drawn from its parameters: its graph was refused
  at node 7: Material graph: Not enough components in float3 for component mask ba`), and on the
  channel of the world that draws it (`diagnostic.createChannel().observe`) as
  `material-graph-refused`, its context `{ kind: 'error', material, node, reason, output }` —
  `material` the material's name (`(unnamed meshStandard)` for one with none), `node` the rank
  refused or `null`, `reason` the words `material.check` gives, `output` `null`. An output a raster
  cannot evaluate (a cutout, an offset, a displacement, a depth offset) is dropped alone, the rest of
  the graph drawn: said as `Material "Leaf" is drawn without its opacityMask output, refused: …`,
  `output` naming it. On the console once a page, and to each world that draws the material once,
  for its program and those words: another pass, another copy of the material, a frame after say
  nothing more; a world opened later says it on its own channel; other words are said. A world that
  does not draw the material says nothing of it; a graph no world's material table copies (a decal's,
  a volume's, a post-process material's, a light's own) is said to every world open. Once another
  program of its graph compiles, the world says `material-graph-compiled` (`{ kind: 'info',
  material }`), and a later refusal is said again. Nothing is said or made at a frame that compiles
  nothing. A scene wears
  at most 256 programs of the opaque resolve at once, each over its geometry's attributes (a program
  no surface wears gives its place back): past them a surface is drawn from its parameters and the
  engine says so.
- **A pipeline the device refuses to compile** is named once per pipeline (`pipeline-refused`, with
  the pipelines it names): the pass that needs it is left out of the image, which stays as drawn
  without it. For a pipeline still in use, the engine asks the device again after a wait that starts
  at 4 seconds and doubles at each refusal in a row (up to about 4 minutes, each wait spread by a
  quarter either way); a refusal that cannot pass (the shader or its layout is wrong, the device was
  lost) is not tried again.
- **A graph that joins a running world** (a material assigned, a node, an output or a texture
  written into a graph a material wears) makes its surfaces wear another program. The engine
  compiles it while the frame waits, showing the previous image, and does not open the session
  again; the cutouts and offsets the rasters evaluate join the modules that hold them the same way,
  and the engine says so once (`material-graph-rasters-late`). A value written with `g.set` writes
  the values alone: nothing compiles. When an offset joins, the temporal anti-aliasing starts its
  history again.
