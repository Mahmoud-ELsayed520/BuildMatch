import { ROUTES } from '../constants/routes';
import { USER_ROLES } from '../constants/roles';

const AUTH_REDIRECT_PATHS = new Set([ROUTES.RESET_PASSWORD, ROUTES.EMAIL_CONFIRMED]);

export function getAuthRedirectUrl(path, origin = window.location.origin, configuredOrigin) {
  if (!AUTH_REDIRECT_PATHS.has(path)) throw new Error('Unsupported authentication redirect path.');

  const appOriginValue = typeof configuredOrigin === 'string' && configuredOrigin.trim()
    ? configuredOrigin.trim()
    : origin;
  let appOrigin;
  try {
    appOrigin = new URL(appOriginValue);
  } catch {
    throw new Error('VITE_APP_URL must be a valid application origin.');
  }

  if (appOrigin.username || appOrigin.password) {
    throw new Error('VITE_APP_URL must not contain credentials.');
  }
  if (appOrigin.search || appOrigin.hash) {
    throw new Error('VITE_APP_URL must not contain a query or fragment.');
  }
  if (appOrigin.pathname !== '/') {
    throw new Error('VITE_APP_URL must be an origin without a path.');
  }

  const loopbackHost = ['localhost', '127.0.0.1', '[::1]'].includes(appOrigin.hostname);
  if (appOrigin.protocol !== 'https:' && !(appOrigin.protocol === 'http:' && loopbackHost)) {
    throw new Error('VITE_APP_URL must use HTTPS outside local development.');
  }

  const actualOrigin = new URL(origin);
  if (actualOrigin.protocol === 'https:' && loopbackHost) {
    throw new Error('VITE_APP_URL cannot use localhost in a production deployment.');
  }
  if (actualOrigin.protocol === 'https:' && appOrigin.origin !== actualOrigin.origin) {
    throw new Error('VITE_APP_URL must match the current application origin.');
  }

  return new URL(path, appOrigin.origin).toString();
}

export function getSafeReturnPath(pathname, origin = window.location.origin) {
  if (typeof pathname !== 'string' || !pathname.startsWith('/') || pathname.startsWith('//') || pathname.includes('\\')) {
    return null;
  }

  try {
    const appOrigin = new URL(origin).origin;
    const target = new URL(pathname, appOrigin);
    if (target.origin !== appOrigin || AUTH_REDIRECT_PATHS.has(target.pathname)) return null;
    return target.pathname;
  } catch {
    return null;
  }
}

export function getRoleHomePath(role) {
  if (role === USER_ROLES.LANDOWNER) return ROUTES.LANDOWNER_DASHBOARD;
  if (role === USER_ROLES.CONTRACTOR) return ROUTES.CONTRACTOR_DASHBOARD;
  if (role === USER_ROLES.ADMIN) return ROUTES.ADMIN_DASHBOARD;
  return ROUTES.HOME;
}
