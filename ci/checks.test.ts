// The checks that guard the pipeline are code too.
import { describe, expect, it } from 'vitest';
import { areasOf, check, checkRepo, groupsOf, matrixOf } from './check-unit-areas.ts';

const yml = (areas: string, cases: string) => `unit:
  parallel:
    matrix:
      - AREA: [${areas}]
  script:
    - |
      case "$AREA" in
${cases}
      esac
`;
const line = (area: string, tests: string, filter: string) => `        ${area})  TESTS=${tests};  FILTER='${filter}' ;;`;
const file = (...groups: string[]) => groups.map((g) => `describe('${g}', () => {});`).join('\n');

describe('unit areas check', () => {
  it('F-043: every test group in this checkout runs in a GitLab unit area (a new test file needs its area)', () => {
    expect(checkRepo()).toEqual([]);
  });
  it('reads the matrix, the cases and the groups', () => {
    const y = yml('a, b', [line('a', 'x.test.ts', 'one|two'), line('b', 'y.test.ts', 'three')].join('\n'));
    expect(matrixOf(y)).toEqual(['a', 'b']);
    expect(areasOf(y).map((a) => [a.area, a.tests, a.filter.source])).toEqual([['a', 'x.test.ts', 'one|two'], ['b', 'y.test.ts', 'three']]);
    expect(groupsOf("describe('one', () => {});\ndescribe.each(list)('two %s', () => {});\ndescribe.skip(`three`, () => {});\n  describe('nested', () => {});")).toEqual(['one', 'two %s', 'three']);
  });

  it('F-015: fails for a test group no job runs, and for a job that would run nothing', () => {
    const y = yml('a, dead', [line('a', 'x.test.ts', 'one'), line('dead', 'x.test.ts', 'renamed away')].join('\n'));
    const errors = check(y, { 'x.test.ts': file('one', 'two'), 'new.test.ts': file('brand new') });
    expect(errors).toEqual([
      'area dead: filter /renamed away/ matches no test group in x.test.ts: the job would run nothing',
      'x.test.ts: "two" is run by no unit area',
      'new.test.ts: "brand new" is run by no unit area',
    ]);
  });

  it('fails for an area missing from the matrix, a case missing for a matrix entry, and a file that is gone', () => {
    const y = yml('a, ghost', [line('a', 'x.test.ts', 'one'), line('b', 'gone.test.ts', 'one')].join('\n'));
    expect(check(y, { 'x.test.ts': file('one') })).toEqual([
      'area b has a case but is not in the AREA matrix: it never runs',
      'AREA ghost is in the matrix but has no case',
      'area b runs gone.test.ts, which does not exist',
    ]);
  });

  it("an area with FILTER '.' owns its whole file, so a describe added to it later still runs", () => {
    const y = yml('a', line('a', 'x.test.ts', '.'));
    expect(check(y, { 'x.test.ts': file('one', 'added later', 'and another') })).toEqual([]);
  });

  it('passes when every group has a job; the soak, the migration test and database groups run elsewhere', () => {
    const y = yml('a', line('a', 'x.test.ts', 'one|two'));
    expect(check(y, { 'x.test.ts': file('one', 'two', 'MariaDbStore'), 'server/soak.test.ts': file('seed soak'), 'server/db/migrate.test.ts': file('migrations') })).toEqual([]);
  });
});

describe('compose smoke script', () => {
  /** True when the restart check compares the migrations logged before and after the restart, not against a fixed number. */
  const countsMigrationsBeforeAndAfter = (script: string) =>
    !/grep -c 'migrated 0[^|]*\|\s*grep -q?v? '\^\d+\$'/.test(script) && /MIGRATED="\$\(/.test(script) && /!= "\$MIGRATED"/.test(script);

  it('F-020: the restart check does not assume how many migrations there are', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    // The check was written when there were two migration files ("the log must say `migrated` exactly twice").
    // With the fifth file it could only fail, and nobody saw: that GitLab job had never run.
    const old = `if dc logs mes | grep -c 'migrated 00' | grep -qv '^2$'; then`;
    expect(countsMigrationsBeforeAndAfter(old)).toBe(false);
    expect(countsMigrationsBeforeAndAfter(readFileSync(join(import.meta.dirname, 'compose-smoke.sh'), 'utf8'))).toBe(true);
  });
});

