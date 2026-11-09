//! The node list: each node by its rank, and what it is — its mesh, its materials, its `extras`,
//! and the settings the job's rules resolve for it.
use super::*;
use crate::tests::directories::scratch;
use crate::tests::fixtures::{options, triangle_bin, triangle_gltf};

/// The node tree of `g` under the job's `objectSettings` and `hlod` fields, each none for `null`.
fn tree_under(g: &Value, objects: Value, hlod: Value) -> Result<Value> {
    let objects = ObjectSettings::read(Some(&objects)).expect("the object settings read");
    let hlod = Hlod::read(Some(&hlod)).expect("the HLOD reads");
    node_tree(g, (&objects, &hlod))
}

/// The settings of a node no rule, scene setting or `extras` names: every default, in no layer.
fn defaults() -> Value {
    json!({
        "spatiallyLoaded": true, "skinnedInstance": false, "drawDistance": false,
        "runtimeGrid": null, "farField": false, "hlodInclude": true, "hlodInstance": false,
        "hlod": null,
    })
}

// Behaviour: the list names every node by its rank, with its name, its parent and whether it
// draws a mesh, and the roots the compile renders; an unnamed node is listed all the same, and a
// node of a document naming no mesh, no material and no rule has none of them and every default.
#[test]
fn the_list_names_every_node_by_its_rank_with_its_parent() {
    let g = json!({
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"name": "Root", "children": [1, 2]}, {"mesh": 0}, {"name": "Lamp", "mesh": 1}],
    });
    let listed = tree_under(&g, Value::Null, Value::Null).expect("lists");
    assert_eq!(
        (&listed["status"], &listed["roots"]),
        (&json!("ready"), &json!([0]))
    );
    let tree: Vec<Value> = (listed["nodes"].as_array().expect("nodes").iter())
        .map(|n| json!([n["index"], n["name"], n["parent"], n["mesh"]]))
        .collect();
    let expected = json!([
        [0, "Root", null, false],
        [1, null, 0, true],
        [2, "Lamp", 0, true]
    ]);
    assert_eq!(json!(tree), expected);
    assert_eq!(
        listed["nodes"][0],
        json!({"index": 0, "name": "Root", "parent": null, "mesh": false, "meshName": null,
               "materials": [], "extras": null, "settings": defaults()})
    );
    // Without a scene, the roots are the hierarchy's, as the compile takes them; a hierarchy
    // that closes on itself, or names a node the document lacks, is refused.
    let unscened = json!({"nodes": [{"children": [1]}, {}, {}]});
    let listed = tree_under(&unscened, Value::Null, Value::Null).expect("lists");
    assert_eq!(listed["roots"], json!([0, 2]));
    for refused in [
        json!({"nodes": [{"children": [1]}, {"children": [0]}]}),
        json!({"nodes": [{"children": [5]}]}),
    ] {
        assert!(
            tree_under(&refused, Value::Null, Value::Null).is_err(),
            "{refused}"
        );
    }
}

/// A scene of a group and three objects: `Seat` draws `Chair`, whose primitives wear `Wood`, an
/// unnamed material and none; `Lamp` and `Broken` draw `Bulb`. The `extras` set `Seat`'s far field,
/// mark `Lamp` for the `near` layer, and give `Broken` a setting that does not read.
fn furnished() -> Value {
    json!({
        "materials": [{"name": "Wood"}, {}],
        "meshes": [
            {"name": "Chair", "primitives": [{"material": 0}, {"material": 1}, {}]},
            {"name": "Bulb", "primitives": [{"material": 1}]},
        ],
        "nodes": [
            {"name": "Room", "children": [1, 2, 3], "extras": {"set": "kitchen"}},
            {"name": "Seat", "mesh": 0, "extras": {"farField": true, "kind": "prop"}},
            {"name": "Lamp", "mesh": 1, "extras": {"hlod": "near"}},
            {"name": "Broken", "mesh": 1, "extras": {"spatiallyLoaded": "no"}},
        ],
    })
}

