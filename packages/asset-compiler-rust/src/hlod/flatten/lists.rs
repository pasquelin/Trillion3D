//! The list helpers the charts, the solvers and the simplifier share.

/// `item` appended to `list` unless already there.
pub(crate) fn push_unique(list: &mut Vec<u32>, item: u32) {
    if !list.contains(&item) {
        list.push(item);
    }
}

/// `value` added to the entry of `column` in the sparse row `entries`, appended where it has none:
/// the entries stay in the order their columns first appeared.
pub(crate) fn sum_into_entry(entries: &mut Vec<(usize, f64)>, column: usize, value: f64) {
    match entries.iter_mut().find(|(at, _)| *at == column) {
        Some((_, sum)) => *sum += value,
        None => entries.push((column, value)),
    }
}
