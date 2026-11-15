// What a source shows at a point of one of its triangles: its material's base colour, shading
// normal, roughness, metallic, specular and emission, each texture read as `texture.wgsl` filters
// it over the footprint the texel carries onto it, or, for a surface drawn by a graph, its graph's
// outputs there (`graph.wgsl`); and the words a texel stores of them.

fn surface_of(t: u32) -> u32 {
    return SURFACES + scene[bases().z + t * CORNER_RECORDS].w * SURFACE_RECORDS;
}

fn weights(at: vec2f) -> vec3f {
    return vec3f(1.0 - at.x - at.y, at.x, at.y);
}

fn attr(t: u32, k: u32) -> vec4f {
    return f4(bases().w + t * ATTRIBUTE_RECORDS + k);
}

fn has(t: u32, k: u32) -> bool {
    return scene[bases().w + t * ATTRIBUTE_RECORDS + k].w != 0u;
}

// Corner `k`'s coordinates of set `uv_set` of triangle `t`.
fn corner_uv(t: u32, uv_set: u32, k: u32) -> vec2f {
    let i = uv_set * 3u + k;
    let pair = attr(t, 3u + i / 2u);
    return select(pair.xy, pair.zw, i % 2u == 1u);
}

struct Read {
    uv: vec2f,
    across: Footprint,
}

// The coordinate set slot `slot` of surface `s` reads: the first three slots' in the surface's
// fourth record, the emission's and the specular's in its `SURFACE_MORE`, the occlusion's and the
// anisotropy's in its `SURFACE_EXTRA` (`surfaces.rs`).
fn slot_set(s: u32, slot: u32) -> u32 {
    if slot < 3u {
        return materials[s + 3u][slot];
    }
    if slot < 5u {
        return materials[s + SURFACE_MORE][slot - 1u];
    }
    return materials[s + SURFACE_EXTRA][slot - 3u];
}

// Slot `slot`'s transform of surface `s` (`surfaces.rs`'s two rows): its linear part, by columns,
// and its offset.
struct Transform {
    linear: mat2x2f,
    offset: vec2f,
}

fn slot_transform(s: u32, slot: u32) -> Transform {
    let r0 = bitcast<vec4f>(materials[s + SURFACE_TRANSFORMS + slot * 2u]);
    let r1 = bitcast<vec4f>(materials[s + SURFACE_TRANSFORMS + slot * 2u + 1u]);
    return Transform(mat2x2f(vec2f(r0.x, r1.x), vec2f(r0.y, r1.y)), vec2f(r0.z, r1.z));
}

// The coordinates slot `slot` reads at `at` of `t` — its set, under its transform —, and their
// steps across the footprint whose barycentric steps are `steps`.
fn read_uv(t: u32, at: vec2f, s: u32, slot: u32, steps: Footprint) -> Read {
    let uv_set = min(slot_set(s, slot), 1u);
    let c0 = corner_uv(t, uv_set, 0u);
    let c1 = corner_uv(t, uv_set, 1u);
    let c2 = corner_uv(t, uv_set, 2u);
    let w = weights(at);
    let uv = c0 * w.x + c1 * w.y + c2 * w.z;
    let da = steps.a.x * (c1 - c0) + steps.a.y * (c2 - c0);
    let db = steps.b.x * (c1 - c0) + steps.b.y * (c2 - c0);
    let turn = slot_transform(s, slot);
    return Read(turn.linear * uv + turn.offset, Footprint(turn.linear * da, turn.linear * db));
}

fn vertex_colour(t: u32, at: vec2f) -> vec4f {
    if !has(t, 1u) {
        return vec4f(1.0);
    }
    let w = weights(at);
    return attr(t, 6u) * w.x + attr(t, 7u) * w.y + attr(t, 8u) * w.z;
}

fn normalized_or(v: vec3f, fallback: vec3f) -> vec3f {
    let l = length(v);
    if l > 1e-12 {
        return v / l;
    }
    return fallback;
}

// Whether surface `s` (its first record) is translucent: it transmits light, or draws
// alpha-blended (`../seen.rs`'s `translucent`).
fn translucent(s: u32) -> bool {
    let misc = bitcast<vec4f>(materials[s + 1u]);
    let cut = bitcast<vec4f>(materials[s + 2u]);
    return misc.w > 0.0 || cut.w != 0.0;
}

