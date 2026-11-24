import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateMigrationPrefix } from './migration-order.mjs';

test('accepts fresh databases and pending suffixes', () => {
  validateMigrationPrefix(['a', 'b', 'c'], []);
  validateMigrationPrefix(['a', 'b', 'c'], ['a', 'b']);
});
test('accepts already completed migrations executed across branches', () => {
  validateMigrationPrefix(['a', 'b', 'c', 'd'], ['a', 'c', 'b']);
});
test('rejects missing earlier migrations, unknown names and duplicates', () => {
  assert.throws(() => validateMigrationPrefix(['a', 'b', 'c'], ['a', 'c']), /Not run migration b/);
  assert.throws(() => validateMigrationPrefix(['a'], ['x']), /Unknown completed/);
  assert.throws(() => validateMigrationPrefix(['a'], ['a', 'a']), /Duplicate/);
});

test('permits only the known local branch ahead of pending main migrations', () => {
  validateMigrationPrefix(['a', 'b', 'c', 'd'], ['a', 'c', 'd'], ['c', 'd']);
  assert.throws(() => validateMigrationPrefix(['a', 'b', 'c', 'd'], ['a', 'd'], ['c', 'd']), /Not run/);
  assert.throws(() => validateMigrationPrefix(['a', 'b', 'c', 'd'], ['b', 'c'], ['c', 'd']), /Not run/);
});
