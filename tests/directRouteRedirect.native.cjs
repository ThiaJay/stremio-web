'use strict';
// Dependency-free checks. Run with: node --test tests/directRouteRedirect.native.cjs
// These do not load Express, webpack-dev-server, connect-history-api-fallback or
// React Router. "Same as 75f510db" cases read the earlier files with git show.
// http_server.js runs with a recording stand-in for Express, so the cases compare
// the calls it makes, not real Express responses.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const current = require('../spaHistoryFallback.cjs');
const devRoutes = () => require('../devDirectRoutes.cjs');

const BASE = '75f510db29062f105b9042f2f9755bf895d28130';
const root = path.resolve(__dirname, '..');
const lf = (text) => text.replace(/\r\n/g, '\n');
const read = (name) => lf(fs.readFileSync(path.join(root, name), 'utf8'));
const readBase = (name) => lf(execFileSync('git', ['show', `${BASE}:${name}`], { cwd: root, encoding: 'utf8' }));

function evaluate(source, requireStub) {
    const module = { exports: {} };
    vm.runInNewContext(source.replace(/^#!.*\n/, ''), {
        module, exports: module.exports, require: requireStub, __dirname: root, console: { info() {} }
    });
    return module.exports;
}
const base = evaluate(readBase('spaHistoryFallback.cjs'), () => { throw new Error('unexpected require'); });

// Loads one version of http_server.js and records what it asks Express to do.
function loadServer(source, fallbackModule) {
    const seen = { routes: [], port: null, staticRoot: null, staticOptions: null };
    const app = {
        use() { return app; },
        get(route, handler) { seen.routes.push(['get', route, handler]); return app; },
        all(route, handler) { seen.routes.push(['all', route, handler]); return app; },
        listen(port) { seen.port = port; return app; }
    };
    const express = () => app;
    express.static = (directory, options) => {
        seen.staticRoot = directory;
        seen.staticOptions = options;
    };
    evaluate(source, (name) => {
        if (name === 'express') return express;
        if (name === 'path') return path;
        if (name === './spaHistoryFallback.cjs') return fallbackModule;
        throw new Error(`unexpected require ${name}`);
    });
    return seen;
}
const baseServer = () => loadServer(readBase('http_server.js'), base);
const newServer = () => loadServer(read('http_server.js'), current);

function callRoute(server, index, request) {
    const log = [];
    const res = {
        set: (...args) => log.push(['set', ...args]),
        sendFile: (...args) => log.push(['sendFile', ...args]),
        setHeader: (...args) => log.push(['setHeader', ...args]),
        status: (code) => { log.push(['status', code]); return res; },
        send: (body) => log.push(['send', body]),
        end: () => log.push(['end'])
    };
    server.routes[index][2]({ ...request }, res, (...args) => log.push(['next', ...args]));
    if (res.statusCode !== undefined) log.push(['statusCode', res.statusCode]);
    return log;
}

const singleSegment = ['intro', 'discover', 'library', 'calendar', 'continuewatching', 'search',
    'metadetails', 'detail', 'addons', 'settings', 'player'].map((name) => '/' + name);
const unrelated = ['/', '/index.html', '/api/private', '/api/library', '/not-real.js', '/manifest.json',
    '/.well-known/not-found.json', '/service-worker.js', '/0123abc/scripts/main.js', '/images/a/b.png',
    '/playeroops', '/searching/x', '/Library/movie', '//library', '/%6Cibrary/x', '/library%2Fmovie'];
const deep = ['/library/', '/library/movie', '/discover/series', '/addons/series', '/calendar/2026/11',
    '/continuewatching/series', '/intro/', '/search/', '/settings/', '/metadetails/series/tt1',
    '/detail/series/tt12345:1:1', '/player/https%3A%2F%2Fexample.org%2Fepisode.mkv'];

