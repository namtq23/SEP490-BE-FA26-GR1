/**
 * Validate completed migrations by membership, preserving gaps as errors after branch merges.
 * `previouslyAppliedBranch`: names allowed to have run ahead of pending main migrations — one flat list,
 * or a list of independent groups (each group keeps its own internal order).
 */
export function validateMigrationPrefix(files, completed, previouslyAppliedBranch = []) {
  const done = new Set(completed);
  if (done.size !== completed.length) throw new Error('Duplicate completed migrations');
  const known = new Set(files);
  for (const name of done) {
    if (!known.has(name)) throw new Error(`Unknown completed migration: ${name}`);
  }
  const groups = Array.isArray(previouslyAppliedBranch[0])
    ? previouslyAppliedBranch
    : [previouslyAppliedBranch];
  const branch = new Set(groups.flat());
  let missing;
  for (const name of files) {
    if (!done.has(name)) missing ??= name;
    else if (missing && !branch.has(name))
      throw new Error(`Not run migration ${missing} precedes completed ${name}`);
  }
  for (const group of groups) {
    const members = new Set(group);
    if (members.size)
      validateMigrationPrefix(
        files.filter((name) => members.has(name)),
        completed.filter((name) => members.has(name)),
      );
  }
}
