// Where a part is, in words. On its own so the first load does not take Parts.tsx (the parts drawer, a lazy chunk) with it.

import { STATION } from '../factory/content.ts';
import { PLANT_ROW } from '../factory/modules.ts';

export const placeName = (at: string) => (at === PLANT_ROW ? 'the plant row' : (STATION[at]?.name ?? at));
