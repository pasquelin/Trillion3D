// The voxels of a mesh's distance field: one voxel per invocation, its value written at its own
// rank — no order between invocations reaches the values. The scene's records, the head first
// (`layout.rs`); the triangles and the boxes are `approximate/gpu/tree.wgsl`'s.
// What the CPU measures voxel by voxel (`scene.rs`, `Scene::signed_distance`), in the same steps:
// the nearest triangle nearer than the trace distance, else the trace distance; then the rays.

// The ray from `origin`, `inverse` its direction's reciprocal (`reciprocal`), across the box
// `low`, `high` between `least` and `most`: where it enters, or -1 when it does not
// (`ray_span` in `ray_box.rs`). The slab test, axis by axis: the entry raised from `least` by the
// nearer side, the exit lowered from `most` by the farther; an axis the ray runs along bounds no
// `t`: it keeps the box when the origin lies between the sides, inclusive, and misses it otherwise.
fn slab(low: vec3f, high: vec3f, origin: vec3f, inverse: vec3f, least: f32, most: f32) -> f32 {
    var entry = least;
    var exit = most;
    for (var axis = 0u; axis < 3u; axis = axis + 1u) {
        if inverse[axis] == 0.0 {
            if origin[axis] < low[axis] || origin[axis] > high[axis] {
                return -1.0;
            }
            continue;
        }
        let near = (low[axis] - origin[axis]) * inverse[axis];
        let far = (high[axis] - origin[axis]) * inverse[axis];
        entry = max(entry, min(near, far));
        exit = min(exit, max(near, far));
    }
    return select(-1.0, entry, entry <= exit);
}

// The reciprocal of `ray`, axis by axis; 0 for a component nearer zero than 1e-20, which has none:
// the ray runs along that axis' slabs (`slab`).
fn reciprocal(ray: vec3f) -> vec3f {
    let along = abs(ray) < vec3f(1e-20);
    return select(1.0 / select(ray, vec3f(1.0), along), vec3f(0.0), along);
}

// The squared distance from `p` to the nearest triangle nearer than `limit2` (squared), `limit2`
// itself when none is: nearer boxes first, a box no nearer than the best so far pruned. The stack
// holds every node waiting, with its box's squared distance.
fn nearest_distance2(p: vec3f, limit2: f32) -> f32 {
    let nodes = scene[0].x;
    let triangles = scene[0].y;
    var best = limit2;
    var stack: array<vec2u, STACK>;
    stack[0] = vec2u(bitcast<u32>(box_distance2(f4(nodes).xyz, f4(nodes + 1u).xyz, p)), 0u);
    var depth = 1u;
    while depth > 0u {
        depth = depth - 1u;
        if bitcast<f32>(stack[depth].x) >= best {
            continue;
        }
        let node = nodes + stack[depth].y * BOX_NODE_RECORDS;
        let kids = scene[node + 2u];
        if kids.x == NONE {
            let span = scene[node + 3u];
            for (var slot = span.x; slot < span.x + span.y; slot = slot + 1u) {
                best = triangle_distance2(triangle_at(triangles + slot * TRIANGLE_RECORDS), p, best);
            }
            continue;
        }
        // The nearer children entered first: pushed last.
        var near_of = array<f32, CHILDREN>();
        var kid_of = array<u32, CHILDREN>();
        var count = 0u;
        for (var k = 0u; k < CHILDREN; k = k + 1u) {
            let kid = kids[k];
            if kid == NONE {
                break;
            }
            let record = nodes + kid * BOX_NODE_RECORDS;
            let d = box_distance2(f4(record).xyz, f4(record + 1u).xyz, p);
            if d < best {
                var slot = count;
                while slot > 0u && near_of[slot - 1u] < d {
                    near_of[slot] = near_of[slot - 1u];
                    kid_of[slot] = kid_of[slot - 1u];
                    slot = slot - 1u;
                }
                near_of[slot] = d;
                kid_of[slot] = kid;
                count = count + 1u;
            }
        }
        for (var k = 0u; k < count; k = k + 1u) {
            stack[depth] = vec2u(bitcast<u32>(near_of[k]), kid_of[k]);
            depth = depth + 1u;
        }
    }
    return best;
}

// What a ray meets of one triangle: `t` when it meets it for 0 < t < 1, else -1; whether that is a
// back face of a triangle not two-sided; whether the meeting is doubtful — the ray passes within
// its doubt of the triangle's edges, of its plane while running along it, or of its own ends —,
// where single precision may decide otherwise than double: such a voxel is measured again on the
// CPU (`gpu.rs`); and how far, as a share of the ray, `t` may lie from double precision's.
struct Meeting {
    t: f32,
    back: bool,
    doubtful: bool,
    unsure: f32,
}

