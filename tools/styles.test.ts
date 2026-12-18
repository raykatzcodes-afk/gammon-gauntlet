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
