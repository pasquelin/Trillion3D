// A texel as a layer (`../seen.rs`): the shares of the pixel its surface's own layer and its
// specular lobe cover, the tint it lays on the light it lets through, and the layers a translucent
// texel or pixel meets composed front to back into the one opaque surface that sends back as much.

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
// reflectance (`rough` over `weight`); the share of the light the layers let through still, tinted
// as each tints it (`through`), and the shares of the pixel no layer, and no lobe, covered yet
// (`left`, `bare`), which the last layer stands for where nothing opaque lies behind.
struct Layers {
    diffuse: vec3f,
    reflect: vec3f,
    rough: f32,
    weight: f32,
    emission: vec3f,
    through: vec3f,
    left: f32,
    bare: f32,
}

// No layer met yet: all the light and all the pixel still to be had.
fn no_layers() -> Layers {
    return Layers(vec3f(0.0), vec3f(0.0), 0.0, 0.0, vec3f(0.0), vec3f(1.0), 1.0, 1.0);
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

// The base colour, the roughness and metallic and the emission of a translucent texel composed
// over what lies behind it.
struct Seen {
    colour: vec3f,
    rough_metal: vec2f,
    emission: vec3f,
}

// The one opaque surface of specular `specular` that sends back what the layers `l` do
// (`../seen.rs`): base colour `b` and metallic `m` such that its diffuse albedo `(1 − m)·b` is
// theirs and, at its luminance, its specular reflectance `k·(1 − m) + m·b` too, `k` the
// dielectric's `DIELECTRIC_SPECULAR × specular` — `u = 1 − m` the smaller root of
// `k·u² − (r + d)·u + d = 0`, written `2d / (r + d + √((r + d)² − 4kd))`, which holds as `k` nears
// 0 —; where nothing is diffuse, a metal whose colour is their reflectance. Its roughness is theirs
// weighed by reflectance: the outermost glossy layer's reflection keeps its own, never blurred by
// what lies behind it; its emission theirs. Both bakes resolve at the specular of the first
// surface met, which the texel keeps (`capture.wgsl`'s `view_pixel`, `tile.wgsl`'s `seen_behind`).
fn resolved(l: Layers, specular: f32) -> Seen {
    let d = dot(l.diffuse, LUMINANCE);
    let r = dot(l.reflect, LUMINANCE);
    let k = DIELECTRIC_SPECULAR * specular;
    let sum = r + d;
    let root = sqrt(max(sum * sum - 4.0 * k * d, 0.0));
    let u = clamp(2.0 * d / max(sum + root, 1e-12), 0.0, 1.0);
    let rough = l.rough / max(l.weight, 1e-12);
    if u <= 1e-6 {
        return Seen(clamp(l.reflect, vec3f(0.0), vec3f(1.0)), vec2f(rough, 1.0), l.emission);
    }
    return Seen(clamp(l.diffuse / u, vec3f(0.0), vec3f(1.0)), vec2f(rough, 1.0 - u), l.emission);
}
