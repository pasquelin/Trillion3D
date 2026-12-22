//! A world actor drawn by a material graph (`materials.<name>.graph`, the editor's `.mtlx`): its
//! world compiles, its HLOD wears the graph's bake — the very atlas the equivalent plain material
//! bakes, never its glTF material's —, and the node its bake freezes is told once, naming the actor
//! and the node; a graph whose code does not compile is left out, told, its actor baked as its glTF
//! material holds it and its job finished (`refused`).
use super::*;
use crate::compiler::args::MaterialOptions;

/// The actors a test world wears: each one's material name and its colour.
type Worn<'a> = &'a [(&'a str, [f64; 4])];

/// The material the actor's model wears, named as the editor names a graph's file.
const MATERIAL: &str = "Materials/Rust.mtlx";

/// A second actor's material, of the first one's definition under another name.
const TWIN: &str = "Materials/Twin.mtlx";

/// A third actor's material, which no graph draws.
const PLAIN: &str = "Materials/Plain";

/// White, and red.
const WHITE: [f64; 4] = [1.0, 1.0, 1.0, 1.0];
const RED: [f64; 4] = [1.0, 0.0, 0.0, 1.0];

/// The images the cache at `cache` cooked, by the digest of their pixels: the folders of
/// `native/textures/v<n>/`.
fn cooked(cache: &Path) -> BTreeSet<String> {
    let textures = cache.join("native").join("textures");
    let versions = fs::read_dir(textures).into_iter().flatten().flatten();
    (versions.flat_map(|version| fs::read_dir(version.path()).into_iter().flatten().flatten()))
        .map(|image| image.file_name().to_string_lossy().into_owned())
        .collect()
}

/// The HLOD layers the worlds compile under: `far`, the default, a merged layer baking its
/// materials, and `plain`, one keeping them.
fn layers() -> Value {
    json!([
        {"name": "far", "builder": "merge", "mergeMaterials": true},
        {"name": "plain", "builder": "merge"},
    ])
}

/// What a graph's code is given not to compile on the device: a function naming what it does not
/// declare.
const NOT_COMPILING: &str = "fn broken()->f32{return nope;}";

/// The test graph `name`, `extra` added to the code of the compile an opaque surface is read by.
fn with_code(name: &str, extra: &str) -> Value {
    let mut wire = crate::tests::graphs::wire(name);
    let code = wire["drawn"]["code"].as_str().expect("its code").to_owned();
    wire["drawn"]["code"] = json!(format!("{code}\n{extra}"));
    wire
}

/// `compiled_in` the layer `far` of `layers`.
fn compiled(tag: &str, worn: Worn, materials: Option<Value>) -> (BTreeSet<String>, Value) {
    compiled_in(tag, worn, materials, (layers(), "far"))
}

/// The world `placed` lays out in a folder of its own, compiled under the HLOD layers `layers`,
/// its first actor in the layer `layer`, the job naming `materials`: the images it cooked — its
/// HLOD's atlas alone, the models holding none — and its result.
fn compiled_in(
    tag: &str,
    worn: Worn,
    materials: Option<Value>,
    (layers, layer): (Value, &str),
) -> (BTreeSet<String>, Value) {
    let mut runs = compiled_runs(tag, (worn, (2, layer)), &layers, vec![materials]);
    runs.pop().expect("its compile")
}

/// The world `placed` lays out in a folder of its own, its actors placed `placement`, compiled
/// into one cache under the HLOD layers `layers` once per item of `jobs`, the job naming its
/// materials: the images the cache holds after each compile, and its result.
fn compiled_runs(
    tag: &str,
    (worn, placement): (Worn, (u32, &str)),
    layers: &Value,
    jobs: Vec<Option<Value>>,
) -> Vec<(BTreeSet<String>, Value)> {
    let dir = scratch("world", &format!("graph-{tag}"));
    let source = placed(&dir, worn, placement);
    let cache = scratch("world", &format!("graph-{tag}-cache"));
    (jobs.into_iter())
        .map(|materials| run(&source, &cache, (layers, materials)))
        .collect()
}

/// The results of `compiled_runs` of the actors `worn`, 300 units apart, the first in the layer
/// `layer` of `layers`, the job naming the materials `first`, then `second`.
fn compiled_twice(
    tag: &str,
    worn: Worn,
    layer: &str,
    (first, second): (Value, Value),
) -> (Value, Value) {
    let jobs = vec![Some(first), Some(second)];
    let mut runs = compiled_runs(tag, (worn, (300, layer)), &layers(), jobs);
    let (_, after) = runs.pop().expect("the second compile");
    let (_, before) = runs.pop().expect("the first compile");
    (before, after)
}

/// The graphs the compile `result` read and those it compiled on the device to check them.
fn graphs_read_and_checked(result: &Value) -> (u64, u64) {
    metric_pair(result, "hlodGraphsRead", "hlodGraphsChecked")
}

/// The world of one actor per item of `worn` in `dir` — the first one `rusty`, in the HLOD layer
/// `layer`, the next ones `apart` units after each other along `x`, in the default —, each placing
/// its own model of one triangle wearing the material of that name and base colour.
fn placed(dir: &Path, worn: Worn, (apart, layer): (u32, &str)) -> PathBuf {
    let mut actors = Vec::new();
    for (at, (name, colour)) in worn.iter().enumerate() {
        let more = json!({
            "accessors": [
                {"bufferView": 0, "componentType": 5126, "type": "VEC3", "count": 3,
                 "min": [0.0, 0.0, 0.0], "max": [1.0, 1.0, 0.0]},
                {"bufferView": 1, "componentType": 5125, "type": "SCALAR", "count": 3},
            ],
            "materials": [{"name": name, "pbrMetallicRoughness": {"baseColorFactor": colour}}],
            "meshes": [{"primitives": [{"attributes": {"POSITION": 0}, "indices": 1,
                "material": 0}]}],
        });
        let path = format!("Models/Tri{at}/tri.gltf");
        model(dir, &path, json!([{"name": "Tri", "mesh": 0}]), more);
        let id = if at == 0 {
            "rusty".to_owned()
        } else {
            format!("twin{at}")
        };
        let mut actor = json!({"id": id, "source": path, "translation": [apart * at as u32, 0, 0]});
        if at == 0 {
            actor["settings"] = json!({ "hlod": layer });
        }
        actors.push(actor);
    }
    world(dir, Value::Array(actors))
}

/// The world `source` compiled into `cache` under the HLOD layers `layers`, the first the default,
/// the job naming `materials`: the images the cache holds and the result.
fn run(
    source: &Path,
    cache: &Path,
    (layers, materials): (&Value, Option<Value>),
) -> (BTreeSet<String>, Value) {
    let mut options = crate::tests::fixtures::options(source.to_path_buf(), cache.to_path_buf());
    let default = layers[0]["name"].clone();
    options.hlod = crate::Hlod::read(Some(&json!({"layers": layers, "default": default})));
    if let Some(materials) = materials {
        options.materials = MaterialOptions::read(None, None, Some(&materials));
    }
    let result = compile(&options, |_| {}).expect("the world compiles");
    (cooked(cache), result)
}

// Behaviour: a white triangle the job draws by a graph — red, glowing by the time — compiles; its
// HLOD's atlas is the one a red triangle bakes, another than the white one's; the time its bake
// freezes is told once, naming the actor, the material and the node.
#[test]
fn a_graph_actor_compiles_and_its_hlod_wears_the_graph_bake() {
    let clock = crate::tests::graphs::wire("clock");
    let node = clock["drawn"]["frozen"][0]["node"].clone();
    let graph = json!({ MATERIAL: {"graph": clock} });
    let (baked, result) = compiled("drawn", &[(MATERIAL, WHITE)], Some(graph));
    assert_eq!(
        result["metrics"]["hlodGraphsRead"], 1,
        "its graph checked once"
    );
    let (red, _) = compiled("red", &[(MATERIAL, RED)], None);
    let (white, _) = compiled("white", &[(MATERIAL, WHITE)], None);
    assert!(
        !baked.is_empty(),
        "its HLOD bakes an atlas: {}",
        result["worldRoots"]
    );
    assert_eq!(
        baked, red,
        "the graph's bake is the equivalent plain material's"
    );
    assert_ne!(baked, white, "never its glTF material's");
    let message = format!(
        "world actor \"rusty\": material \"{MATERIAL}\": its HLOD bakes node {node} (time) at a \
         fixed value"
    );
    let told = json!([{"code": "graph-node-frozen", "material": MATERIAL, "actor": "rusty",
        "message": message}]);
    assert_eq!(result["worldRoots"]["graphWarnings"], told);
}

// Behaviour: two actors whose materials share one definition, the job drawing the second by a
// graph: the merge keeps the graph's material apart (`merge::classes`), its HLOD's atlas the one a
// white and a red material bake, never the one two equivalent white materials collapse into.
#[test]
fn a_graph_material_is_never_collapsed_into_an_equivalent_plain_one() {
    let graph = json!({ TWIN: {"graph": crate::tests::graphs::wire("clock")} });
    let (baked, result) = compiled("twins", &[(MATERIAL, WHITE), (TWIN, WHITE)], Some(graph));
    let (apart, _) = compiled("twins-apart", &[(MATERIAL, WHITE), (TWIN, RED)], None);
    let (collapsed, _) = compiled("twins-white", &[(MATERIAL, WHITE), (TWIN, WHITE)], None);
    assert!(
        !baked.is_empty(),
        "its HLOD bakes: {}",
        result["worldRoots"]
    );
    assert_eq!(baked, apart, "the graph's material bakes in its own cell");
    assert_ne!(baked, collapsed, "never collapsed into the plain one");
}

// Behaviour: the warnings name only the actors a layer bakes: the actor wearing the frozen graph,
// put in a layer that keeps its materials, is told nothing, though another layer of the job bakes.
#[test]
fn a_graph_on_an_actor_no_layer_bakes_is_told_nothing() {
    let graph = json!({ MATERIAL: {"graph": crate::tests::graphs::wire("clock")} });
    let (_, result) = compiled_in(
        "kept",
        &[(MATERIAL, WHITE)],
        Some(graph),
        (layers(), "plain"),
    );
    assert!(
        result["worldRoots"].get("graphWarnings").is_none(),
        "{}",
        result["worldRoots"]
    );
}

// Behaviour: under layers that bake nothing, no graph is checked on the device — a machine with no
// GPU compiles the world — and none is told.
#[test]
fn a_graph_no_layer_bakes_is_never_checked() {
    let graph = json!({ MATERIAL: {"graph": crate::tests::graphs::wire("clock")} });
    let kept = json!([{"name": "plain", "builder": "merge"}]);
    let (_, result) = compiled_in(
        "unbaked",
        &[(MATERIAL, WHITE)],
        Some(graph),
        (kept, "plain"),
    );
    assert_eq!(graphs_read_and_checked(&result), (0, 0));
    assert!(result["worldRoots"].get("graphWarnings").is_none());
}

// Behaviour: a merged cell of five materials, one cluster each, compiles: twelve nodes over five
// clusters, a node over each material's beside the tree above them.
#[test]
fn a_merged_cell_of_a_cluster_a_material_compiles() {
    let colours = [0.1, 0.3, 0.5, 0.7, 0.9].map(|red| [red, 0.2, 0.4, 1.0]);
    let names = [MATERIAL, "second", "third", "fourth", "fifth"];
    let worn: Vec<_> = names.into_iter().zip(colours).collect();
    let kept = json!([{"name": "plain", "builder": "merge"}]);
    let (_, result) = compiled_in("five", &worn, None, (kept, "plain"));
    assert_eq!(
        result["worldRoots"]["pages"],
        json!(5),
        "{}",
        result["worldRoots"]
    );
}

mod edits;
mod refused;