// Behaviour: each node says what it is — its mesh's name, its primitives' material names in
// order (`null` for one unnamed or none), its `extras` as written — and the settings the compile
// resolves for it: the first rule naming it by its mesh, a material or an `extras` value, then the
// scene's setting, then its own `extras`, then the default, and the HLOD layer its mark or the
// first rule matching it gives it; a node whose settings do not read carries the refusal instead.
#[test]
fn the_list_says_what_each_node_is_and_the_settings_it_compiles_with() {
    let objects = json!({"drawDistance": {"max": 50}, "objects": [
        {"match": {"mesh": "Chair"}, "runtimeGrid": "props"},
        {"match": {"material": "Wood"}, "hlodInstance": true},
        {"match": {"extras": {"kind": "prop"}}, "spatiallyLoaded": false},
        {"match": "Lamp", "skinnedInstance": {"clip": "Walk", "mobility": "static"}},
    ]});
    let hlod = json!({"layers": [{"name": "near", "builder": "instanced"}],
                      "assign": [{"match": {"material": "Wood"}, "layer": "near"}]});
    let listed = tree_under(&furnished(), objects, hlod).expect("lists");
    let nodes = listed["nodes"].as_array().expect("nodes");
    let distance = json!({"min": 0.0, "max": 50.0, "perInstance": false});
    let mut room = defaults();
    room["drawDistance"] = distance.clone();
    assert_eq!(
        nodes[0],
        json!({"index": 0, "name": "Room", "parent": null, "mesh": false, "meshName": null,
               "materials": [], "extras": {"set": "kitchen"}, "settings": room})
    );
    assert_eq!(
        nodes[1],
        json!({"index": 1, "name": "Seat", "parent": 0, "mesh": true, "meshName": "Chair",
               "materials": ["Wood", null, null], "extras": {"farField": true, "kind": "prop"},
               "settings": {"spatiallyLoaded": false, "skinnedInstance": false,
                            "drawDistance": distance, "runtimeGrid": "props", "farField": true,
                            "hlodInclude": true, "hlodInstance": true, "hlod": "near"}})
    );
    let walk = json!({"clip": "Walk", "looping": true, "playRate": 1.0, "position": 0.0,
                      "boundsScale": 1.0, "animationMinScreenSize": 0.0, "mobility": "static"});
    assert_eq!(
        (&nodes[2]["meshName"], &nodes[2]["materials"]),
        (&json!("Bulb"), &json!([null]))
    );
    assert_eq!(
        nodes[2]["settings"],
        json!({"spatiallyLoaded": true, "skinnedInstance": walk, "drawDistance": distance,
               "runtimeGrid": null, "farField": false, "hlodInclude": true,
               "hlodInstance": false, "hlod": "near"})
    );
    assert!(nodes[..3].iter().all(|n| n.get("refusal").is_none()));
    let broken = &nodes[3];
    assert_eq!(
        (&broken["settings"], &broken["refusal"]["code"]),
        (&Value::Null, &json!("INVALID_OPTIONS"))
    );
    let message = broken["refusal"]["message"].as_str().expect("message");
    assert!(
        message.starts_with("nodes[3].extras.spatiallyLoaded"),
        "{message}"
    );
}

// Behaviour: a mesh or material rank past what a 32-bit word holds names none on every machine —
// the browser's module never cuts 2³² to rank 0 —: the node drawing it lists no mesh's name, the
// primitive wearing it no material's.
#[test]
fn a_rank_past_the_word_names_nothing() {
    let wide = 1u64 << 32;
    let g = json!({"materials": [{"name": "Wood"}],
        "meshes": [{"name": "Chair", "primitives": [{"material": wide}, {"material": 0}]}],
        "nodes": [{"mesh": wide}, {"mesh": 0}]});
    let listed = tree_under(&g, Value::Null, Value::Null).expect("lists");
    let named = |node: usize| {
        let entry = &listed["nodes"][node];
        json!([entry["meshName"], entry["materials"]])
    };
    assert_eq!(named(0), json!([null, []]));
    assert_eq!(named(1), json!(["Chair", [null, "Wood"]]));
}

// Behaviour: the list a job runs reads the job's own `objectSettings` and `hlod`, as its compile
// does: a rule naming a material and the default layer reach the node that draws.
#[test]
fn the_list_reads_the_jobs_own_settings() {
    let root = scratch("listing", "job-settings");
    let mut g = triangle_gltf(
        json!({"uri": "tri.bin", "byteLength": 48}),
        json!([{"name": "Root", "children": [1]}, {"name": "Tri", "mesh": 0}]),
    );
    g["materials"] = json!([{"name": "Paint"}]);
    g["meshes"][0]["primitives"][0]["material"] = json!(0);
    fs::write(root.join("tri.gltf"), serde_json::to_vec(&g).expect("json")).expect("gltf");
    fs::write(root.join("tri.bin"), triangle_bin()).expect("bin");
    let mut job = options(root.join("tri.gltf"), root.join("cache"));
    let rules = json!({"objects": [{"match": {"material": "Paint"}, "hlodInstance": true}]});
    job.object_settings = ObjectSettings::read(Some(&rules));
    let layers = json!({"layers": [{"name": "near", "builder": "instanced"}], "default": "near"});
    job.hlod = Hlod::read(Some(&layers));
    let listed = list_nodes(&job, |_| {}).expect("lists");
    let settings = |at: usize| &listed["nodes"][at]["settings"];
    assert_eq!(
        (&settings(1)["hlodInstance"], &settings(1)["hlod"]),
        (&json!(true), &json!("near"))
    );
    assert_eq!(
        (&settings(0)["hlodInstance"], &settings(0)["hlod"]),
        (&json!(false), &Value::Null)
    );
    assert_eq!(listed["nodes"][1]["materials"], json!(["Paint"]));
    fs::remove_dir_all(root).expect("cleanup");
}
