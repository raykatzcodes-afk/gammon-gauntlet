// The payroll in words, for the HUD and the weekly report. Always built from
// the run's current line (what the plant has now), never from a past week's
// figures: someone hired a minute ago has to show at once (finding F-009).

import { ROLES, type Crew } from '../factory/content.ts';

export interface StaffNow {
  need: number;
  workers: number;
  onSite: number;
}

/** "8 operators (line needs 4), 2 engineers, 1 manager", with who is off sick this week. */
export function staffSummary(staff: StaffNow, crew: Crew = {}): string {
  const parts = [`${staff.workers} operator${staff.workers === 1 ? '' : 's'} (line needs ${staff.need})`];
  for (const r of ROLES) {
    const n = crew[r.id] ?? 0;
    if (n > 0) parts.push(`${n} ${(n === 1 ? r.name.split(' ').pop()! : r.plural).toLowerCase()}`);
  }
  const off = staff.workers - staff.onSite;
  return parts.join(', ') + (off > 0 ? `; ${off} off sick this week` : '');
}

/** Short form for the HUD: "8/4" operators on the payroll over what the line needs, then the other classes. */
export function staffShort(staff: StaffNow, crew: Crew = {}): string {
  const others = ROLES.filter((r) => (crew[r.id] ?? 0) > 0).map((r) => `${r.icon}${crew[r.id]}`).join(' ');
  return `${staff.workers}/${staff.need}${staff.onSite < staff.workers ? ` (${staff.onSite} in)` : ''}${others ? ` ${others}` : ''}`;
}
