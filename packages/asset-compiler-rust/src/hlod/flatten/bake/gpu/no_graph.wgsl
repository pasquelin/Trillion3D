// What the bake's shaders call of the graphs (`graph.wgsl`) in a program reading none: no surface
// is drawn by a graph, so neither the graphs' context (`graph_context.wgsl`) nor their calls are
// compiled — the program of every bake drawing no graph the smaller —, and these never run.

fn is_graph(s: u32) -> bool {
    return false;
}

fn graph_mask(t: u32, at: vec2f, steps: Footprint, s: u32) -> f32 {
    return 1.0;
}

fn graph_shade(t: u32, at: vec2f, steps: Footprint, s: u32) -> Shade {
    var none: Shade;
    return none;
}
