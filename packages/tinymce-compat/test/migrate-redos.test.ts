// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { closing, entries, strings } from '../src/migrate/js';
import { rewriteSource } from '../src/migrate/rewrite';
import { scanFile } from '../src/migrate/scan';

/**
 * A project's files are text no one checked: reading them must stay fast on hostile input, since
 * patterns that backtrack badly would hang the command.
 */

const timed = (run: () => unknown) => {
  const started = performance.now();
  run();
  return performance.now() - started;
};

const NASTY = [
  '<script src="' + 'a'.repeat(200_000),
  '<script ' + ' x="1"'.repeat(40_000),
  'import ' + 'a,'.repeat(100_000),
  'import {' + ' a as b,'.repeat(40_000) + " from 'tinymce'",
  "require('" + 'tinymce/'.repeat(30_000),
  'tinymce.init(' + '{'.repeat(50_000),
  'tinymce.init({' + "'a".repeat(50_000),
  'tinymce.init({ a: `' + '${'.repeat(20_000),
  '<Editor ' + 'init={{'.repeat(20_000),
  "import Editor from '@tinymce/tinymce-vue';<editor " + ':init="{'.repeat(20_000),
  '/'.repeat(200_000),
  '<tinymce-editor ' + 'a="'.repeat(50_000),
];

describe('the migration reads hostile files quickly', () => {
  it.each(NASTY.map((text, i) => [i, text] as const))('input %i', (_i, text) => {
    const ms = timed(() => {
      const findings = scanFile(text, { angular: true });
      rewriteSource(text, findings, '0.10.0');
    });
    expect(ms).toBeLessThan(2_000);
  });

  it('the object reader on deep and unclosed input', () => {
    const deep = '{'.repeat(100_000) + '}'.repeat(100_000);
    expect(timed(() => closing(deep, 0))).toBeLessThan(2_000);
    const wide = `{${'a: 1, '.repeat(100_000)}}`;
    expect(timed(() => entries(wide, 0, closing(wide, 0)))).toBeLessThan(2_000);
    expect(timed(() => strings(`[${"'x', ".repeat(100_000)}]`))).toBeLessThan(2_000);
  });
});
