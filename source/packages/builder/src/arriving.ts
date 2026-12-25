/**
 * Pictures on their way. One takes a moment to arrive, and meanwhile what it's for may have been
 * renamed, moved or removed, or given another picture. Each trip follows its place through every
 * edit, and only the last thing chosen for a place stays there.
 */
import { renamesBetween, type FormDefinition } from "@seaforms/core";

/** What a picture's for: a picture block by its id, or a question's answer by its value. */
export interface Spot { ref: string; answer?: string }

export interface Trip {
  /** It's here: where it goes now, or null when something newer was chosen for that place meanwhile. */
  arrive(): Spot | null;
  /** It never came. */
  lost(): void;
}

interface Going { n: number; spot: Spot; here: boolean }
const same = (a: Spot, b: Spot) => a.ref === b.ref && a.answer === b.answer;

export class Arriving {
  private going: Going[] = [];
  private n = 0;

  /** One's been asked for. */
  begin(spot: Spot): Trip {
    const g: Going = { n: ++this.n, spot: { ...spot }, here: false };
    this.going.push(g);
    return {
      arrive: () => {
        const newer = this.going.some((x) => x.here && x.n > g.n && same(x.spot, g.spot));
        g.here = true;
        this.tidy();
        return newer ? null : g.spot;
      },
      lost: () => { this.going = this.going.filter((x) => x !== g); this.tidy(); },
    };
  }

  /** Something was settled there by hand (its picture taken off), so one asked for earlier doesn't undo it. */
  settle(spot: Spot) { this.begin(spot).arrive(); }

  /** The form changed: what was renamed is followed under its new name. */
  follow(before: FormDefinition, after: FormDefinition) {
    if (!this.going.length) return;
    for (const r of renamesBetween(before, after)) for (const g of this.going) {
      if (g.spot.ref !== r.from) continue;
      const answer = r.answers.find(([from]) => from === g.spot.answer)?.[1] ?? g.spot.answer;
      g.spot = { ref: r.to, ...(answer === undefined ? {} : { answer }) };
    }
  }

  /** One that's here only matters while an earlier one isn't. */
  private tidy() {
    const first = Math.min(...this.going.filter((g) => !g.here).map((g) => g.n));
    this.going = this.going.filter((g) => !g.here || g.n > first);
  }
}
