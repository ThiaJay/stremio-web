'use strict';

// Keep the local preview server and the production container in agreement.
// Only recognised application routes may fall back to index.html.
const CLIENT_ROUTE = /^\/(?:intro|discover|library|calendar|continuewatching|search|metadetails|detail|addons|settings|player)(?:\/|$)/;

function isClientRoute(pathname) {
    return typeof pathname === 'string' && CLIENT_ROUTE.test(pathname);
}

const historyApiFallback = {
    rewrites: [
        // Match before the default dot rule, since player links can contain file extensions.
        { from: CLIENT_ROUTE, to: '/index.html' },
        // Do not turn unknown endpoints or missing files into a false HTTP 200.
        { from: /./, to: ({ parsedUrl }) => parsedUrl.pathname }
    ]
};

// index.html uses relative asset paths, so serving it for a route with a second
// slash, such as /library/ or /library/movie, loads nothing. Only those redirect.
function isDeepClientRoute(pathname) {
    return isClientRoute(pathname) && pathname.indexOf('/', 1) !== -1;
}

// Printable ASCII, including existing percent escapes, is kept exactly. Other
// Unicode code points are encoded as UTF-8. An isolated UTF-16 surrogate cannot
// identify a route character, so it is replaced rather than throwing.
function escapeHeaderCharacter(character) {
    try {
        return encodeURIComponent(character);
    } catch (_) {
        return '%EF%BF%BD';
    }
}

// The target always begins with "/#", so it cannot leave this origin or be
// redirected again. No file is read and nothing from the request is put in a body.
// Absolute-form request targets carry a scheme and host which must not enter the route.
function redirectToHashRoute(req, res) {
    const target = String(req.originalUrl || req.url).replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i, '');
    res.statusCode = 302;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Location', '/#' + target.replace(/[^\x21-\x7e]/gu, escapeHeaderCharacter));
    res.setHeader('Content-Length', '0');
    res.end();
}

// HashRouter owns client routes. A recognised HTTP path must be converted
// before React mounts, or a direct /library URL silently opens the home screen.
function canonicalizeInitialClientPath(location, history) {
    if (!location || !history || typeof history.replaceState !== 'function' ||
        !isClientRoute(location.pathname)) return false;
    const hash = typeof location.hash === 'string' ? location.hash : '';
    if (hash && !hash.startsWith('#/')) return false;
    const search = typeof location.search === 'string' ? location.search : '';
    const next = '/' + (hash || '#' + location.pathname + search);
    history.replaceState(history.state, '', next);
    return true;
}

module.exports = {
    isClientRoute,
    isDeepClientRoute,
    historyApiFallback,
    redirectToHashRoute,
    canonicalizeInitialClientPath
};
