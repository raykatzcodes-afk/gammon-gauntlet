// The company holiday stops the line once to ask, and the HR manager answers for the company.

import { describe, expect, it } from 'vitest';
import { holidayDue } from './holiday.ts';

const holiday = (weeksLeft: number) => [{ id: 'holiday' as const, weeksLeft }];

describe('company holiday', () => {
  it('asks once, at the start of the holiday week, and not again once answered', () => {
    const due = holidayDue({ runId: 'r', lotsDone: 6, events: holiday(1), hr: 0 }, '');
    expect(due).toEqual({ key: 'r|7', hr: false });
    expect(holidayDue({ runId: 'r', lotsDone: 6, events: holiday(1), hr: 0 }, 'r|7')).toBeNull();
    // A later holiday is a new question.
    expect(holidayDue({ runId: 'r', lotsDone: 11, events: holiday(1), hr: 0 }, 'r|7')).toEqual({ key: 'r|12', hr: false });
    // No holiday, nothing to ask.
    expect(holidayDue({ runId: 'r', lotsDone: 6, events: [{ id: 'tariff', weeksLeft: 2 }], hr: 0 }, '')).toBeNull();
  });

  it('with an HR manager on the payroll the company takes the cash: no stop', () => {
    expect(holidayDue({ runId: 'r', lotsDone: 3, events: holiday(1), hr: 1 }, '')).toEqual({ key: 'r|4', hr: true });
  });
});
