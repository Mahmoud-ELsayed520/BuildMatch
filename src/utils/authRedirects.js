import { ROUTES } from '../constants/routes';
import { USER_ROLES } from '../constants/roles';

const AUTH_REDIRECT_PATHS = new Set([ROUTES.RESET_PASSWORD, ROUTES.EMAIL_CONFIRMED]);

export function getAuthRedirectUrl(path, origin = window.location.origin) {
  if (!AUTH_REDIRECT_PATHS.has(path)) throw new Error('Unsupported authentication redirect path.');

  const appOrigin = new URL(origin);
  if (appOrigin.protocol !== 'https:'
    && !(appOrigin.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(appOrigin.hostname))) {
    throw new Error('Authentication redirects require HTTPS outside local development.');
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
