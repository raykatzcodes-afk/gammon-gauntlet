// Checks on the game's stylesheet that need the file system (the browser code's own tests cannot read files).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('class names on the stage', () => {
  it('F-011: the station card does not borrow the name of a page layout class', () => {
    // `.below` lays out the bench row in two columns. A card given the class `below` was squeezed into a 38 px column, so its text was cut off.
    const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
    const stage = readFileSync(new URL('../src/ui/Stage3D.tsx', import.meta.url), 'utf8');
    const layouts = ['below', 'between', 'cards', 'tiles', 'controls', 'shop'].filter((name) => new RegExp(`^\\.${name} \\{`, 'm').test(css));
    expect(layouts).toContain('below');
    const cardClasses = [...stage.matchAll(/s3-card \$\{[^}]*\}/g)].flatMap((m) => [...m[0].matchAll(/'([a-z-]+)'/g)].map((x) => x[1]));
    expect(cardClasses.length).toBeGreaterThan(0);
    expect(cardClasses.filter((c) => layouts.includes(c))).toEqual([]);
  });
});

describe('hidden things stay hidden', () => {
  it('F-046: no other rule can show an element that has the hidden attribute (the servicers\' day over the counts on a phone)', () => {
    const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));
    const hiders = rules.filter((r) => /^\.[\w-]+\[hidden\]$/.test(r.sel));
    expect(hiders.map((r) => r.sel)).toContain('.s3-crew-day[hidden]');
    for (const h of hiders) {
      const cls = h.sel.slice(0, h.sel.indexOf('['));
      // Another rule that gives the same class a display (a phone's flex, say) wins on specificity unless this is !important.
      const shown = rules.some((r) => r !== h && r.sel.split(',').some((s) => s.trim().endsWith(cls)) && /display:\s*(?!none)/.test(r.body));
      if (shown) expect(h.body, h.sel).toMatch(/display:\s*none\s*!important/);
    }
  });
});

describe('the station card fits its panel', () => {
  it('F-051: the upgrade paths share the card\'s width instead of pushing the right-hand path out of it', () => {
    // The card is 340 px wide. With `1fr 1fr` a track cannot shrink below its longest chip ("Station wears 35% faster",
    // which never wraps), so the right-hand path stood 28 px past the edge of the card and was cut off.
    const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));
    const tree = rules.filter((r) => r.sel === '.ss-tree li' && /grid-template-columns/.test(r.body));
    expect(tree.length).toBeGreaterThan(0);
    for (const r of tree) {
      const cols = /grid-template-columns:\s*([^;]+)/.exec(r.body)![1];
      // A bare 1fr (not inside minmax(0, ...)) has min-content as its floor.
      expect(cols.replace(/minmax\(0,\s*1fr\)/g, ''), cols).not.toMatch(/\b1fr\b/);
    }
    // And the chips in a path wrap, so the longest one fits the narrower track.
    expect(rules.some((r) => r.sel.split(',').map((x) => x.trim()).includes('.ss-path .fx') && /white-space:\s*normal/.test(r.body))).toBe(true);
  });
});

describe('the report card, as the playtest bot reads it', () => {
  it('F-054: has one .grade, the grade stamp\u2019s (the bot reads the first one); the weeks badge is not one', () => {
    const src = readFileSync(new URL('../src/ui/FactoryView.tsx', import.meta.url), 'utf8');
    // A component's source: from its name to the next top-level function.
    const body = (name: string) => {
      const from = src.indexOf(`function ${name}(`);
      expect(from, name).toBeGreaterThan(0);
      return src.slice(from, src.indexOf('\nfunction ', from + 10));
    };
    const stamp = readFileSync(new URL('../src/ui/GradeStamp.tsx', import.meta.url), 'utf8');
    const grades = (body('Review') + stamp).match(/className=\{?[`"]grade\b/g) ?? [];
    expect(grades.length).toBe(1);
    expect(stamp).toContain('className={`grade g-${grade}`}');
    // In the page from the start (unseen while the inspector hovers), so a reader need not wait for the slam.
    expect(stamp).not.toMatch(/\{down && \(?\s*<div className=\{`stamp /);
    expect(body('Review')).toContain('weeks-badge');
    // And the bot still asks for it that way.
    expect(readFileSync(new URL('./playtest.ts', import.meta.url), 'utf8')).toContain(".locator('.review .grade').first()");
  });
});