describe('git hygiene', () => {
  it('F-023: no file ends in a blank line or has trailing spaces (what the CI checks job refuses)', async () => {
    const { execFileSync } = await import('node:child_process');
    const { readFileSync, existsSync } = await import('node:fs');
    const { join } = await import('node:path');
    const root = join(import.meta.dirname, '..');
    // Tracked files and new ones not yet added: a new file is where this slips in (FloorPlan.tsx, pull request #9).
    const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
      .split('\n')
      .filter((f) => /\.(ts|tsx|css|html|md|yml|yaml|json|sql|sh|cnf|template|mjs)$/.test(f) || /(^|\/)Dockerfile$/.test(f))
      .filter((f) => existsSync(join(root, f)));
    expect(files.length).toBeGreaterThan(100);
    const bad: string[] = [];
    for (const f of files) {
      const text = readFileSync(join(root, f), 'utf8').replace(/\r\n/g, '\n');
      if (/\n[ \t]*\n$/.test(text)) bad.push(`${f}: blank line at the end of the file`);
      const line = text.split('\n').findIndex((l) => /[ \t]+$/.test(l));
      if (line >= 0) bad.push(`${f}:${line + 1}: trailing whitespace`);
    }
    expect(bad).toEqual([]);
  });

  it('F-026: a press in the line builder that drags nothing selects no text', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    // Pressing on a station that cannot be dragged, then moving, selected the text of the page.
    const css = readFileSync(join(import.meta.dirname, '..', 'src', 'styles.css'), 'utf8');
    expect(css).toMatch(/\.floor \{[^}]*user-select: none/);
  });

  it('F-028: the dashboard does not wear the line builder\u2019s class names', async () => {
    // The dashboard's figure tiles had class "tile"; so do the station tiles of the line builder, whose styles
    // (86 px wide, centred, a fixed height) squashed the dashboard's eight headline figures into overlapping text.
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const ui = join(import.meta.dirname, '..', 'src', 'ui');
    const classes = (file: string) => new Set([...readFileSync(join(ui, file), 'utf8').matchAll(/className=(?:"([^"]+)"|\{`([^`]+)`\})/g)].flatMap((m) => (m[1] ?? m[2]).split(/[\s${}?:'`]+/)).filter((c) => /^[a-z][a-z0-9-]*$/.test(c)));
    // The builder's own blocks: styled on their own in styles.css, wherever they stand on the page.
    const builder = ['tile', 'slot', 'belt', 'floor', 'bin-card', 'floor-bin', 'floor-inspect'];
    const css = readFileSync(join(ui, '..', 'styles.css'), 'utf8');
    for (const c of builder) expect(css, c).toMatch(new RegExp(`^\\.${c}[ ,.:{]`, 'm'));
    const worn = [...new Set([...classes('DashboardView.tsx'), ...classes('Analytics.tsx')])].filter((c) => builder.includes(c));
    expect(worn).toEqual([]);
  });

  it('F-032: the dashboard\u2019s figure tiles are styled under .dash, so the game\u2019s run figures keep their own look', async () => {
    // 2026-12-19, the game on an iPhone 13: the run's figures (week, sets shipped, bank...) were spread over a whole
    // screen. The dashboard's tiles (class "stat", F-028) had their padding and border in a rule for every ".stat",
    // and the game's run figures are ".stat" too.
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const css = readFileSync(join(import.meta.dirname, '..', 'src', 'styles.css'), 'utf8').replace(/\r\n/g, '\n');
    expect(css).not.toMatch(/^\.stat \{[^}]*padding/m);
    expect(css).toMatch(/^\.dash \.stat \{[^}]*padding/m);
  });

  it('F-033: the line builder\u2019s slots are not held to the station grid\u2019s 52 px, so its tiles keep their height', async () => {
    // 2026-12-19, the game on an iPhone 13: the tiles on the line were 48 px tall, with "Mk I" over the station's name.
    // An older rule, .slot { height: 52px } (the station grid's set slots), also held the line builder's .slot; a tile
    // shrank to fit it (to 93 of its 118 px on a desktop, cramping long names; to 48 px on a phone).
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const css = readFileSync(join(import.meta.dirname, '..', 'src', 'styles.css'), 'utf8').replace(/\r\n/g, '\n');
    expect(css).toMatch(/^\.belt \.slot \{[^}]*height: auto/m);
    expect(css).toMatch(/^\.tile \{[^}]*flex: none/m);
  });

  it('F-035: the line builder fills the workbench\u2019s fixed height, so a long inspector scrolls inside it instead of being cut off', async () => {
    // 2026-12-19: CNC routing's inspector was 920 px tall in a 522 px workbench; its Upgrade to Mk II button was below the cut.
    // .dock-pane > .floor { height: 100% } took 100% of a pane with no height of its own (auto), so the line builder grew to
    // its content and the workbench (overflow: hidden) clipped it; the inspector's own scrolling never started.
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const css = readFileSync(join(import.meta.dirname, '..', 'src', 'styles.css'), 'utf8').replace(/\r\n/g, '\n');
    expect(css).toMatch(/^\.dock-pane:has\(> \.floor\) \{[^}]*height: 100%/m);
    expect(css).toMatch(/^\.ins-body \{[^}]*overflow-y: auto/m);
  });
});
