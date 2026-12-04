'use strict';

// Development server only. Kept apart from spaHistoryFallback.cjs, which is also
// part of the browser bundle.
const { isDeepClientRoute, redirectToHashRoute } = require('./spaHistoryFallback.cjs');

// The method and Accept conditions used by connect-history-api-fallback.
function isPageRequest(req) {
    const accept = req.headers && req.headers.accept;
    return (req.method === 'GET' || req.method === 'HEAD') &&
        typeof accept === 'string' &&
        accept.indexOf('application/json') !== 0 &&
        (accept.indexOf('text/html') !== -1 || accept.indexOf('*/*') !== -1);
}

// Match connect-history-api-fallback's path boundary without the deprecated
// legacy URL parser. Preserve raw percent escapes and dot segments, remove only
// an absolute-form authority plus query/fragment and normalise backslashes.
function requestTargetPathname(target) {
    let pathname = String(target || '')
        .replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i, '');
    const delimiter = pathname.search(/[?#]/);
    if (delimiter !== -1) pathname = pathname.slice(0, delimiter);
    return pathname.replace(/\\/g, '/');
}

function devServerClientRouteRedirect(req, res, next) {
    if (!isPageRequest(req) || !isDeepClientRoute(requestTargetPathname(req.url))) return next();
    redirectToHashRoute(req, res);
}

// Placed just before the history fallback, so the host checks and the built
// assets are still handled first.
function setupDevMiddlewares(middlewares) {
    const fallback = middlewares.findIndex((entry) => entry && entry.name === 'connect-history-api-fallback');
    middlewares.splice(fallback === -1 ? middlewares.length : fallback, 0,
        { name: 'client-route-redirect', middleware: devServerClientRouteRedirect });
    return middlewares;
}

module.exports = { devServerClientRouteRedirect, setupDevMiddlewares };
