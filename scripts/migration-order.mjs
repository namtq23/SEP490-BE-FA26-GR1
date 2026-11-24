/** Validate completed migrations by membership, preserving gaps as errors after branch merges. */
export function validateMigrationPrefix(files, completed) {
  const done = new Set(completed);
  if (done.size !== completed.length) throw new Error('Duplicate completed migrations');
  const known = new Set(files);
  for (const name of done) {
    if (!known.has(name)) throw new Error(`Unknown completed migration: ${name}`);
  }
  let missing;
  for (const name of files) {
    if (!done.has(name)) missing ??= name;
    else if (missing) throw new Error(`Not run migration ${missing} precedes completed ${name}`);
  }
}
