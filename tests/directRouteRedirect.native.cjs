'use strict';
// Dependency-free checks. Run with: node --test tests/directRouteRedirect.native.cjs
// These do not load Express, webpack-dev-server or React Router. Server and router
// wiring is checked as source text only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const fallback = require('../spaHistoryFallback.cjs');

const root = path.resolve(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');

// A bare Node server that runs the development middleware, with a plain 404 behind it.
// It listens on an ephemeral loopback port and is closed by the calling test.
async function withServer(run) {
    const server = http.createServer((req, res) => {
        fallback.devServerClientRouteRedirect(req, res, () => {
            res.statusCode = 404;
            res.end('next');
        });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
        await run(server.address().port);
    } finally {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
    }
}

function send(port, target, { method = 'GET', headers = { accept: 'text/html' } } = {}) {
    return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, path: target, method, headers, agent: false }, (res) => {
            let body = '';
            res.on('data', (chunk) => body += chunk);
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
        });
        req.setTimeout(5000, () => req.destroy(new Error('timeout')));
        req.on('error', reject);
        req.end();
    });
}

// Writes the request line byte for byte, for input that http.request refuses to send.
function sendRaw(port, bytes) {
    return new Promise((resolve, reject) => {
        const socket = net.connect(port, '127.0.0.1', () => socket.write(bytes));
        let reply = '';
        socket.setEncoding('latin1');
        socket.setTimeout(5000, () => socket.destroy(new Error('timeout')));
        socket.on('data', (chunk) => reply += chunk);
        socket.on('end', () => resolve(reply));
        socket.on('error', reject);
    });
}

const redirects = [
    ['/library', '/#/library'],
    ['/library/', '/#/library/'],
    ['/library/movie', '/#/library/movie'],
    ['/discover/series', '/#/discover/series'],
    ['/addons/series', '/#/addons/series'],
    ['/calendar/2026/11', '/#/calendar/2026/11'],
    ['/metadetails/series/tt1', '/#/metadetails/series/tt1'],
    ['/metadetails/series/tt12345:1:1', '/#/metadetails/series/tt12345:1:1'],
    ['/player/https%3A%2F%2Fexample.org%2Fepisode.mkv', '/#/player/https%3A%2F%2Fexample.org%2Fepisode.mkv'],
    ['/player/eAEB%2Bx%3D%3D/https%3a%2f%2fa.example%2Fmanifest.json/series/tt1',
        '/#/player/eAEB%2Bx%3D%3D/https%3a%2f%2fa.example%2Fmanifest.json/series/tt1'],
    ['/search?query=Alone%20S13', '/#/search?query=Alone%20S13'],
    ['/search?query=a+b&x=%26&y=%23&z=', '/#/search?query=a+b&x=%26&y=%23&z='],
    ['/library?', '/#/library?'],
    ['/library/x%3Fy%23z%252F', '/#/library/x%3Fy%23z%252F'],
    // A lone percent sign is not rewritten, so nothing is encoded twice.
    ['/search?query=100%', '/#/search?query=100%'],
    // Attack cases. Everything after "/#" is a fragment on the same origin.
    ['/library//evil.example/x', '/#/library//evil.example/x'],
    ['/library/\\\\evil.example', '/#/library/\\\\evil.example'],
    ['/player/%2F%2Fevil.example', '/#/player/%2F%2Fevil.example'],
    ['/library?next=https://evil.example/', '/#/library?next=https://evil.example/'],
    ['/library/../../etc/passwd', '/#/library/../../etc/passwd'],
    ['/library/%2e%2e%2f%2e%2e%2fhttp_server.js', '/#/library/%2e%2e%2f%2e%2e%2fhttp_server.js'],
    ['/library/%0d%0aSet-Cookie:%20a=b', '/#/library/%0d%0aSet-Cookie:%20a=b'],
    ['/library/<script>"\'', '/#/library/<script>"\''],
    // Absolute-form request targets keep only the path and query.
    ['http://evil.example/library/movie?a=1', '/#/library/movie?a=1']
];

test('development server redirects recognised routes without altering their encoding', async () => {
    await withServer(async (port) => {
        for (const [target, location] of redirects) {
            const res = await send(port, target);
            assert.equal(res.status, 302, target);
            assert.equal(res.headers.location, location, target);
            assert.equal(res.headers['cache-control'], 'no-store', target);
            assert.equal(res.headers['set-cookie'], undefined, target);
            assert.equal(res.body, '', target);
            const resolved = new URL(res.headers.location, 'https://app.example:8080/start');
            assert.equal(resolved.origin, 'https://app.example:8080', target);
            assert.equal(resolved.pathname, '/', target);
        }
    });
});

