// What a surface drawn by a graph shows at a point (`surfaces.rs`'s graph record: its entry, its
// values' and its texture slots' first records): its graph's outputs there, as the runtime
// computes them and its passes hold them — the job's host translates the runtime's own compile of
// each graph, its context and its texture reads the bake's (`graph_context.wgsl`, printed from the
// engine's WGSL), and the job's program dispatches the bake to each graph's function
// (`bake_graph`, and `bake_graph_mask` for its mask alone, `sources/graphs.rs`, beside `is_graph`,
// whether a surface is drawn by one); a program holding no graph holds none of this file, but what
// the shaders call of it (`no_graph.wgsl`). Here are the three
// functions a graph's code calls back — `bake_word`, `graph_texture` and `graph_texture_size` —
// and the reading of its outputs as a source's properties (`graph_shade`): the normal the graph
// gives in tangent space bent over the frame the engine rebuilds from the triangle's first texture
// set, as the runtime bends it, the alpha its mask where the surface is cut — a surface the opaque
// passes draw, its graph wiring a mask (`sources/graphs.rs`'s `graph_cut`) — and its opacity
// otherwise, every other output as the graph's function gives it.

// The first record of the texture slots of the graph a point is read through, set before it runs.
var<private> graph_slots: u32;

// Record `at` of the materials: a graph's values (`surfaces.rs`'s `pack_graph`).
fn bake_word(at: u32) -> vec4u {
    return materials[at];
}

// Texture slot `slot` of the graph running: its chain's rank, `NONE` for none, its wraps and its
// UV transform's first two floats; then the transform's last four (`surfaces.rs`'s `pack_graph`).
fn graph_slot(slot: u32) -> vec4u {
    return materials[graph_slots + slot * GRAPH_SLOT_RECORDS];
}

// Texture slot `slot`'s UV transform (`Texture.transform`, its affine part): its linear part, by
// columns, and its offset, which the engine reads a texture's coordinate and its footprint through
// (`samplingReadWgsl`'s `Footprint`).
fn graph_transform(slot: u32) -> Transform {
    let head = bitcast<vec4f>(graph_slot(slot));
    let tail = bitcast<vec4f>(materials[graph_slots + slot * GRAPH_SLOT_RECORDS + 1u]);
    return Transform(mat2x2f(head.zw, tail.xy), tail.zw);
}

// The finest level's sides of texture slot `slot`; one texel for a slot that reads nothing.
fn graph_texture_size(slot: u32) -> vec2f {
    let read = graph_slot(slot);
    if read.x == NONE {
        return vec2f(1.0);
    }
    return vec2f(materials[materials[0].x + read.x * TEXTURE_RECORDS + 1u].xy);
}

// Texture slot `slot` at `uv` over the footprint `dx`, `dy`, both through its UV transform as the
// engine reads them, filtered as a source's texture is; white for a slot whose image does not
// decode, as the engine draws such a texture.
fn graph_texture(slot: u32, uv: vec2f, dx: vec2f, dy: vec2f) -> vec4f {
    let read = graph_slot(slot);
    if read.x == NONE {
        return vec4f(1.0);
    }
    let wraps = vec2u(read.y & 3u, (read.y >> 2u) & 3u);
    let turn = graph_transform(slot);
    return filtered(read.x, wraps, turn.linear * uv + turn.offset,
        Footprint(turn.linear * dx, turn.linear * dy));
}

// Coordinate set `uv_set` of `t` at `at`.
fn uv_at(t: u32, uv_set: u32, at: vec2f) -> vec2f {
    let w = weights(at);
    return corner_uv(t, uv_set, 0u) * w.x + corner_uv(t, uv_set, 1u) * w.y
        + corner_uv(t, uv_set, 2u) * w.z;
}

// Point `at` of source triangle `t` as a graph reads it: its two texture sets, its place in the
// world — the scene's positions are taken about the head's centre —, its vertex normal and its
// vertex colour.
fn graph_point(t: u32, at: vec2f) -> BakePoint {
    let tri = edges(t);
    let local = tri.a + tri.e0 * at.x + tri.e1 * at.y;
    let centre = bitcast<vec4f>(materials[CENTRE]).xyz;
    return BakePoint(uv_at(t, 0u, at), uv_at(t, 1u, at), local + centre, vertex_normal(t, at),
        vertex_colour(t, at));
}

// The outputs of the graph of surface `s` at `at` of `t`, the footprint `steps` the barycentric
// steps of one texel: its texture reads' footprints the difference to the points one step along
// each side.
fn graph_outputs(t: u32, at: vec2f, steps: Footprint, s: u32) -> BakeShade {
    let record = materials[s + SURFACE_GRAPH];
    graph_slots = record.z;
    let here = graph_point(t, at);
    return bake_graph(record.x, here, graph_point(t, at + steps.a), graph_point(t, at + steps.b),
        record.y);
}

// The mask alone of the graph of surface `s` at `at` of `t` (`graph_outputs`): what the cut-out
// test of `drawn` reads, as the engine's rasters evaluate a graph's mask apart (`maskProgram.ts`).
fn graph_mask(t: u32, at: vec2f, steps: Footprint, s: u32) -> f32 {
    let record = materials[s + SURFACE_GRAPH];
    graph_slots = record.z;
    let here = graph_point(t, at);
    return bake_graph_mask(record.x, here, graph_point(t, at + steps.a),
        graph_point(t, at + steps.b), record.y);
}

// The alpha of the outputs `out` of the graph of surface `s`: its mask where the surface is cut
// without blending, its opacity otherwise.
fn graph_alpha(s: u32, out: BakeShade) -> f32 {
    let cut = bitcast<vec4f>(materials[s + 2u]);
    if cut.z != 0.0 && cut.w == 0.0 {
        return out.opacityMask;
    }
    return out.opacity;
}

// What `t`, drawn by its surface `s`'s graph, shows at `at`, its footprint's barycentric steps
// `steps`.
fn graph_shade(t: u32, at: vec2f, steps: Footprint, s: u32) -> Shade {
    let out = graph_outputs(t, at, steps, s);
    let tri = edges(t);
    let n = vertex_normal(t, at);
    let base = corner_uv(t, 0u, 0u);
    let frame = cotangentFrame(n, tri.e0, tri.e1, corner_uv(t, 0u, 1u) - base,
        corner_uv(t, 0u, 2u) - base);
    let normal = normalized_or(bendNormal(n, frame.T, frame.B, 1.0, out.normal), n);
    let rough_metal = vec2f(out.roughness, out.metallic);
    let alpha = graph_alpha(s, out);
    let lobe = opacity(s, alpha);
    let through = passes(s, out.baseColor, rough_metal.y, out.specular);
    return Shade(out.baseColor, normal, rough_metal, covers(s, lobe, rough_metal), lobe,
        out.emissive, out.specular, alpha, out.ambientOcclusion, through);
}
