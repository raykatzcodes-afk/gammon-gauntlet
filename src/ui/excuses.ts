// The floor terminal takes whatever you type and never runs it. It answers the way a developer would: with an excuse.
// Loaded the first time something is typed (FactoryView), so the jokes cost the first screen nothing.

/** Excuses for anything at all. */
export const EXCUSES: readonly string[] = [
  'Works on my machine. Your machine is a backgammon factory, so that may be the difference.',
  'That command passed every test. We did not write any tests for that command.',
  'It is not a bug, it is an undocumented quality hold.',
  'Could not run: the intern who knows how this works is on a company holiday. At the roulette table.',
  'Permission denied. Have you tried being the plant manager? Oh. Then have you tried asking nicely?',
  'Command queued behind 4,096 other commands. Estimated start: after the heat death of the kiln.',
  'That worked in staging. Staging is a card table in the break room with one checker on it.',
  'Rejected by the linter: line too long, operator too optimistic.',
  'I would run that, but it is 4:55 pm on a Friday and I have learned things.',
  'Segmentation fault (core dumped). The core was walnut. It is on the floor by the CNC router.',
  'The command is correct. The universe is misconfigured. Please file a ticket against physics.',
  'Cannot reproduce. Closing as "could not be bothered".',
  '404: motivation not found. Try again after coffee.',
  'That is a known issue. It is known mainly to me, and I was hoping you would not find it.',
  'Blocked by a merge conflict between what you want and what the code does.',
  'It compiled, which in this plant counts as shipping. The command itself did nothing.',
  'Timeout T3 expired waiting for a reply. The line heard you. The line chose silence.',
  'Out of memory. I spent it all remembering every set that ever came back from a customer.',
  'The cache was stale, so I cleared it. The cache was the command. Sorry.',
  'Why did the operator bring a ladder to the terminal? To reach the high-level language. Anyway: no.',
  'I asked the rubber duck. The duck says no. The duck is rarely wrong.',
  'That feature is on the roadmap, right after "make the roadmap".',
  'Have you tried turning the factory off and on again? Please do not. The kiln takes a week.',
  'Dad joke buffer overflow: what do you call a checker that writes code? A piece of software. Command not run.',
  'There are 10 kinds of commands: the ones that run, and that one.',
  'It is DNS. It is always DNS. This plant has no DNS, and yet.',
  'My code is self-documenting. The document says "do not type things here".',
  'Refused under SEMI E-none-of-your-business: the control state is ONLINE-LOCAL and so am I.',
  'I ran it in my head and it went badly, so I saved us both the trouble.',
  'Error: success. Nobody knows what that means either.',
  'The command is in the backlog, estimated at 3 story points and one existential crisis.',
  'Why do programmers prefer dark mode? Because light attracts bugs. Unrelated to your command, which also failed.',
  'That needs a rebase. I do not know onto what. Neither does anyone who has ever said it.',
  'A SQL query walks into a bar, sees two tables and asks to join them. Your command stayed outside.',
  'Deprecated since week 2. We kept the prompt because removing it broke the weekly report.',
  'I would love to, but the last person who typed that is now the reason we have an HR manager.',
];

/** Excuses that know what was asked: the first whose pattern matches is used. */
const KNOWN: readonly [RegExp, readonly string[]][] = [
  [/^\s*(help|\?|man)\b/i, [
    'Available commands: none that work. Popular ones to try: sudo, make, git push, rm -rf, exit. Each fails in its own way.',
    'man: no manual entry. The manual is a sticky note on the reflow oven and it says "ask Dave". Dave left in week 4.',
  ]],
  [/^\s*sudo\b/i, [
    'You are not in the sudoers file. This incident will be reported to HR, who will allow you exactly one beerbot.',
    'sudo: nice try. The root password is taped under the kiln and the kiln is hot.',
  ]],
  [/\brm\b.*-\w*r/i, [
    'rm: refusing to delete the factory. Last time we lost the walnut, the intern and a perfectly good Tuesday.',
    'rm -rf declined. The backups are on a floppy disk propping up the test fixture.',
  ]],
  [/^\s*git\b/i, [
    'git: works on my branch. Your branch is 4,000 commits behind and one checker ahead.',
    'git push rejected: someone force-pushed to main at 4:55 pm on a Friday. We do not say who. It was the consultants.',
    'git blame says it was you. git blame always says it was you.',
  ]],
  [/^\s*(make|npm|yarn|pnpm|cargo|pip)\b/i, [
    'Installing 1,482 dependencies to left-pad a serial number. Come back next run.',
    'make: *** No rule to make target "money". Stop. (Try Build the line.)',
    'Build failed successfully.',
  ]],
  [/^\s*(exit|quit|logout|:q!?|:wq)\b/i, [
    'You can check out any time you like, but the quality hold never leaves.',
    'exit: there is no exit. There is only next week.',
    'To leave vim you type :q!. To leave this terminal you have to close the factory. Good luck with both.',
  ]],
  [/^\s*(ls|dir|pwd|cd|cat|whoami)\b/i, [
    'ls: walnut  walnut  walnut  checker.tmp  DO_NOT_SHIP/  definitely_final_v7_REAL.gcode',
    'whoami: the plant manager. whyami: nobody on this line can tell you.',
    'cd: you are already in ~/mes. Everything is in ~/mes. It is the only folder. We are not proud of it.',
  ]],
  [/^\s*(ping|curl|ssh|telnet)\b/i, [
    'ping: 64 bytes from the line, time=1 week. The line replies when the week is done.',
    'ssh: connection refused. The tool is in ONLINE-LOCAL and an operator is leaning on the panel.',
  ]],
  [/\b(beer|beerbot|lager|ipa)\b/i, [
    'beer: command not found, but six robots just turned around and are heading your way.',
  ]],
  [/^\s*(hello|hi|hey)\b/i, [
    'Hello, World. That is the only program here that has ever worked first time.',
  ]],
  [/\b(fix|repair|debug)\b/i, [
    'Fixed it. (I changed nothing and it started working. I am afraid to look at it now.)',
    'Debugging: being the detective in a crime film where you are also the culprit. Case still open.',
  ]],
  [/^\s*(clear|cls)\b/i, [
    'clear: I cleared my schedule instead. The log stays. The log remembers.',
  ]],
  [/\b(s\d+f\d+)\b/i, [
    'W-bit set, reply expected, T3 expired. You have just experienced the full SECS/GEM lifecycle.',
    'S9F7: illegal data. Also illegal: typing raw SECS messages into a backgammon factory.',
  ]],
];

/** A small stable hash, so the same command at the same turn always gets the same excuse (and tests can say which). */
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** The excuse for a command: one that fits it when there is one, else one from the pile. `n` counts the commands typed. */
export function excuseFor(command: string, n = 0): string {
  const cmd = command.trim();
  if (!cmd) return 'You typed nothing, and for once the output matches the input exactly.';
  const pool = KNOWN.find(([re]) => re.test(cmd))?.[1] ?? EXCUSES;
  return pool[(hash(cmd.toLowerCase()) + n) % pool.length];
}