// How far inside the edge `edge` the corner-relative point `start` lies, in the plane of `normal`.
fn inside_edge(edge: vec3f, start: vec3f, normal: vec3f) -> f32 {
    return dot(cross(edge, start), normal) / max(length(edge), 1e-30);
}

// Where the ray `origin + t·ray`, of length `length_of_ray`, meets the triangle whose first record
// is `record`, either face, as the CPU's test decides it (`ray_triangle`), with the doubt of the
// meeting. The lowest bit of its first record's fourth word marks it two-sided (`pack.rs`).
fn ray_triangle(record: u32, origin: vec3f, ray: vec3f, length_of_ray: f32, doubt: f32) -> Meeting {
    let tri = triangle_at(record);
    let offset = origin - tri.a;
    let height = dot(offset, tri.normal);
    let closing = dot(ray, tri.normal);
    // A ray nearly along the plane: doubtful when it runs within the doubt of it.
    if abs(closing) < 1e-5 * length_of_ray {
        let end = height + closing;
        return Meeting(-1.0, false, height * end <= 0.0 || min(abs(height), abs(end)) < doubt, 0.0);
    }
    let reciprocal_closing = 1.0 / closing;
    let t = -height * reciprocal_closing;
    let along = t * length_of_ray;
    // The height rounds by a few units of single precision of the offset and the ray, which a ray
    // grazing the plane carries along it: on such a ray that, not the doubt, is what is unsure.
    let grazing = length_of_ray * abs(reciprocal_closing);
    let unsure = max(doubt, 1e-6 * (dot(abs(offset), vec3f(1.0)) + length_of_ray) * grazing);
    if along <= -unsure || along >= length_of_ray + unsure {
        return Meeting(-1.0, false, false, 0.0);
    }
    // The meeting point's distances from the three edges, and the ray's ends' from the plane.
    let at = offset + ray * t;
    let ab = tri.b - tri.a;
    let ca = tri.a - tri.c;
    var edge = inside_edge(ab, at, tri.normal);
    if edge > -unsure {
        edge = min(edge, inside_edge(tri.c - tri.b, at - ab, tri.normal));
    }
    if edge > -unsure {
        edge = min(edge, inside_edge(ca, at + ca, tri.normal));
    }
    if edge <= -unsure {
        return Meeting(-1.0, false, false, 0.0);
    }
    let doubtful = abs(edge) < unsure || abs(along) < unsure || abs(length_of_ray - along) < unsure;
    let met = edge >= 0.0 && t > 0.0 && t < 1.0;
    let back = closing > 0.0 && (scene[record].w & 1u) == 0u;
    return Meeting(select(-1.0, t, met), back, doubtful, unsure / length_of_ray);
}

struct Hit {
    found: bool,
    t: f32,
    back: bool,
    doubtful: bool,
    unsure: f32,
}

// The nearest triangle `origin + t·ray` meets for 0 < t < 1, either face, the ray doubtful where two
// meetings lie too near each other to tell, so the one that wins never depends on the order the
// walk reaches them in. The nearer boxes along the ray are entered first, so the first triangle met
// bounds the rest of the walk; a box entered beyond the nearest meeting holds no nearer one.
fn first_hit(origin: vec3f, ray: vec3f, doubt: f32) -> Hit {
    let nodes = scene[0].x;
    let triangles = scene[0].y;
    let inverse = reciprocal(ray);
    let length_of_ray = length(ray);
    let tie = doubt / length_of_ray;
    var best = Hit(false, 1.0, false, false, tie);
    let root = slab(f4(nodes).xyz, f4(nodes + 1u).xyz, origin, inverse, 0.0, 1.0);
    if root < 0.0 {
        return best;
    }
    var stack: array<vec2u, STACK>;
    stack[0] = vec2u(bitcast<u32>(root), 0u);
    var depth = 1u;
    while depth > 0u {
        depth = depth - 1u;
        // A box entered within the best meeting's doubt may hold one double precision puts first:
        // it is walked, and the tie test below flags the voxel.
        let reach = best.t + best.unsure;
        if bitcast<f32>(stack[depth].x) > reach {
            continue;
        }
        let node = nodes + stack[depth].y * BOX_NODE_RECORDS;
        let kids = scene[node + 2u];
        if kids.x == NONE {
            let span = scene[node + 3u];
            for (var slot = span.x; slot < span.x + span.y; slot = slot + 1u) {
                let record = triangles + slot * TRIANGLE_RECORDS;
                let meeting = ray_triangle(record, origin, ray, length_of_ray, doubt);
                // A doubtful ray counts only for its doubt (`field`): nothing it meets next changes it.
                if meeting.doubtful {
                    best.doubtful = true;
                    return best;
                }
                let t = meeting.t;
                if t < 0.0 {
                    continue;
                }
                // Two meetings nearer each other than their doubts: which is first is doubtful.
                if best.found && abs(t - best.t) < meeting.unsure + best.unsure - tie {
                    best.doubtful = true;
                    return best;
                }
                if t < best.t {
                    best = Hit(true, t, meeting.back, false, meeting.unsure);
                }
            }
            continue;
        }
        // The nearest entered first: pushed last.
        var near_of = array<f32, CHILDREN>();
        var kid_of = array<u32, CHILDREN>();
        var count = 0u;
        for (var k = 0u; k < CHILDREN; k = k + 1u) {
            let kid = kids[k];
            if kid == NONE {
                break;
            }
            let record = nodes + kid * BOX_NODE_RECORDS;
            let d = slab(f4(record).xyz, f4(record + 1u).xyz, origin, inverse, 0.0, reach);
            if d >= 0.0 {
                var slot = count;
                while slot > 0u && near_of[slot - 1u] > d {
                    near_of[slot] = near_of[slot - 1u];
                    kid_of[slot] = kid_of[slot - 1u];
                    slot = slot - 1u;
                }
                near_of[slot] = d;
                kid_of[slot] = kid;
                count = count + 1u;
            }
        }
        for (var k = count; k > 0u; k = k - 1u) {
            stack[depth] = vec2u(bitcast<u32>(near_of[k - 1u]), kid_of[k - 1u]);
            depth = depth + 1u;
        }
    }
    return best;
}

