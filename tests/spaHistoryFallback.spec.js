const { isClientRoute, devServerClientRouteRedirect, canonicalizeInitialClientPath } = require('../spaHistoryFallback.cjs');

// Returns the Location the development server would send, or null when the request passes through.
const devRedirect = (url) => {
    const res = { headers: {}, setHeader(name, value) { this.headers[name] = value; }, end: jest.fn() };
    const next = jest.fn();
    devServerClientRouteRedirect({ method: 'GET', headers: { accept: '*/*' }, url }, res, next);
    if (next.mock.calls.length) return null;
    expect(res.statusCode).toBe(302);
    expect(res.headers['Cache-Control']).toBe('no-store');
    return res.headers.Location;
};

describe('SPA history fallback', () => {
    test.each([
        '/intro',
        '/search',
        '/library',
        '/continuewatching',
        '/settings',
        '/metadetails/series/tt12345',
        '/detail/series/tt12345',
        '/player/https%3A%2F%2Fexample.org%2Fepisode.mkv',
        '/discover/series',
        '/addons/series'
    ])('recognises application route %s', (pathname) => {
        expect(isClientRoute(pathname)).toBe(true);
        expect(devRedirect(pathname)).toBe('/#' + pathname);
    });

    test.each([
        '/',
        '/api/private',
        '/not-real.js',
        '/.well-known/not-found.json',
        '/manifest.json',
        '/playeroops',
        '/searching',
        '/intro-malformed'
    ])('does not rewrite non-client route %s', (pathname) => {
        expect(isClientRoute(pathname)).toBe(false);
        expect(devRedirect(pathname)).toBeNull();
    });

    test.each([
        ['/metadetails/series/tt1', '/#/metadetails/series/tt1'],
        ['/player/https%3A%2F%2Fexample.org%2Fvideo.mkv', '/#/player/https%3A%2F%2Fexample.org%2Fvideo.mkv'],
        ['/search?query=a%26b&x=%23', '/#/search?query=a%26b&x=%23'],
        ['/library//evil.example', '/#/library//evil.example'],
        ['http://evil.example/library/movie', '/#/library/movie']
    ])('redirects %s into the hash route without re-encoding it', (url, location) => {
        expect(devRedirect(url)).toBe(location);
    });
});

describe('browser deep links to HashRouter', () => {
    const cases = [
        ['/intro', '', '', '/#/intro'],
        ['/library', '', '', '/#/library'],
        ['/search', '?query=Alone%20S13', '', '/#/search?query=Alone%20S13'],
        ['/settings', '', '', '/#/settings'],
        ['/continuewatching', '', '', '/#/continuewatching'],
        ['/metadetails/series/tt12345:1:1', '', '', '/#/metadetails/series/tt12345:1:1'],
        ['/player/https%3A%2F%2Fexample.org%2Fepisode.mkv', '', '', '/#/player/https%3A%2F%2Fexample.org%2Fepisode.mkv'],
        ['/library', '', '#/search?query=Alone', '/#/search?query=Alone']
    ];
    test.each(cases)('canonicalises %s without decoding provider URLs or losing route state', (pathname, search, hash, destination) => {
        const history = { state: { navigation: 'preserved' }, replaceState: jest.fn() };
        const location = { pathname, search, hash };
        expect(canonicalizeInitialClientPath(location, history)).toBe(true);
        expect(history.replaceState).toHaveBeenCalledTimes(1);
        expect(history.replaceState).toHaveBeenCalledWith(history.state, '', destination);
    });

    test.each(['/', '/api/private', '/not-real.js', '/playeroops', '/searching'])(
        'does not rewrite unrelated request paths %s', pathname => {
            const history = { replaceState: jest.fn() };
            expect(canonicalizeInitialClientPath({ pathname, search: '', hash: '' }, history)).toBe(false);
            expect(history.replaceState).not.toHaveBeenCalled();
        }
    );
    test('keeps unknown hash fragments and refuses missing browser history APIs', () => {
        const history = { replaceState: jest.fn() };
        expect(canonicalizeInitialClientPath({ pathname: '/library', hash: '#some-anchor' }, history)).toBe(false);
        expect(canonicalizeInitialClientPath({ pathname: '/library', hash: '' }, null)).toBe(false);
        expect(history.replaceState).not.toHaveBeenCalled();
    });
});
