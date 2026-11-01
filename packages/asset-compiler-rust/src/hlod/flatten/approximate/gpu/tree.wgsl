// The shell's queries: one point per invocation, its value written at its own rank — no order
// between invocations reaches the values. The scene's records, the head first (`layout.rs`); a
// triangle's corners about the scene's centre; the walks' shared geometry.

struct Params {
    first: u32,
    count: u32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> scene: array<vec4u>;
@group(0) @binding(2) var<storage, read> points: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> values: array<vec2u>;

// A query's result: its value's bits, then 1 when the walk stopped early, else 0.
fn result(value: f32, stopped: bool) -> vec2u {
    return vec2u(bitcast<u32>(value), select(0u, 1u, stopped));
}

// A triangle: its three corners, and its unit normal by its winding, made in double precision from
// the corners before they were rounded, each component in a corner's fourth float, zero on a
// triangle too small to give one.
struct Triangle {
    a: vec3f,
    b: vec3f,
    c: vec3f,
    normal: vec3f,
}

fn triangle_at(at: u32) -> Triangle {
    let a = f4(at);
    let b = f4(at + 1u);
    let c = f4(at + 2u);
    return Triangle(a.xyz, b.xyz, c.xyz, vec3f(a.w, b.w, c.w));
}

// The squared distance from `p` to the box `low`, `high`.
fn box_distance2(low: vec3f, high: vec3f, p: vec3f) -> f32 {
    let out = max(max(low - p, p - high), vec3f(0.0));
    return dot(out, out);
}

fn holds(low: vec3f, high: vec3f, p: vec3f) -> bool {
    return all(p >= low) && all(p <= high);
}

// The squared distance from the corner-relative point `start` to the edge `edge` out of that corner.
fn edge_distance2(start: vec3f, edge: vec3f) -> f32 {
    let along = clamp(dot(start, edge) / max(dot(edge, edge), 1e-30), 0.0, 1.0);
    let off = start - edge * along;
    return dot(off, off);
}

// The squared distance from `p` to triangle `t`, `limit2` where it lies no nearer than that, within
// the rounding of a position however long and thin it is: the foot is held against each edge by
// its own side, a distance from that edge, and its height comes from the packed normal. A foot's
// barycentrics and a cross product of two long edges are differences of products that cancel on a
// thin triangle. Outside a side, or on a triangle with no normal, the nearest of the edges it
// lies outside.
fn triangle_distance2(t: Triangle, p: vec3f, limit2: f32) -> f32 {
    let ap = p - t.a;
    let height = dot(ap, t.normal);
    let plane2 = height * height;
    if plane2 >= limit2 {
        return limit2;
    }
    let ab = t.b - t.a;
    let bc = t.c - t.b;
    let ca = t.a - t.c;
    let bp = p - t.b;
    let cp = p - t.c;
    let sides = vec3f(dot(cross(ab, ap), t.normal), dot(cross(bc, bp), t.normal), dot(cross(ca, cp), t.normal));
    if all(sides > vec3f(0.0)) {
        return plane2;
    }
    var nearest = limit2;
    if sides.x <= 0.0 {
        nearest = min(nearest, edge_distance2(ap, ab));
    }
    if sides.y <= 0.0 {
        nearest = min(nearest, edge_distance2(bp, bc));
    }
    if sides.z <= 0.0 {
        nearest = min(nearest, edge_distance2(cp, ca));
    }
    return nearest;
}