test('the redirect target is never redirected again', async () => {
    await withServer(async (port) => {
        for (const [, location] of redirects) {
            // A browser does not send the fragment.
            const next = new URL(location, 'https://app.example');
            const res = await send(port, next.pathname + next.search);
            assert.equal(res.status, 404, location);
            assert.equal(res.headers.location, undefined, location);
        }
    });
});

test('unknown paths, assets, endpoints and look-alike prefixes pass through', async () => {
    await withServer(async (port) => {
        for (const target of [
            '/', '/?a=1', '/index.html', '/service-worker.js', '/workbox-abc.js', '/manifest.json',
            '/.well-known/apple-app-site-association', '/0123abc/scripts/main.js', '/images/icon.png',
            '/api/private', '/api/library', '/ws', '/webpack-dev-server', '/playeroops', '/searching',
            '/Library/movie', '//library', '//evil.example/library', '/%6Cibrary', '/library%2Fmovie',
            '/./library', '/x/../library', '/x?next=/library', 'http://library/', '*'
        ]) {
            const res = await send(port, target);
            assert.equal(res.status, 404, target);
            assert.equal(res.headers.location, undefined, target);
        }
    });
});

test('development server keeps the earlier method and Accept conditions', async () => {
    await withServer(async (port) => {
        const cases = [
            ['GET', { accept: '*/*' }, 302],
            ['HEAD', { accept: 'text/html' }, 302],
            ['GET', { accept: 'text/html,application/xhtml+xml,*/*;q=0.8' }, 302],
            ['GET', {}, 404],
            ['GET', { accept: 'application/json, */*' }, 404],
            ['GET', { accept: 'image/png' }, 404],
            ['POST', { accept: 'text/html' }, 404],
            ['PUT', { accept: 'text/html' }, 404],
            ['DELETE', { accept: 'text/html' }, 404],
            ['OPTIONS', { accept: 'text/html' }, 404]
        ];
        for (const [method, headers, status] of cases) {
            const res = await send(port, '/library/movie', { method, headers });
            assert.equal(res.status, status, `${method} ${headers.accept}`);
        }
    });
});

test('raw non-ASCII bytes cannot break or inject a response header', async () => {
    await withServer(async (port) => {
        const reply = await sendRaw(port, Buffer.from(
            'GET /search?query=cafÃ© HTTP/1.1\r\nHost: x\r\nAccept: text/html\r\nConnection: close\r\n\r\n',
            'latin1'
        ));
        // Node may refuse the request line outright. If it accepts it, the bytes must be percent-encoded.
        if (!reply.startsWith('HTTP/1.1 400')) {
            assert.match(reply, /^HTTP\/1\.1 302 /);
            assert.match(reply, /\r\nLocation: \/#\/search\?query=caf%C3%A9\r\n/);
        }
    });
});

test('the redirect uses originalUrl and encodes characters that are unsafe in a header', () => {
    const headers = {};
    const res = { setHeader: (name, value) => headers[name] = value, end() {} };
    fallback.redirectToHashRoute({ url: '/stripped', originalUrl: '/library/a b\r\nX: 1\t\u007f' }, res);
    assert.equal(res.statusCode, 302);
    assert.equal(headers.Location, '/#/library/a%20b%0D%0AX:%201%09%7F');
});

test('development middleware is appended, so host checks and real assets stay ahead of it', () => {
    const earlier = [{ name: 'host-header-check' }, { name: 'webpack-dev-middleware' }];
    const result = fallback.setupDevMiddlewares(earlier.slice());
    assert.deepEqual(result.slice(0, 2), earlier);
    assert.equal(result.length, 3);
    assert.equal(result[2].middleware, fallback.devServerClientRouteRedirect);
});

test('both servers are wired to the redirect (source text only)', () => {
    const config = read('webpack.config.js');
    assert.match(config, /setupMiddlewares: setupDevMiddlewares/);
    assert.doesNotMatch(config, /historyApiFallback/);
    const server = read('http_server.js');
    assert.match(server, /if \(!isClientRoute\(req\.path\) \|\| !req\.accepts\('html'\)\) return next\(\);\s+redirectToHashRoute\(req, res\);/);
    assert.doesNotMatch(server, /sendFile/);
});

test('HashRouter opts out of React transitions (source text only)', () => {
    const source = read('src/index.js');
    assert.deepEqual(source.match(/<HashRouter[^>]*>/g), ['<HashRouter useTransitions={false}>']);
});
