/**
 * Control characters but tabs and line breaks, and those that write text backwards: policies, pages and reports come
 * from anyone, and what they hold ends up on people's screens.
 */
const UNSAFE = /\x1b\[[0-9;]*m|[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g;

export const safeText = (text: string) => text.replace(/\r\n/g, '\n').replace(UNSAFE, '');

/** The same for every text in a result. */
export function safe<T>(value: T): T {
  if (typeof value === 'string') return safeText(value) as T;
  if (Array.isArray(value)) return value.map(safe) as T;
  if (typeof value === 'object' && value !== null) return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => [k, safe(v)])) as T;
  return value;
}