// The sides of the footprint a ray carries onto the surface it meets, as world vectors, which the
// cut-out test of `drawn` reads the surface's alpha over: zero for a capture's rays, which read
// the finest level; a tile's texel's sides (`tile.wgsl`).
var<private> across_a: vec3f;
var<private> across_b: vec3f;

// Whether a ray along `ray` draws `t` at `at`: a translucent surface only where it is seen
// through (`seen_through`) — else, as a capture of the surfaces' properties draws it, it writes
// none of them, so what lies behind it shows —; a cut-out where its alpha, over the footprint
// the ray carries (`across_a`, `across_b`), reaches its cutoff; any other surface.
fn drawn(t: u32, at: vec2f, ray: vec3f) -> bool {
    let s = surface_of(t);
    let cut = bitcast<vec4f>(materials[s + 2u]);
    if translucent(s) && !seen_through() {
        return false;
    }
    if cut.z == 0.0 {
        return true;
    }
    if is_graph(s) {
        let steps = triangle_steps(t, ray, across_a, across_b);
        return graph_mask(t, at, steps, s) >= cut.x;
    }
    let map = materials[s + 4u].x;
    var alpha = 1.0;
    if map != NONE {
        let r = read_uv(t, at, s, 0u, triangle_steps(t, ray, across_a, across_b));
        alpha = filtered(map, wraps(s, 0u), r.uv, r.across).w;
    }
    return f32(unit_byte(alpha)) / 255.0 * (cut.y * vertex_colour(t, at).w) >= cut.x;
}

// What a surface shows at a point: its linear base colour, shading normal, roughness and metallic,
// the share of what lies behind it its own layer covers (`covers`) and the share its specular lobe
// covers (`lobe`, `opacity`), its linear emission, its specular, its base colour's alpha (factor, texture and vertex colour), drawn by a graph, its
// occlusion (one for any other surface, whose occlusion map a tile reads apart, `occlusion_of`),
// and the tint it lays on the light it lets through (`passes`).
struct Shade {
    colour: vec3f,
    normal: vec3f,
    rough_metal: vec2f,
    covers: f32,
    lobe: f32,
    emission: vec3f,
    specular: f32,
    alpha: f32,
    occlusion: f32,
    passes: vec3f,
}

// An opaque surface's shade of base colour `colour`, shading normal `normal`, roughness and
// metallic `rough_metal`, emission `emission` and specular `specular`: its layer and its lobe
// cover all of the pixel, it tints nothing, its alpha and its occlusion are one.
fn opaque_shade(colour: vec3f, normal: vec3f, rough_metal: vec2f, emission: vec3f,
    specular: f32) -> Shade {
    return Shade(colour, normal, rough_metal, 1.0, 1.0, emission, specular, 1.0, 1.0, vec3f(1.0));
}

// The share of the pixel a texel draws over, `alpha` its base colour's alpha there (factor,
// texture and vertex colour): its opacity where its surface draws blended (`blended`), all of it
// otherwise — the share its specular lobe covers, whole where it transmits, the mirror of a glass
// being no less for what it lets through, as the engine adds it (sdk-browser `thinAdd`).
fn opacity(blended: bool, alpha: f32) -> f32 {
    if blended {
        return clamp(alpha, 0.0, 1.0);
    }
    return 1.0;
}

// The share of a texel its surface covers with its own layer, the rest showing what lies behind
// it, `transmission` the share of the light the surface transmits, `lobe` the share it draws over
// (`opacity`) and `rough_metal` its roughness and metallic there (`../seen.rs`): all of `lobe` for
// a surface that does not transmit; else, times it, the largest of the share it does not transmit,
// its metallic and its roughness — a metal transmits nothing, a rough surface scatters what it
// does —, as the engine's thin layer covers (sdk-browser `layerCover`).
fn covers(transmission: f32, lobe: f32, rough_metal: vec2f) -> f32 {
    if transmission <= 0.0 {
        return lobe;
    }
    let lit = max(1.0 - transmission, max(rough_metal.y, rough_metal.x));
    return lobe * clamp(lit, 0.0, 1.0);
}

// The specular reflectance of a dielectric of specular one, as the engine reads it (sdk-browser
// `surfaceF0`).
const DIELECTRIC_SPECULAR: f32 = 0.08;

