// A hover card that can be reached. The card of a station tile hangs beside its tile with a gap between them, and on
// the grid's last row it hangs below the grid's own box: a card that closes the instant the pointer leaves the tile
// is gone before the pointer gets to its Repair button (F-053). So leaving only starts a short countdown, and
// arriving anywhere that belongs to the card (the tile, the card itself, another tile) stops it.

/** How long the card stays after the pointer leaves, ms: long enough to cross the gap, short enough not to linger. */
export const CARD_GRACE_MS = 350;

export interface HoverGrace {
  /** The pointer left the tile or the card: close after the grace period, unless `stay` comes first. */
  leave: () => void;
  /** The pointer is on the tile or the card (again): keep it open. */
  stay: () => void;
}

export function hoverGrace(close: () => void, ms = CARD_GRACE_MS): HoverGrace {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stay = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  return {
    stay,
    leave() {
      stay();
      timer = setTimeout(() => {
        timer = undefined;
        close();
      }, ms);
    },
  };
}
