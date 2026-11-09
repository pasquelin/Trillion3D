//! Format-free JSON helpers shared by the compiler's reports and its binary.
use serde_json::{Map, Value};

/// Copies every field of `fields`, an object, into `target`, an object.
pub fn merge(target: &mut Value, fields: Value) {
    if let (Some(target), Value::Object(fields)) = (target.as_object_mut(), fields) {
        target.extend(fields);
    }
}

/// The fields of `object` that `keys` names, each copied; none of no object.
pub fn picked(object: Option<&Map<String, Value>>, keys: &[&str]) -> Map<String, Value> {
    let field = |key: &&str| Some((key.to_string(), object?.get(*key)?.clone()));
    keys.iter().filter_map(field).collect()
}

/// The unsigned integer `value` holds — a rank, a count, an offset —; none for no such integer, or
/// one past what this machine addresses (a page's 32 bits), never wrapped onto a smaller one.
pub fn as_usize(value: &Value) -> Option<usize> {
    usize::try_from(value.as_u64()?).ok()
}

/// The rows of table `name` of `document`, none when it holds none.
pub fn array<'a>(document: &'a Value, name: &str) -> &'a [Value] {
    document[name].as_array().map_or(&[][..], Vec::as_slice)
}