// The specular reflectance of a surface of colour `colour`, metallic `metal` and specular
// `specular`: the dielectric's `DIELECTRIC_SPECULAR` × its specular, its colour where it is metal,
// as the engine reads it (sdk-browser `surfaceF0`).
fn reflectance(colour: vec3f, metal: f32, specular: f32) -> vec3f {
    return mix(vec3f(DIELECTRIC_SPECULAR * specular), colour, metal);
}

// The tint a texel of colour `colour`, metallic `metal` and specular `specular`, its surface
// transmitting `transmission` of the light, lays on the light its layer lets through
// (`../seen.rs`): none where it does not transmit — a blended surface lets through what it does
// not cover, as it is —; where it does, its colour through both faces' Fresnel at its
// reflectance, as the engine's thin layer tints it at normal incidence (sdk-browser
// `thinLayerOf`).
fn passes(transmission: f32, colour: vec3f, metal: f32, specular: f32) -> vec3f {
    if transmission <= 0.0 {
        return vec3f(1.0);
    }
    let kept = vec3f(1.0) - reflectance(colour, metal, specular);
    return clamp(colour, vec3f(0.0), vec3f(1.0)) * kept * kept;
}

// What surface `s` shows at a texel of base colour `colour`, shading normal `normal`, roughness
// and metallic `rough_metal`, emission `emission`, specular `specular`, base colour's alpha `alpha`
// and occlusion `occlusion`: with the shares of what lies behind it its layer and its lobe cover
// (`covers`, `opacity`) and the tint it lays on the light it lets through (`passes`), each read of
// its records once — the share of the light it transmits, whether it draws blended.
fn surface_shade(s: u32, colour: vec3f, normal: vec3f, rough_metal: vec2f, emission: vec3f,
    specular: f32, alpha: f32, occlusion: f32) -> Shade {
    let transmission = bitcast<vec4f>(materials[s + 1u]).w;
    let lobe = opacity(bitcast<vec4f>(materials[s + 2u]).w != 0.0, alpha);
    let through = passes(transmission, colour, rough_metal.y, specular);
    return Shade(colour, normal, rough_metal, covers(transmission, lobe, rough_metal), lobe,
        emission, specular, alpha, occlusion, through);
}

// The luminance of a linear colour's channels (Rec. 709).
const LUMINANCE: vec3f = vec3f(0.2126, 0.7152, 0.0722);

// What the layers a translucent texel or pixel meets send back, composed front to back
// (`../seen.rs`): per channel, the diffuse albedo and the emission each lit layer adds at the share
// of the light the layers before it let reach it that its layer covers, and the specular
// reflectance at the share its lobe covers, whole where it transmits; its roughness weighed by that
// reflectance (`rough` over `weight`), and its specular at the lobe's share's luminance; the share
// of the light the layers let through still, tinted as each tints it (`through`), and the shares of
// the pixel no layer, and no lobe, covered yet (`left`, `bare`), which the last layer stands for
// where nothing opaque lies behind.
struct Layers {
    diffuse: vec3f,
    reflect: vec3f,
    rough: f32,
    weight: f32,
    emission: vec3f,
    specular: f32,
    through: vec3f,
    left: f32,
    bare: f32,
}

// No layer met yet: all the light and all the pixel still to be had.
fn no_layers() -> Layers {
    return Layers(vec3f(0.0), vec3f(0.0), 0.0, 0.0, vec3f(0.0), 0.0, vec3f(1.0), 1.0, 1.0);
}

// `l` with the lit layer of `s` added, per channel: its diffuse albedo and its emission at `share`
// of the light, its specular lobe at `lobe`.
fn lit_at(l: Layers, s: Shade, share: vec3f, lobe: vec3f) -> Layers {
    var out = l;
    let metal = s.rough_metal.y;
    let f0 = reflectance(s.colour, metal, s.specular);
    let weight = dot(lobe * f0, LUMINANCE);
    out.diffuse = l.diffuse + share * s.colour * (1.0 - metal);
    out.reflect = l.reflect + lobe * f0;
    out.rough = l.rough + weight * s.rough_metal.x;
    out.weight = l.weight + weight;
    out.emission = l.emission + share * s.emission;
    out.specular = l.specular + dot(lobe, LUMINANCE) * s.specular;
    return out;
}

