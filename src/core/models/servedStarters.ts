import { OWN_COMMAND } from "@shared/codeNames";
import {
  putServedStarters,
  type SavedServedStarters,
  servedStartersSchema,
} from "@shared/modelSlots";
import { STARTERS_URL } from "../update/releaseSource";

/**
 * The served starter list (docs/model-lists.md, "The served starter list"):
 * a file beside the update feed that moves the starting levels for every
 * install without an app release (captain, INF-1904: "a starter list served
 * by us so defaults move for every install without a release").
 *
 * The last answer is kept in settings and put in force at start, so a start
 * with no network keeps it. The feed is asked again once a day. A 404 is the
 * feed's answer that it has no list, and the shipped map alone applies; a
 * failed request or a file that does not parse is no answer, so the last one
 * stays in force and the next pass asks again.
 *
 * A build whose release source keeps no feed has no list to ask for
 * (`startersUrlOf`): it asks nothing, and a list kept from before, which came
 * from another app's feed, is withdrawn so the shipped map alone applies.
 */

export const STARTERS_REFRESH_MS = 24 * 60 * 60 * 1000;

export type ServedStartersStore = {
  getServedStarters(): SavedServedStarters | null;
  setServedStarters(saved: SavedServedStarters): void;
};

export type ServedStartersOptions = {
  settings: ServedStartersStore;
  /** The served file; this build's own feed's by default, and null for no list at all. */
  url?: string | null;
  fetchImpl?: typeof fetch;
  now: () => number;
};

export type ServedStartersReader = {
  /** Asks the feed when the last answer is a day old, or never came. */
  refresh(): Promise<void>;
};

export function createServedStarters(options: ServedStartersOptions): ServedStartersReader {
  const url = options.url === undefined ? STARTERS_URL : options.url;
  const fetchImpl: typeof fetch =
    options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  let running: Promise<void> | null = null;

  const keep = (starters: SavedServedStarters["starters"]) => {
    options.settings.setServedStarters({ starters, checkedAt: options.now() });
    putServedStarters(starters);
  };

  if (url === null) {
    if (options.settings.getServedStarters()?.starters) keep(null);
    else putServedStarters(null);
    return { refresh: () => Promise.resolve() };
  }
  putServedStarters(options.settings.getServedStarters()?.starters ?? null);

  const ask = async () => {
    let response: Response;
    try {
      response = await fetchImpl(url, { headers: { "User-Agent": OWN_COMMAND } });
    } catch {
      return;
    }
    if (response.status === 404) {
      keep(null);
      return;
    }
    if (!response.ok) return;
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      return;
    }
    const parsed = servedStartersSchema.safeParse(payload);
    if (parsed.success) keep(parsed.data.starters);
  };

  return {
    refresh() {
      const saved = options.settings.getServedStarters();
      if (saved && options.now() - saved.checkedAt < STARTERS_REFRESH_MS) return Promise.resolve();
      running ??= ask().finally(() => {
        running = null;
      });
      return running;
    },
  };
}
