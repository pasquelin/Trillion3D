use super::*;
use serde_json::json;

// Behaviour: an object standing as itself is no merged layer's source — its mesh's LODs are never
// cut for one —, its neighbours' are; its object settings say so, by a rule naming its rank or by
// its own node.
#[test]
fn an_object_standing_as_itself_is_no_merged_source() {
    let hlod = Hlod::read(Some(&json!({"levels": 2}))).expect("reads");
    let g = json!({"nodes": [{"mesh": 0}, {"mesh": 1}, {"mesh": 2, "extras": {HLOD_INSTANCE_MARK: true}}]});
    let rule = json!({"objects": [{"match": {"index": 0}, HLOD_INSTANCE_MARK: true}]});
    let objects = ObjectSettings::read(Some(&rule)).expect("reads");
    let assignments = hlod.assignments(&g, &objects).expect("assigned");
    let instanced: Vec<bool> = assignments.iter().map(|a| a.instanced).collect();
    assert_eq!(instanced, [true, false, true]);
    let chosen = (0..3).collect();
    let merged = hlod
        .merged_meshes(&g, &chosen, &assignments)
        .expect("meshes");
    assert_eq!(merged, [1].into());
}

// Behaviour: a world actor's layer assigns its node below the node's own mark and the job's rules,
// over the default; it is no mark — a node no HLOD takes is never told for it —; an object out of
// the HLOD takes none; a layer the job does not name is none (`a_layer_the_job_lacks_is_dropped`).
#[test]
fn an_actors_layer_assigns_as_a_mark_but_is_never_told_unplaced() {
    let chain = json!({"layers": [
        {"name": "near", "builder": "instanced", "parent": "far"},
        {"name": "far", "builder": "instanced"}],
        "assign": [{"match": {"node": "ruled"}, "layer": "near"}]});
    let hlod = Hlod::read(Some(&chain)).expect("reads");
    let layer = crate::ACTOR_LAYER_EXTRA;
    let g = json!({"nodes": [
        {"mesh": 0, "extras": {layer: "far"}},
        {"mesh": 0, "extras": {HLOD_MARK: "near", layer: "far"}},
        {"mesh": 0, "name": "ruled", "extras": {layer: "far"}},
        {"mesh": 0, "extras": {layer: "far", HLOD_INCLUDE_MARK: false}},
        {"mesh": 0, "extras": {"actor": "a", layer: "nowhere"}}]});
    let objects = ObjectSettings::default();
    let assigned = |node| hlod.assigned(&g, node, &objects).expect("assigned");
    let (near, far) = (Some(0), Some(1));
    assert_eq!(assigned(0).layer, far);
    assert_eq!(assigned(1).layer, near, "the node's own mark wins");
    assert_eq!(
        (assigned(2).layer, assigned(2).overruled),
        (near, None),
        "the rule wins"
    );
    assert_eq!(assigned(3).layer, None, "out of the HLOD");
    let marked: Vec<bool> = (0..5)
        .map(|node| crate::compiler::args::marked(&g, node))
        .collect();
    assert_eq!(marked, [false, true, false, false, false]);
    // A job naming no HLOD builds none: the actor's layer names nothing, told nothing.
    let none = Hlod::default();
    let nothing = none.assigned(&g, 0, &objects).expect("assigned");
    assert_eq!(nothing.layer, None);
    let actor = json!({"nodes": [g["nodes"][0].clone()]});
    assert!(none.dropped_layers(&actor).is_empty());
}

// Behaviour: a mark or a world actor's layer naming no layer of the job — a typo, no text, a mark
// in a job naming no HLOD — stops nothing: the node takes the layer the rest gives it, a rule's or
// the default, and the drop is told once under its code — an actor's once whatever its nodes,
// those drawing nothing among them —, naming the node or the actor's setting.
#[test]
fn a_layer_the_job_lacks_is_dropped() {
    let chain = json!({"layers": [
        {"name": "near", "builder": "instanced", "parent": "far"},
        {"name": "far", "builder": "instanced"}],
        "assign": [{"match": {"node": "ruled"}, "layer": "near"}], "default": "far"});
    let hlod = Hlod::read(Some(&chain)).expect("reads");
    let layer = crate::ACTOR_LAYER_EXTRA;
    let g = json!({"nodes": [
        {"mesh": 0, "extras": {"actor": "a", layer: "nowhere"}},
        {"extras": {"actor": "a", layer: "nowhere"}},
        {"mesh": 0, "name": "ruled", "extras": {HLOD_MARK: "nowhere"}},
        {"mesh": 0, "name": "Odd", "extras": {HLOD_MARK: 5}}]});
    let objects = ObjectSettings::default();
    let layers: Vec<Option<usize>> = (hlod.assignments(&g, &objects).expect("assigned").iter())
        .map(|assigned| assigned.layer)
        .collect();
    assert_eq!(
        layers,
        [Some(1), None, Some(0), Some(1)],
        "the default, a rule"
    );
    let told = [
        (
            "world-actor-setting-dropped",
            "world actor \"a\": settings.hlod names nowhere, which is none of near, far: ignored",
        ),
        (
            "hlod-mark-dropped",
            "node ruled: extras.hlod marks nowhere, which is none of near, far: ignored",
        ),
        (
            "hlod-mark-dropped",
            "node Odd: extras.hlod marks 5, which is no text: ignored",
        ),
    ];
    let told = told.map(|(code, why)| (code, why.to_string()));
    assert_eq!(hlod.dropped_layers(&g), told);
    let none = Hlod::default();
    let marked = json!({"nodes": [{"mesh": 0, "name": "Lamp", "extras": {HLOD_MARK: "near"}}]});
    assert_eq!(
        none.assigned(&marked, 0, &objects).expect("assigned").layer,
        None
    );
    let why = "node Lamp: extras.hlod marks near, but the job names no hlod: ignored";
    assert_eq!(
        none.dropped_layers(&marked),
        [("hlod-mark-dropped", why.to_string())]
    );
}
