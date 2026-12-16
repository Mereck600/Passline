/**
 * API versioning: one implementation, many public shapes.
 *
 * Handlers only ever read and write the CANONICAL (latest) shape. Each breaking change is recorded
 * once, as a VersionChange that knows how to turn the new shape back into the old one (responses)
 * and the old shape forward into the new one (requests). A request pinned to an older version is
 * walked through every change newer than its version: requests upward before the handler runs,
 * responses downward after it. Business logic never branches on version.
 *
 * Rules for adding a version (never break user space):
 *  - Additive changes (a new field, endpoint or optional parameter) need NO new version.
 *  - Anything that would break an existing client (rename, removal, type or meaning change,
 *    a new required parameter, a new enum value clients must handle) gets a new dated version
 *    and a VersionChange here, with a test that an old-pinned client sees no difference.
 *  - API keys are pinned to the latest version when created; they never move on their own.
 */

/** Resources a response can contain, as named in the OpenAPI spec. */
export type ResourceName =
  | 'sku'
  | 'measure'
  | 'schedule'
  | 'schedule_line'
  | 'drift_item'
  | 'feed_update'
  | 'summary'
  | 'import_result'
  | 'deleted_sku';

/** Request bodies a change may need to translate. */
export type RequestName = 'sku_upload' | 'feed_action';

type Obj = Record<string, unknown>;

export interface VersionChange {
  /** The version that introduced the change (YYYY-MM-DD). */
  version: string;
  /** Shown in the changelog. Say what changed and what to do. */
  description: string;
  /** New shape → previous version's shape, per resource. */
  responses?: Partial<Record<ResourceName, (o: Obj) => Obj>>;
  /** Previous version's shape → new shape, per request body. */
  requests?: Partial<Record<RequestName, (b: Obj) => Obj>>;
}

export interface VersionInfo {
  version: string;
  description: string;
}

export class Versioning {
  readonly versions: string[];
  private changes: VersionChange[];

  constructor(initial: VersionInfo, changes: VersionChange[] = []) {
    this.changes = [...changes].sort((a, b) => a.version.localeCompare(b.version));
    this.versions = [initial.version, ...this.changes.map((c) => c.version)];
    if (new Set(this.versions).size !== this.versions.length || this.changes.some((c) => c.version <= initial.version))
      throw new Error('API versions must be unique and later than the initial version');
    this.initial = initial;
  }
  private initial: VersionInfo;

  get latest() {
    return this.versions.at(-1)!;
  }

  isKnown = (v: string) => this.versions.includes(v);

  changelog(): VersionInfo[] {
    return [...this.changes.map((c) => ({ version: c.version, description: c.description })).reverse(), this.initial];
  }

  /** Canonical response object → the shape `version` expects. */
  toVersion(resource: ResourceName, obj: Obj, version: string): Obj {
    let out = obj;
    for (let i = this.changes.length - 1; i >= 0; i--) {
      const c = this.changes[i]!;
      if (c.version <= version) break;
      const f = c.responses?.[resource];
      if (f) out = f(structuredClone(out));
    }
    return out;
  }

  /** A request body written for `version` → the canonical shape. */
  fromVersion(request: RequestName, body: Obj, version: string): Obj {
    let out = body;
    for (const c of this.changes) {
      if (c.version <= version) continue;
      const f = c.requests?.[request];
      if (f) out = f(structuredClone(out));
    }
    return out;
  }
}

/** The public API's version history. Newest last. */
export const API_VERSIONS = new Versioning({
  version: '2026-12-16',
  description: 'First public version: SKUs (list, get, upload with dry run, CSV import, delete), measures, schedules and lines, drift, summary, and rate feed updates.',
});
