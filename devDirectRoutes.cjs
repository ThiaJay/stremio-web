'use strict';

// Development server only. Kept apart from spaHistoryFallback.cjs, which is also
// part of the browser bundle.
const url = require('url');
const { isDeepClientRoute, redirectToHashRoute } = require('./spaHistoryFallback.cjs');

// The method and Accept conditions used by connect-history-api-fallback.
function isPageRequest(req) {
    const accept = req.headers && req.headers.accept;
    return (req.method === 'GET' || req.method === 'HEAD') &&
        typeof accept === 'string' &&
        accept.indexOf('application/json') !== 0 &&
        (accept.indexOf('text/html') !== -1 || accept.indexOf('*/*') !== -1);
}

// url.parse is what connect-history-api-fallback matches on, so a backslash is
// read as a slash here too. Everything else passes to the fallback untouched.
function devServerClientRouteRedirect(req, res, next) {
    if (!isPageRequest(req) || !isDeepClientRoute(url.parse(req.url).pathname)) return next();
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
