'use strict';

// Keep the local preview server and the production container in agreement.
// Only recognised application routes may be redirected into HashRouter.
const CLIENT_ROUTE = /^\/(?:intro|discover|library|calendar|continuewatching|search|metadetails|detail|addons|settings|player)(?:\/|$)/;

function isClientRoute(pathname) {
    return typeof pathname === 'string' && CLIENT_ROUTE.test(pathname);
}

// Absolute-form request targets carry a scheme and host which must not enter the route.
function requestPathAndQuery(req) {
    return String(req.originalUrl || req.url).replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i, '');
}

// Node reads request targets as one byte per character. Printable ASCII, including
// existing percent escapes, is kept exactly. Anything else is escaped for the header.
function escapeHeaderByte(character) {
    const code = character.charCodeAt(0);
    return '%' + (code < 16 ? '0' : '') + code.toString(16).toUpperCase();
}

// The page uses relative asset paths, so serving index.html below /library/ and
// similar would load nothing. Redirect to the same route at the application root.
// The target always begins with "/#", so it cannot leave this origin or be
// redirected again. No file is read and nothing from the request is put in a body.
function redirectToHashRoute(req, res) {
    res.statusCode = 302;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Location', '/#' + requestPathAndQuery(req).replace(/[^\x21-\x7e]/g, escapeHeaderByte));
    res.setHeader('Content-Length', '0');
    res.end();
}

// The same method and Accept conditions as connect-history-api-fallback, which
// the development server used before.
function isPageRequest(req) {
    const accept = req.headers && req.headers.accept;
    return (req.method === 'GET' || req.method === 'HEAD') &&
        typeof accept === 'string' &&
        accept.indexOf('application/json') !== 0 &&
        (accept.indexOf('text/html') !== -1 || accept.indexOf('*/*') !== -1);
}

function devServerClientRouteRedirect(req, res, next) {
    if (!isPageRequest(req) || !isClientRoute(requestPathAndQuery(req).split(/[?#]/)[0])) return next();
    redirectToHashRoute(req, res);
}

// Appended, so the host checks and the built assets are always handled first.
function setupDevMiddlewares(middlewares) {
    middlewares.push({ name: 'client-route-redirect', middleware: devServerClientRouteRedirect });
    return middlewares;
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
    redirectToHashRoute,
    devServerClientRouteRedirect,
    setupDevMiddlewares,
    canonicalizeInitialClientPath
};