// `l` with the layer of `s` met behind the layers so far, lit at the share of the light they let
// through: its diffuse and its emission where its layer covers, its specular lobe where it draws,
// whole where it transmits (sdk-browser `thinAdd`: `diffuse·top + specular`); it passes on what its
// layer does not cover, tinted as it tints it (`passes`).
fn laid_behind(l: Layers, s: Shade) -> Layers {
    var out = lit_at(l, s, l.through * s.covers, l.through * s.lobe);
    out.through = l.through * (1.0 - s.covers) * s.passes;
    out.left = l.left * (1.0 - s.covers);
    out.bare = l.bare * (1.0 - s.lobe);
    return out;
}

// `l` closed by `last`, the last layer met, standing for the shares of the pixel no layer and no
// lobe covered where nothing opaque lies behind: a pane against the sky keeps its own colour.
fn stood_for(l: Layers, last: Shade) -> Layers {
    var out = lit_at(l, last, vec3f(l.left), vec3f(l.bare));
    out.through = vec3f(0.0);
    out.left = 0.0;
    out.bare = 0.0;
    return out;
}

// The base colour and the roughness and metallic of a translucent texel composed over what lies
// behind it.
struct Seen {
    colour: vec3f,
    rough_metal: vec2f,
}

// The one opaque surface of specular `specular` that sends back what the layers `l` do
// (`../seen.rs`): base colour `b` and metallic `m` such that its diffuse albedo `(1 − m)·b` is
// theirs and, at its luminance, its specular reflectance `k·(1 − m) + m·b` too, `k` the
// dielectric's `DIELECTRIC_SPECULAR × specular` — `u = 1 − m` the smaller root of
// `k·u² − (r + d)·u + d = 0`, written `2d / (r + d + √((r + d)² − 4kd))`, which holds as `k` nears
// 0 —; where nothing is diffuse, a metal whose colour is their reflectance. Its roughness is theirs
// weighed by reflectance: the outermost glossy layer's reflection keeps its own, never blurred by
// what lies behind it.
fn resolved(l: Layers, specular: f32) -> Seen {
    let d = dot(l.diffuse, LUMINANCE);
    let r = dot(l.reflect, LUMINANCE);
    let k = DIELECTRIC_SPECULAR * specular;
    let sum = r + d;
    let root = sqrt(max(sum * sum - 4.0 * k * d, 0.0));
    let u = clamp(2.0 * d / max(sum + root, 1e-12), 0.0, 1.0);
    let rough = l.rough / max(l.weight, 1e-12);
    if u <= 1e-6 {
        return Seen(clamp(l.reflect, vec3f(0.0), vec3f(1.0)), vec2f(rough, 1.0));
    }
    return Seen(clamp(l.diffuse / u, vec3f(0.0), vec3f(1.0)), vec2f(rough, 1.0 - u));
}

// Whether source triangle `t`'s surface draws both faces (the surface's maps record's fourth word).
fn double_sided(t: u32) -> bool {
    return materials[surface_of(t) + 4u].w != 0u;
}

// The vertex normal of `t` at `at`: its corners' normals blended and made unit, the triangle's own
// where it has none.
fn vertex_normal(t: u32, at: vec2f) -> vec3f {
    let tri = edges(t);
    let facing = normalized_or(cross(tri.e0, tri.e1), vec3f(0.0, 1.0, 0.0));
    if has(t, 0u) {
        let mixed = bary(attr(t, 0u).xyz, attr(t, 1u).xyz, attr(t, 2u).xyz, weights(at));
        return normalized_or(mixed, facing);
    }
    return facing;
}