test('history fallback and browser address rewrite are the same as 75f510db', () => {
    const [route, catchAll] = current.historyApiFallback.rewrites;
    const [oldRoute, oldCatchAll] = base.historyApiFallback.rewrites;
    assert.equal(current.historyApiFallback.rewrites.length, 2);
    assert.deepEqual(Object.keys(current.historyApiFallback), Object.keys(base.historyApiFallback));
    assert.equal(String(route.from), String(oldRoute.from));
    assert.equal(route.to, oldRoute.to);
    assert.equal(String(catchAll.from), String(oldCatchAll.from));
    assert.equal(lf(String(catchAll.to)), String(oldCatchAll.to));
    for (const target of ['/api\\private?x=1', '/a\\b\\c.js?q=\\', '/missing?a=1#b']) {
        const parsedUrl = { pathname: new URL(target, 'http://stremio.invalid').pathname };
        assert.equal(catchAll.to({ parsedUrl }), oldCatchAll.to({ parsedUrl }), target);
    }
    assert.equal(lf(String(current.canonicalizeInitialClientPath)), String(base.canonicalizeInitialClientPath));
});

test('webpack configuration differs from 75f510db only by adding the redirect hook', () => {
    const added = [
        "const { setupDevMiddlewares } = require('./devDirectRoutes.cjs');\n",
        '        historyApiFallback,\n        // Longer routes cannot load relative assets, so redirect them before the fallback.\n        setupMiddlewares: setupDevMiddlewares\n'
    ];
    let source = read('webpack.config.js');
    assert.ok(source.includes(added[0]) && source.includes(added[1]));
    source = source.replace(added[0], '').replace(added[1], '        historyApiFallback\n');
    assert.equal(source, readBase('webpack.config.js'));
});

test('production server makes the same calls as 75f510db for every unchanged request', () => {
    const before = baseServer();
    const after = newServer();
    assert.equal(after.port, before.port);
    assert.equal(after.staticRoot, before.staticRoot);
    assert.deepEqual(after.routes.map((r) => r.slice(0, 2)), before.routes.map((r) => r.slice(0, 2)));
    for (const file of [path.join(root, 'build', 'index.html'), path.join(root, 'build', 'a.js')]) {
        const headers = [[], []];
        [before, after].forEach((server, i) => server.staticOptions.setHeaders({ set: (...a) => headers[i].push(a) }, file));
        assert.deepEqual(headers[1], headers[0]);
    }
    const requests = [];
    for (const pathname of [...singleSegment, ...unrelated, '/library\\movie', '/library\\']) {
        for (const html of ['html', false]) {
            for (const originalUrl of [pathname, pathname + '?next=/a/b', 'http://other.example' + pathname]) {
                requests.push({ path: pathname, originalUrl, url: originalUrl, accepts: () => html });
            }
        }
    }
    // A deeper route that does not accept HTML is also unchanged.
    for (const pathname of deep) requests.push({ path: pathname, originalUrl: pathname, url: pathname, accepts: () => false });
    for (const request of requests) {
        assert.deepEqual(callRoute(after, 0, request), callRoute(before, 0, request), request.originalUrl);
    }
    assert.deepEqual(callRoute(after, 1, {}), callRoute(before, 1, {}));
    // Guard against a comparison that records nothing.
    assert.deepEqual(callRoute(after, 0, { path: '/library', originalUrl: '/library', accepts: () => 'html' })
        .map((entry) => entry[0]), ['set', 'sendFile']);
});

test('production server redirects only routes with a second slash', () => {
    const server = newServer();
    for (const pathname of deep) {
        const log = callRoute(server, 0, { path: pathname, originalUrl: pathname + '?a=%26', accepts: () => 'html' });
        assert.deepEqual(log, [
            ['setHeader', 'Cache-Control', 'no-store'],
            ['setHeader', 'Location', '/#' + pathname + '?a=%26'],
            ['setHeader', 'Content-Length', '0'],
            ['end'],
            ['statusCode', 302]
        ], pathname);
    }
});

test('development redirect is inserted just before the history fallback and keeps every earlier entry', () => {
    const names = ['host-header-check', 'cross-origin-header-check', 'compression', 'webpack-dev-middleware',
        'connect-history-api-fallback', 'webpack-dev-middleware', 'options-middleware'];
    const original = names.map((name) => ({ name }));
    const result = devRoutes().setupDevMiddlewares(original.slice());
    assert.equal(result.length, original.length + 1);
    assert.equal(result[4].middleware, devRoutes().devServerClientRouteRedirect);
    const rest = result.filter((_, i) => i !== 4);
    rest.forEach((entry, i) => assert.equal(entry, original[i]));
    const without = devRoutes().setupDevMiddlewares([{ name: 'a' }]);
    assert.equal(without[1].middleware, devRoutes().devServerClientRouteRedirect);
});

