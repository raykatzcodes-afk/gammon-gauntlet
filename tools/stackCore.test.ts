// A Docker stack for each run: names, ports and the docker compose commands
// (the arithmetic of tools/stack.ts, no Docker needed).

import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_SOURCES, sharedFolders, staleImages, allPorts, chooseSlot, composeArgs, containerOf, describeStack, portsFor, projectOf, stackEnv, stackFor, stackName, upArgs } from './stackCore.ts';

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

  it('F-021: the shared folder and its parts are made by us, never left for Docker to make as root', () => {
    // On Linux, Docker makes a missing bind-mount folder itself, owned by root. GitHub's runner ran
    // `docker compose up` first, so shared/ and shared/default were root's, and the failover drill could not
    // make shared/failover-drill (EACCES, PR #7). Windows hides this: Docker Desktop's folders are the user's.
    const root = join(import.meta.dirname, '..');
    // shared/ itself comes with the checkout...
    expect(existsSync(join(root, 'shared', '.gitkeep'))).toBe(true);
    const ignore = readFileSync(join(root, '.gitignore'), 'utf8');
    expect(ignore).toMatch(/^shared\/\*$/m);
    expect(ignore).toMatch(/^!shared\/\.gitkeep$/m);
    // ...a stack's folders are made before Docker is started...
    expect(sharedFolders(stackFor('soak-1', 1))).toEqual(['./shared/soak-1', './shared/soak-1/logs', './shared/soak-1/backups']);
    const tool = readFileSync(join(root, 'tools', 'stack.ts'), 'utf8');
    expect(tool).toMatch(/sharedFolders\(/);
    // ...and CI makes the default stack's before plain `docker compose up`.
    const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8');
    expect(ci.indexOf('mkdir -p shared/default/logs shared/default/backups')).toBeGreaterThan(0);
    expect(ci.indexOf('mkdir -p shared/default/logs shared/default/backups')).toBeLessThan(ci.indexOf('docker compose up -d --build'));
  });

  it('F-024: an image built before the source last changed is stale, and the stack is rebuilt instead of serving the old game', () => {
    // 2026-12-18: the web image was built at 18:15:31Z, the workbench was committed at 20:50:32Z, and both stacks
    // (ports 8080 and 18000) served the game without it until 00:55Z the next day. Only the dev server had it.
    const built = Date.parse('2026-12-18T18:15:31Z');
    const changed = Date.parse('2026-12-18T20:50:32Z');
    expect(staleImages({ 'gammon-gauntlet:local': built, 'gammon-gauntlet-web:local': built }, changed)).toEqual(['gammon-gauntlet:local', 'gammon-gauntlet-web:local']);
    // One rebuilt, one not; an image that was never built counts too.
    expect(staleImages({ 'gammon-gauntlet:local': changed + 1000, 'gammon-gauntlet-web:local': built }, changed)).toEqual(['gammon-gauntlet-web:local']);
    expect(staleImages({ 'gammon-gauntlet:local': undefined, 'gammon-gauntlet-web:local': changed + 1000 }, changed)).toEqual(['gammon-gauntlet:local']);
    expect(staleImages({ 'gammon-gauntlet:local': changed + 1000, 'gammon-gauntlet-web:local': changed + 1000 }, changed)).toEqual([]);
    // The front end is among what is watched, and `up` asks before it starts Docker.
    expect(APP_SOURCES).toContain('src');
    const tool = readFileSync(join(import.meta.dirname, 'stack.ts'), 'utf8');
    expect(tool).toMatch(/staleImages\(/);
  });

  it('says where everything is', () => {
    const text = describeStack(stackFor('soak-1', 1)).join('\n');
    expect(text).toContain('http://localhost:18000');
    expect(text).toContain('18011, 18012, 18013, 18014');
    expect(text).toContain('./shared/soak-1/logs');
  });
});
