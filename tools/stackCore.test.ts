// A Docker stack for each run: names, ports and the docker compose commands
// (the arithmetic of tools/stack.ts, no Docker needed).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { allPorts, chooseSlot, composeArgs, containerOf, describeStack, portsFor, projectOf, stackEnv, stackFor, stackName, upArgs } from './stackCore.ts';

const compose = readFileSync(join(import.meta.dirname, '..', 'docker-compose.yml'), 'utf8');

describe('a stack for each run', () => {
  it('makes a run name safe for Docker', () => {
    expect(stackName('Soak #1 (2 h)')).toBe('soak-1-2-h');
    expect(stackName('failover-drill')).toBe('failover-drill');
    expect(stackName('x'.repeat(50))).toHaveLength(32);
    expect(() => stackName('!!!')).toThrow(/not a usable stack name/);
    expect(projectOf('soak-1')).toBe('gg-soak-1');
    // The default stack is the project plain `docker compose up` makes in this folder.
    expect(projectOf('default')).toBe('gammon-gauntlet');
  });

  it('gives every stack its own ports, none shared with another', () => {
    const seen = new Set<number>();
    for (let slot = 0; slot <= 50; slot++) {
      for (const p of allPorts(portsFor(slot))) {
        expect(seen.has(p), `port ${p} twice`).toBe(false);
        expect(p).toBeGreaterThan(1023);
        expect(p).toBeLessThan(65536);
        seen.add(p);
      }
    }
    expect(portsFor(1)).toEqual({ web: 18000, api: 18001, hsms: 18002, db: [18011, 18012, 18013, 18014], analytics: 18015 });
    expect(() => portsFor(-1)).toThrow(/out of range/);
  });

  it('slot 0 is exactly what docker-compose.yml publishes by default', () => {
    const env = stackEnv(stackFor('default', 0));
    for (const [name, value] of Object.entries(env)) {
      if (name === 'GG_STACK') expect(compose).toContain('${GG_STACK:-default}');
      else if (name === 'GG_SHARED') expect(compose).toContain('${GG_SHARED:-./shared/default}');
      else expect(compose, name).toContain(`\${${name}:-${value}}`);
    }
  });

  it('every variable it sets is one docker-compose.yml reads', () => {
    for (const name of Object.keys(stackEnv(stackFor('x', 3)))) expect(compose, name).toContain(`\${${name}:-`);
  });

  it('takes the first port range that is free and not taken by another stack', () => {
    const free = () => true;
    expect(chooseSlot('default', [], free)).toBe(0);
    expect(chooseSlot('soak-1', [], free)).toBe(1);
    expect(chooseSlot('soak-2', [1, 2], free)).toBe(3);
    // Something else on the machine listens on one of slot 1's ports.
    expect(chooseSlot('soak-1', [], (p) => p !== 18012)).toBe(2);
    expect(() => chooseSlot('soak-1', [], () => false)).toThrow(/no free port range/);
  });

  it('keeps each stack in its own project, with its own shared folder', () => {
    const s = stackFor('Soak 1', 2);
    expect(s).toMatchObject({ name: 'soak-1', project: 'gg-soak-1', shared: './shared/soak-1' });
    expect(stackEnv(s)).toMatchObject({ GG_STACK: 'soak-1', GG_SHARED: './shared/soak-1', GG_WEB_PORT: '18020', GG_DB1_PORT: '18031' });
    expect(composeArgs(s, 'ps')).toEqual(['compose', '-p', 'gg-soak-1', '-f', 'docker-compose.yml', 'ps']);
    expect(containerOf(s, 'db-1')).toBe('gg-soak-1-db-1-1');
  });

  it('starts as many lines as asked, and can leave the analytics node out', () => {
    const s = stackFor('soak-1', 1);
    expect(upArgs(s)).toEqual(['compose', '-p', 'gg-soak-1', '-f', 'docker-compose.yml', 'up', '-d']);
    expect(upArgs(s, { lines: 5, analytics: false, build: true }).slice(7)).toEqual(['--build', '--scale', 'line=5', '--scale', 'db-analytics=0', '--scale', 'db-analytics-loader=0']);
    // The services it scales away are in the compose file under those names.
    for (const service of ['line', 'db-analytics', 'db-analytics-loader']) expect(compose).toMatch(new RegExp(`^  ${service}:$`, 'm'));
  });

  it('says where everything is', () => {
    const text = describeStack(stackFor('soak-1', 1)).join('\n');
    expect(text).toContain('http://localhost:18000');
    expect(text).toContain('18011, 18012, 18013, 18014');
    expect(text).toContain('./shared/soak-1/logs');
  });
});
