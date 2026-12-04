import { describe, expect, it } from 'vitest';
import { readVercel } from './vercel.ts';

const JSON_FILE = `{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "headers": [
    {
      "source": "/(.*)",
      "headers": [
        { "key": "X-Frame-Options", "value": "DENY" },
        { "key": "Content-Security-Policy", "value": "default-src 'self'; img-src 'self' data:" }
      ]
    },
    {
      "source": "/beta/(.*)",
      "has": [{ "type": "cookie", "key": "beta" }],
      "headers": [{ "key": "content-security-policy-report-only", "value": "default-src 'none'" }]
    }
  ],
  "routes": [{ "src": "/legacy", "headers": { "Content-Security-Policy": "default-src *" }, "dest": "/old.html" }]
}`;

describe('reading vercel.json', () => {
  it('finds each rule that sends a policy, with its lines', () => {
    const file = readVercel(JSON_FILE)!;
    expect(file.format).toBe('vercel');
    expect(file.places.map((p) => [p.scope, p.line, p.headers.map((h) => [h.reportOnly, h.value, h.line])])).toEqual([
      [['/(.*)'], 5, [[false, "default-src 'self'; img-src 'self' data:", 8]]],
      [['/beta/(.*)'], 12, [[true, "default-src 'none'", 14]]],
      [['/legacy'], 17, [[false, 'default-src *', 17]]],
    ]);
    expect(file.notes).toEqual([
      { code: 'conditional', line: 12, scope: ['/beta/(.*)'] },
      { code: 'several-rules', line: 12 },
    ]);
  });

  it("reads nothing from a file that isn't JSON, or has no policy", () => {
    expect(readVercel('{ "headers": [')).toBeUndefined();
    expect(readVercel('{ "headers": [{ "source": "/", "headers": [{ "key": "X-Frame-Options", "value": "DENY" }] }] }')!.places).toEqual([]);
  });
});