// What `t` shows at `at`, its footprint's barycentric steps `steps`: linear base colour tinted by
// the vertex colour, the vertex normal bent by the normal map over the triangle's cotangent frame,
// roughness and metallic, the shares of what lies behind it its layer and its lobe cover, its
// emission — its factor times its map's colour — and its specular — its input times its map's
// alpha.
fn shade(t: u32, at: vec2f, steps: Footprint) -> Shade {
    let s = surface_of(t);
    if is_graph(s) {
        return graph_shade(t, at, steps, s);
    }
    let maps = materials[s + 4u];
    let misc = bitcast<vec4f>(materials[s + 1u]);
    var base = bitcast<vec4f>(materials[s]) * vertex_colour(t, at);
    if maps.x != NONE {
        let r = read_uv(t, at, s, 0u, steps);
        base = base * filtered(maps.x, wraps(s, 0u), r.uv, r.across);
    }
    let colour = base.xyz;
    let tri = edges(t);
    let e1 = tri.e0;
    let e2 = tri.e1;
    var normal = vertex_normal(t, at);
    if maps.z != NONE {
        let r = read_uv(t, at, s, 2u, steps);
        let tex = filtered(maps.z, wraps(s, 2u), r.uv, r.across).xyz * 2.0 - 1.0;
        let m = vec3f(tex.xy * misc.z, tex.z);
        // The frame of the map's texels: the triangle's, turned by the map's transform as the
        // engine turns it (`frame.wgsl`'s `uvCotangentFrame`).
        let uv_set = min(materials[s + 3u].z, 1u);
        let base = corner_uv(t, uv_set, 0u);
        let d1 = corner_uv(t, uv_set, 1u) - base;
        let d2 = corner_uv(t, uv_set, 2u) - base;
        let turn = slot_transform(s, 2u).linear;
        let frame = uvCotangentFrame(normal, e1, e2, d1, d2, turn[0], turn[1]);
        normal = normalized_or(frame.T * m.x - frame.B * m.y + normal * m.z, normal);
    }
    var rough_metal = misc.xy;
    if maps.y != NONE {
        let r = read_uv(t, at, s, 1u, steps);
        rough_metal = rough_metal * filtered(maps.y, wraps(s, 1u), r.uv, r.across).yz;
    }
    // The emission and the specular: their factors, then their maps, the slots after the normal
    // map's (`surfaces.rs`).
    let lit = bitcast<vec4f>(materials[s + SURFACE_LIT]);
    let more = materials[s + SURFACE_MORE];
    var emission = lit.xyz;
    if more.x != NONE {
        let r = read_uv(t, at, s, 3u, steps);
        emission = emission * filtered(more.x, wraps(s, 3u), r.uv, r.across).xyz;
    }
    var specular = lit.w;
    if more.y != NONE {
        let r = read_uv(t, at, s, 4u, steps);
        specular = specular * filtered(more.y, wraps(s, 4u), r.uv, r.across).w;
    }
    return surface_shade(s, colour, normal, rough_metal, emission, specular, base.w, 1.0);
}

// Whether `x` is a NaN, tested on its bits, which no compiler folds away.
fn is_nan(x: f32) -> bool {
    let bits = bitcast<u32>(x);
    return (bits & 0x7f800000u) == 0x7f800000u && (bits & 0x007fffffu) != 0u;
}

// Whether `x` is neither a NaN nor infinite, tested on its bits.
fn is_finite(x: f32) -> bool {
    return (bitcast<u32>(x) & 0x7f800000u) != 0x7f800000u;
}

// A value on the unit interval as a byte, rounded half up; a NaN is zero, as the CPU's conversion
// makes it.
fn unit_byte(x: f32) -> u32 {
    if is_nan(x) {
        return 0u;
    }
    return u32(floor(clamp(x, 0.0, 1.0) * 255.0 + 0.5));
}

fn srgb_byte(x: f32) -> u32 {
    var v = x * 12.92;
    if x > 0.0031308 {
        v = 1.055 * pow(x, 1.0 / 2.4) - 0.055;
    }
    return unit_byte(v);
}

// A texel's words: sRGB base colour and roughness bytes; the tangent-space normal and metallic
// bytes; the specular byte in the third word's second byte, its first left to the caller, its
// upper half the emission's blue at half precision; the emission's red and green at half
// precision. The normal is the sources' unit normal against the texel's tangent, bitangent and
// normal (`frame`, `n`), each on `[-1, 1]` brought onto the unit interval.
fn texel_words(shade: Shade, n: vec3f, frame: mat2x3f) -> vec4u {
    let goal = normalized_or(shade.normal, n);
    let m = vec3f(dot(goal, frame[0]), dot(goal, frame[1]), dot(goal, n)) * 0.5 + 0.5;
    let c = shade.colour;
    let rm = shade.rough_metal;
    let base = vec4u(srgb_byte(c.x), srgb_byte(c.y), srgb_byte(c.z), unit_byte(rm.x));
    let normal = vec4u(unit_byte(m.x), unit_byte(m.y), unit_byte(m.z), unit_byte(rm.y));
    let e = shade.emission;
    let blue = pack2x16float(vec2f(e.z, 0.0));
    let extra = (unit_byte(shade.specular) << 8u) | (blue << 16u);
    return vec4u(pack4xU8(base), pack4xU8(normal), extra, pack2x16float(e.xy));
}
