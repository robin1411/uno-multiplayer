// Standalone stand-in for @hatch/space-sdk, used only by the Render
// deployment. The game engine (actions.ts) is copied verbatim from the
// Muse Space; this shim gives it the same defineAction/z surface, and
// server-entry.ts supplies a ctx with db/blobs/viewer/invalidateQueries.
import { z } from "zod";

export { z };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Ctx = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ActionsModule = Record<string, any>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function defineAction(def: any): any {
  return def;
}
