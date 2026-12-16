/**
 * Opaque cursors. A cursor names the list it belongs to and the sort key of the last item returned,
 * so the next page starts exactly after it (keyset pagination): no skipped or repeated items when
 * rows are added, and no OFFSET scans on large catalogs. Computed lists also carry a generation;
 * if the underlying data changes mid-way the cursor is rejected with cursor_expired.
 */
import { ApiError } from './errors.js';

type Key = (string | number)[];

export function encodeCursor(list: string, key: Key, gen?: string): string {
  return Buffer.from(JSON.stringify({ l: list, k: key, ...(gen === undefined ? {} : { g: gen }) })).toString('base64url');
}

export function decodeCursor(list: string, cursor: string | undefined, gen?: string): Key | null {
  if (!cursor) return null;
  let v: unknown;
  try {
    v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw new ApiError('cursor_invalid', 'The cursor could not be decoded.', { param: 'cursor' });
  }
  const c = v as { l?: unknown; k?: unknown; g?: unknown };
  if (c?.l !== list || !Array.isArray(c.k) || !c.k.every((x) => typeof x === 'string' || typeof x === 'number'))
    throw new ApiError('cursor_invalid', `The cursor does not belong to the ${list} list.`, { param: 'cursor' });
  if (gen !== undefined && c.g !== gen) throw new ApiError('cursor_expired', undefined, { param: 'cursor' });
  return c.k as Key;
}

export function page<T>(url: string, data: T[], limit: number, cursorFor: (last: T) => string) {
  const has_more = data.length > limit;
  const items = has_more ? data.slice(0, limit) : data;
  return { object: 'list' as const, url, data: items, has_more, next_cursor: has_more ? cursorFor(items.at(-1)!) : null };
}
