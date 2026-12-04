import { describe, expect, it } from 'vitest';
import { readNginx } from './nginx.ts';

const CONF = `# Main site
http {
    add_header X-Frame-Options DENY;

    server {
        listen 443 ssl;
        server_name example.com www.example.com;
        add_header Content-Security-Policy "default-src 'self'; script-src 'self' https://www.googletagmanager.com" always;
        add_header X-Content-Type-Options nosniff;

        location / {
            try_files $uri $uri/ =404;
        }

        # Its own add_header: the server's policy isn't sent here any more.
        location /api/ {
            add_header Cache-Control no-store;
            proxy_pass http://backend;
        }

        location /admin/ {
            add_header Content-Security-Policy-Report-Only 'default-src \\'none\\'; report-to csp';
        }
    }
}
`;

describe('reading nginx', () => {
  const file = readNginx(CONF);

  it('finds each place that sends a policy, by server and location', () => {
    expect(file.format).toBe('nginx');
    expect(file.places.map((p) => [p.scope, p.line, p.headers.map((h) => [h.reportOnly, h.value, h.line])])).toEqual([
      [['server example.com www.example.com'], 5, [[false, "default-src 'self'; script-src 'self' https://www.googletagmanager.com", 8]]],
      [['server example.com www.example.com', 'location /api/'], 16, []],
      [['server example.com www.example.com', 'location /admin/'], 21, [[true, "default-src 'none'; report-to csp", 22]]],
    ]);
  });

  it("says where a level's own add_header drops the policy around it", () => {
    expect(file.notes).toEqual([{ code: 'not-inherited', line: 17, scope: ['server example.com www.example.com', 'location /api/'] }]);
  });

  it('keeps inherited lines where a level adds none, and reads a snippet without blocks', () => {
    expect(file.places.some((p) => p.scope.includes('location /'))).toBe(false);
    const snippet = readNginx(`add_header Content-Security-Policy "default-src 'self'";\nadd_header Referrer-Policy no-referrer;\n`);
    expect(snippet.places).toEqual([{ scope: [], line: 1, headers: [{ reportOnly: false, value: "default-src 'self'", line: 1 }] }]);
  });

  it('follows add_header_inherit: merge keeps both levels, off keeps none', () => {
    const merge = readNginx(`server {
  add_header_inherit merge;
  add_header Content-Security-Policy "default-src 'self'";
  location /a { add_header Cache-Control no-store; }
  location /b { add_header_inherit off; }
}`);
    expect(merge.places.map((p) => [p.scope, p.headers.length])).toEqual([
      [['server'], 1],
      [['server', 'location /a'], 1],
      [['server', 'location /b'], 0],
    ]);
    expect(merge.notes.map((n) => [n.code, n.scope])).toEqual([['not-inherited', ['server', 'location /b']]]);
  });

  it('reads a value over several lines, and notes variables, conditions and includes', () => {
    const file = readNginx(`include /etc/nginx/security.conf;
server {
  add_header Content-Security-Policy "default-src 'self';
      img-src 'self' https://$host";
  location /x {
    if ($http_origin) {
      add_header Content-Security-Policy "default-src 'none'";
    }
  }
}`);
    expect(file.places[0]!.headers[0]!.value).toBe("default-src 'self';\n      img-src 'self' https://$host");
    expect(file.notes.map((n) => [n.code, n.line])).toEqual([
      ['include', 1],
      ['variable', 3],
      ['conditional', 7],
    ]);
    expect(file.places.map((p) => p.scope)).toEqual([['server'], ['server', 'location /x', 'if ($http_origin)']]);
  });

  it('leaves out commented lines and blocks that send no headers', () => {
    const file = readNginx(`events { worker_connections 1024; }
server {
  # add_header Content-Security-Policy "default-src *";
  location / { root /var/www; }
}`);
    expect(file.places).toEqual([]);
  });
});
