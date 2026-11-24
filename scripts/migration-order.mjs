/** Validate completed migrations by membership, preserving gaps as errors after branch merges. */
export function validateMigrationPrefix(files, completed, previouslyAppliedBranch = []) {
  const done = new Set(completed);
  if (done.size !== completed.length) throw new Error('Duplicate completed migrations');
  const known = new Set(files);
  for (const name of done) {
    if (!known.has(name)) throw new Error(`Unknown completed migration: ${name}`);
  }
  let missing;
  const branch = new Set(previouslyAppliedBranch);
  for (const name of files) {
    if (!done.has(name)) missing ??= name;
    else if (missing && !branch.has(name))
      throw new Error(`Not run migration ${missing} precedes completed ${name}`);
  }
  if (branch.size)
    validateMigrationPrefix(
      files.filter((name) => branch.has(name)),
      completed.filter((name) => branch.has(name)),
    );
}
