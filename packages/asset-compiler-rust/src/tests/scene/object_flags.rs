//! The flags the job's object settings carry into the node table and the cell rows: whether a
//! view's primed depth draws an object (`farField`).
//!
//! Provenance: the glTF the compilation publishes as `source.gltf`, built from the repository's own
//! triangle fixture, as `scene_tables.rs` builds its cases.
use super::scene_tables::with_bounds;
use super::*;

/// The scratch root and the options of a compile of a root with three nodes drawing the mesh —
/// "left", "right" and "plain" —, the job's `objectSettings.objects` being `rules`.
fn three_objects(rules: Value) -> (Scratch, Options) {
    let (root, mut options) = fixture();
    let mut gltf = read_gltf(&options);
    with_bounds(&mut gltf);
    gltf["scenes"] = json!([{"nodes": [0]}]);
    gltf["nodes"] = json!([
        {"name": "root", "children": [1, 2, 3]},
        {"name": "left", "mesh": 0},
        {"name": "right", "mesh": 0},
        {"name": "plain", "mesh": 0},
    ]);
    write_gltf(&options, &gltf, None);
    options.object_settings = crate::ObjectSettings::read(Some(&json!({ "objects": rules })));
    (root, options)
}

#[test]
fn an_object_naming_far_field_carries_it_in_its_core_node_or_its_cell_row() {
    // Provenance: the job's `objectSettings.farField`, read like every object setting. "left"
    // streams in a cell row; "right" is always loaded, so the core keeps it; "plain" names none.
    let (_root, options) = three_objects(json!([
        {"match": "left", "farField": true},
        {"match": "right", "spatiallyLoaded": false, "farField": true},
    ]));
    let (_options, tables, directory) = partition::compiled_full(options);
    let core = tables["nodes"].as_array().expect("nodes");
    let flagged: Vec<_> = (core.iter())
        .filter(|node| node.get("farField").is_some())
        .map(|node| node["name"].clone())
        .collect();
    assert_eq!(flagged, vec![json!("right")], "{tables}");
    let rows = partition::cell_nodes(&directory);
    let far = (rows.iter())
        .filter(|row| row.get("farField") == Some(&json!(true)))
        .count();
    assert_eq!(far, 1, "the one object that streams: {rows:?}");
}

// Behaviour: two meshes of one content under two names, a rule naming one of them: each object
// compiles with the settings the node list gives it — "panel" alone a far-field object in the
// compiled node table —, the compile resolving the rule on each node's own mesh as the list does,
// whatever sharing the meshes' content allows.
#[test]
fn a_rule_naming_one_of_two_identical_meshes_compiles_as_the_list_says() {
    let (_root, mut options) = fixture();
    let mut gltf = read_gltf(&options);
    with_bounds(&mut gltf);
    gltf["meshes"][0]["name"] = json!("Door");
    let mut panel = gltf["meshes"][0].clone();
    panel["name"] = json!("Panel");
    gltf["meshes"].as_array_mut().expect("meshes").push(panel);
    gltf["scenes"] = json!([{"nodes": [0]}]);
    gltf["nodes"] = json!([
        {"name": "root", "children": [1, 2]},
        {"name": "door", "mesh": 0},
        {"name": "panel", "mesh": 1},
    ]);
    write_gltf(&options, &gltf, None);
    let rule = json!({"match": {"mesh": "Panel"}, "farField": true});
    let settings = json!({"spatiallyLoaded": false, "objects": [rule]});
    options.object_settings = crate::ObjectSettings::read(Some(&settings));
    let listed = crate::list_nodes(&options, |_| {}).expect("the nodes list");
    let (_options, tables, _directory) = partition::compiled_full(options);
    let named = |nodes: &Value, name: &str| {
        let nodes = nodes.as_array().expect("nodes");
        nodes.iter().find(|node| node["name"] == name).cloned()
    };
    for (name, far) in [("door", false), ("panel", true)] {
        let listed = named(&listed["nodes"], name).expect(name);
        assert_eq!(
            listed["settings"]["farField"],
            json!(far),
            "the list: {name}"
        );
        let compiled = named(&tables["nodes"], name).expect(name);
        let flagged = compiled.get("farField") == Some(&json!(true));
        assert_eq!(flagged, far, "the compile: {name}: {tables}");
    }
}
