/**
 * International domain names written in their encoded form (`xn--…` labels, punycode). The URL standard fails on a
 * label that doesn't decode to a valid name; Node follows it, but Chromium and WebKit accept such labels as they are.
 * We decide the same way everywhere: a label is valid when `new URL` writes it itself from its Unicode form (every
 * runtime is strict in that direction).
 */

/** The first `xn--` label of `host` that isn't a valid international domain name, if any. */
export function invalidIdnLabel(host: string): string | undefined {
  return host
    .toLowerCase()
    .split('.')
    .find((label) => label.startsWith('xn--') && !roundTrips(label));
}

/** Whether `new URL` encodes the label's Unicode form back to the label itself. */
function roundTrips(label: string): boolean {
  const unicode = punycodeDecode(label.slice(4));
  if (unicode === undefined) return false;
  try {
    return new URL(`https://${unicode}.example`).hostname === `${label}.example`;
  } catch {
    return false;
  }
}

/** Punycode decoded (RFC 3492, section 6.2), or undefined when it isn't punycode. */
function punycodeDecode(input: string): string | undefined {
  const BASE = 36;
  const digit = (c: number) => (c >= 48 && c <= 57 ? c - 22 : c >= 65 && c <= 90 ? c - 65 : c >= 97 && c <= 122 ? c - 97 : BASE);
  const adapt = (delta: number, points: number, first: boolean) => {
    delta = first ? Math.floor(delta / 700) : delta >> 1;
    delta += Math.floor(delta / points);
    let k = 0;
    for (; delta > 455; k += BASE) delta = Math.floor(delta / 35);
    return k + Math.floor((36 * delta) / (delta + 38));
  };
  const dash = input.lastIndexOf('-');
  const output = [...(dash > 0 ? input.slice(0, dash) : '')].map((c) => c.codePointAt(0)!);
  if (input.length === 0 || output.some((c) => c > 0x7f)) return undefined;
  let n = 128;
  let i = 0;
  let bias = 72;
  for (let at = dash > 0 ? dash + 1 : 0; at < input.length; ) {
    const old = i;
    for (let w = 1, k = BASE; ; k += BASE) {
      if (at >= input.length) return undefined;
      const d = digit(input.charCodeAt(at++));
      if (d >= BASE) return undefined;
      i += d * w;
      const t = k <= bias ? 1 : k >= bias + 26 ? 26 : k - bias;
      if (d < t) break;
      w *= BASE - t;
      if (i > 0x10ffff * (output.length + 1)) return undefined;
    }
    bias = adapt(i - old, output.length + 1, old === 0);
    n += Math.floor(i / (output.length + 1));
    i %= output.length + 1;
    if (n > 0x10ffff) return undefined;
    output.splice(i++, 0, n);
  }
  return String.fromCodePoint(...output);
}
