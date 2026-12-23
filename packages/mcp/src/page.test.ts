import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { addressesFor, isLocalHost, pageReader, reachOf } from './page.ts';

const closing: (() => void)[] = [];
afterEach(() => closing.splice(0).forEach((close) => close()));
async function serve(answer: RequestListener): Promise<number> {
  const server = createServer(answer);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  closing.push(() => (server.closeAllConnections(), server.close()));
  return (server.address() as AddressInfo).port;
}
const at = (address: string) => async () => [{ address, family: address.includes(':') ? 6 : 4 }];

describe('where an address leads', () => {
  it.each(['8.8.8.8', '1.1.1.1', '172.32.0.1', '100.128.0.1', '192.169.0.1', '2606:4700::1111', '::ffff:8.8.8.8', '64:ff9b::808:808'])('%s is public', (ip) => expect(reachOf(ip)).toBe('public'));
  it.each(['127.0.0.1', '127.8.9.1', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1'])('%s is this machine', (ip) => expect(reachOf(ip)).toBe('loopback'));
  it.each([
    '0.0.0.0', '10.0.0.1', '100.64.0.1', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.168.1.1', '198.18.0.1', '224.0.0.1', '255.255.255.255',
    '::', 'fc00::1', 'fd00:ec2::254', 'fe80::1', 'fe80::1%en0', 'ff02::1', '::ffff:10.0.0.1', '::ffff:a9fe:a9fe', '64:ff9b::a00:1', '64:ff9b:1::1', '2002:a00:1::', '2001:db8::1', 'not an address',
  ])('%s is private', (ip) => expect(reachOf(ip)).toBe('private'));

  it('knows the names of this machine, and no others', () => {
    for (const host of ['localhost', 'LOCALHOST.', 'app.localhost', '127.0.0.1', '[::1]']) expect(isLocalHost(host), host).toBe(true);
    for (const host of ['localhost.example', 'notlocalhost', '10.0.0.1', '[::]']) expect(isLocalHost(host), host).toBe(false);
  });
});

describe('the addresses a request may use', () => {
  it('refuses a public name that leads to a private address or this machine, even among others', async () => {
    await expect(addressesFor('shop.example', false, at('10.0.0.1'))).rejects.toThrow(/private network/);
    await expect(addressesFor('shop.example', false, at('127.0.0.1'))).rejects.toThrow(/private network/);
    await expect(addressesFor('shop.example', false, async () => [{ address: '8.8.8.8', family: 4 }, { address: '169.254.169.254', family: 4 }])).rejects.toThrow(/--allow-private/);
    expect(await addressesFor('shop.example', false, at('8.8.8.8'))).toEqual([{ address: '8.8.8.8', family: 4 }]);
  });

  it('refuses localhost when it leads elsewhere', async () => {
    await expect(addressesFor('localhost', false, at('10.0.0.1'))).rejects.toThrow(/private network/);
  });

  // The URL parser reads each of these as a private IPv4 address.
  it.each(['http://10.0.0.1/', 'http://0x0a000001/', 'http://167772161/', 'http://012.0.0.1/', 'http://[::ffff:10.0.0.1]/', 'http://169.254.169.254/latest/meta-data/', 'http://0/'])('refuses %s', async (url) => {
    await expect(pageReader({ version: '0' })(url)).rejects.toThrow(/private network/);
  });

  it('lets them all through with --allow-private', async () => {
    expect(await addressesFor('intranet.example', true, at('10.0.0.1'))).toEqual([{ address: '10.0.0.1', family: 4 }]);
  });
});

describe('reading a page', () => {
  it('reads localhost, saying who asks and nothing else', async () => {
    let asked: Record<string, unknown> = {};
    const port = await serve((request, response) => {
      asked = request.headers;
      response.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': "script-src 'self'" }).end('<p>hi</p>');
    });
    const page = await pageReader({ version: '1.2.3' })(`http://localhost:${port}/a`);
    expect(page).toMatchObject({ url: `http://localhost:${port}/a`, status: 200, html: '<p>hi</p>' });
    expect(page.headers).toContainEqual(['content-security-policy', "script-src 'self'"]);
    expect(asked['user-agent']).toBe('csp-explained-mcp/1.2.3 (+https://csp-explained.com/mcp)');
    expect(Object.keys(asked).sort()).toEqual(['accept', 'accept-encoding', 'connection', 'host', 'user-agent']);
  });

  it('follows redirects on this machine, up to five', async () => {
    const port = await serve((request, response) => {
      const n = Number(request.url!.slice(1));
      if (n > 0) response.writeHead(302, { location: `/${n - 1}` }).end();
      else response.writeHead(200).end();
    });
    const read = pageReader({ version: '0' });
    expect((await read(`http://127.0.0.1:${port}/5`)).url).toBe(`http://127.0.0.1:${port}/0`);
    await expect(read(`http://127.0.0.1:${port}/6`)).rejects.toThrow(/more than 5 times/);
  });

  it('refuses a redirect to a private address', async () => {
    const port = await serve((_, response) => void response.writeHead(302, { location: 'http://169.254.169.254/latest/' }).end());
    await expect(pageReader({ version: '0' })(`http://localhost:${port}/`)).rejects.toThrow(/169\.254\.169\.254 is on a private network/);
  });

  it('reads compressed HTML, stops at 5 MB, and leaves out what is not HTML', async () => {
    const port = await serve((request, response) => {
      if (request.url === '/gzip') response.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'gzip' }).end(gzipSync('<p>zip</p>'));
      else if (request.url === '/long') response.writeHead(200, { 'content-type': 'text/html' }).end('x'.repeat(8 * 1024 * 1024));
      else response.writeHead(200, { 'content-type': 'application/json' }).end('{}');
    });
    const read = pageReader({ version: '0' });
    expect((await read(`http://localhost:${port}/gzip`)).html).toBe('<p>zip</p>');
    const { length } = (await read(`http://localhost:${port}/long`)).html;
    expect(length).toBeGreaterThanOrEqual(5 * 1024 * 1024);
    expect(length).toBeLessThan(6 * 1024 * 1024);
    expect((await read(`http://localhost:${port}/json`)).html).toBe('');
  });

  it.each([
    ['shop.example', /in full/],
    ['file:///etc/passwd', /only http and https/],
    ['https://me:secret@shop.example/', /without them/],
    ['http://localhost:1/', /refused the connection/],
  ])('says what to do about %s', async (url, message) => {
    await expect(pageReader({ version: '0' })(url)).rejects.toThrow(message);
  });
});