// A voxel's second word: the back faces its rays met, the echo of the point it read — its four
// floats' bits mixed, as `layout.rs:echo` mixes them —, `DOUBTFUL` when a step was doubtful.
fn second(point: vec4f, back: u32, doubtful: bool) -> u32 {
    let b = bitcast<vec4u>(point);
    let mixed = (b.x * 0x9E3779B1u) ^ (b.y * 0x85EBCA77u) ^ (b.z * 0xC2B2AE3Du) ^ (b.w * 0x27D4EB2Fu);
    let echo = (mixed ^ (mixed >> 15u)) & ECHO_MASK;
    return back | (echo << ECHO_SHIFT) | select(0u, DOUBTFUL, doubtful);
}

// A voxel's value: the signed distance to the surface held to the trace distance, and the back
// faces its rays met for certain, `DOUBTFUL` set when a step came within the doubt of deciding
// otherwise and that could change the voxel. A ray whose first meeting is in doubt is one the CPU
// may count or not, and the sign only asks whether enough rays count: a doubtful ray leaves it open
// only while the rays counted for certain are too few and with the doubtful ones are enough. The
// point is the voxel's position, its mip in the fourth float.
@compute @workgroup_size(WORKGROUP)
fn field(@builtin(global_invocation_id) id: vec3u) {
    if id.x >= params.count {
        return;
    }
    let at = params.first + id.x;
    let point = points[at];
    let p = point.xyz;
    let head = scene[0];
    let rays = scene[1];
    let mip = rays.z + u32(point.w) * MIP_RECORDS;
    let trace = f4(mip).w;
    let doubt = bitcast<f32>(rays.w);
    // The nearest triangle looked for a doubt past the trace distance: one that near it is the
    // CPU's to find or not.
    let reach = trace + doubt;
    let nearest2 = nearest_distance2(p, reach * reach);
    let nearest = sqrt(nearest2);
    let edge = abs(nearest - trace) < doubt && nearest2 < reach * reach;
    if !(nearest < trace) {
        values[at] = vec2u(bitcast<u32>(trace), second(point, 0u, edge));
        return;
    }
    let volume_low = f4(mip).xyz;
    let volume_high = f4(mip + 1u).xyz;
    var open = 0u;
    var back = 0u;
    for (var shot = 0u; shot < rays.x; shot = shot + 1u) {
        // The rays left and the doubtful ones, all meeting back faces, could not make enough.
        if back + open + rays.x - shot < head.w {
            break;
        }
        let direction = f4(rays.y + shot).xyz;
        let ray = direction * trace;
        // Every triangle lies a voxel or more inside the volume (`Grid::mip`): a ray single
        // precision keeps or skips otherwise than double crosses it within the doubt of its sides,
        // and meets nothing either way.
        if slab(volume_low, volume_high, p, reciprocal(ray), 0.0, 1.0) < 0.0 {
            continue;
        }
        let hit = first_hit(p - PULLBACK * trace * direction, ray, doubt);
        if hit.doubtful {
            open = open + 1u;
            continue;
        }
        if hit.back {
            back = back + 1u;
            if back >= head.w {
                values[at] = vec2u(bitcast<u32>(-nearest), second(point, back, edge));
                return;
            }
        }
    }
    values[at] = vec2u(bitcast<u32>(nearest), second(point, back, edge || back + open >= head.w));
}