test('development redirect leaves unchanged requests completely untouched', () => {
    const untouchable = new Proxy({}, {
        get() { throw new Error('response read'); },
        set() { throw new Error('response written'); }
    });
    const targets = [...singleSegment, ...unrelated, ...singleSegment.map((p) => p + '?next=/a/b'),
        '/library#/search/x', '/api\\private', '/\\library\\x', 'http://other.example/library', '?a=/b', '*'];
    const requests = targets.map((target) => ({ method: 'GET', url: target, headers: { accept: '*/*' } }));
    for (const [method, accept] of [['POST', 'text/html'], ['OPTIONS', '*/*'], ['GET', undefined],
        ['GET', 'application/json, */*'], ['GET', 'image/png']]) {
        requests.push({ method, url: '/library/movie', headers: { accept } });
    }
    for (const request of requests) {
        const copy = structuredClone(request);
        const calls = [];
        devRoutes().devServerClientRouteRedirect(request, untouchable, (...args) => calls.push(args));
        assert.deepEqual(calls, [[]], `${request.method} ${request.url}`);
        assert.deepEqual(request, copy);
    }
});

test('development redirect over HTTP, including the earlier backslash matching and no loop', async () => {
    const server = http.createServer((req, res) => {
        devRoutes().devServerClientRouteRedirect(req, res, () => {
            res.statusCode = 404;
            res.end('next');
        });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const send = (target, method = 'GET') => new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port: server.address().port, path: target, method,
            headers: { accept: 'text/html' }, agent: false }, (res) => {
            res.resume();
            res.on('end', () => resolve(res));
        });
        req.setTimeout(5000, () => req.destroy(new Error('timeout')));
        req.on('error', reject);
        req.end();
    });
    const cases = [
        ...deep.map((p) => [p, '/#' + p]),
        ['/search/?query=a+b&x=%26&y=%23', '/#/search/?query=a+b&x=%26&y=%23'],
        ['/library/x%3Fy%23z%252F?q=100%', '/#/library/x%3Fy%23z%252F?q=100%'],
        ['/library//evil.example/x', '/#/library//evil.example/x'],
        ['/library/../../etc/passwd', '/#/library/../../etc/passwd'],
        ['/library/%0d%0aSet-Cookie:%20a=b', '/#/library/%0d%0aSet-Cookie:%20a=b'],
        // url.parse treats a backslash as a slash, as the history fallback does.
        ['/library\\movie', '/#/library\\movie'],
        ['/library\\\\evil.example', '/#/library\\\\evil.example'],
        ['http://evil.example/library/movie?a=1', '/#/library/movie?a=1']
    ];
    try {
        for (const [target, location] of cases) {
            for (const method of ['GET', 'HEAD']) {
                const res = await send(target, method);
                assert.equal(res.statusCode, 302, target);
                assert.equal(res.headers.location, location, target);
                assert.equal(res.headers['cache-control'], 'no-store', target);
                assert.equal(res.headers['set-cookie'], undefined, target);
            }
            const next = new URL(location, 'https://app.example:8080');
            assert.equal(next.origin, 'https://app.example:8080', target);
            assert.equal((await send(next.pathname + next.search)).statusCode, 404, location);
        }
    } finally {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
    }
});

test('the redirect uses originalUrl and encodes characters that are unsafe in a header', () => {
    const headers = {};
    const res = { setHeader: (name, value) => headers[name] = value, end() {} };
    current.redirectToHashRoute({
        url: '/stripped',
        originalUrl: '/library/a b\r\nX: 1\t\u007fé😀\ud800'
    }, res);
    assert.equal(res.statusCode, 302);
    assert.equal(headers.Location,
        '/#/library/a%20b%0D%0AX:%201%09%7F%C3%A9%F0%9F%98%80%EF%BF%BD');
});

test('browser bundle module still needs no other module', () => {
    assert.doesNotMatch(read('spaHistoryFallback.cjs'), /require\(/);
});

test('development redirect avoids the deprecated legacy URL parser', () => {
    assert.doesNotMatch(read('devDirectRoutes.cjs'), /require\(['"]url['"]\)|url\.parse\(/);
});

test('HashRouter opts out of React transitions (source text only)', () => {
    assert.deepEqual(read('src/index.js').match(/<HashRouter[^>]*>/g), ['<HashRouter useTransitions={false}>']);
});
