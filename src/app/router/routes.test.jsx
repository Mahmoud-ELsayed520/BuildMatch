import { describe, expect, it } from 'vitest';
import { matchRoutes } from 'react-router-dom';
import { ROUTES } from '../../constants/routes';
import { USER_ROLES } from '../../constants/roles';
import { routesConfig } from './routes';
import { ContractorProposalsPage } from '../../features/contractor/ContractorProposalsPage';
import { ExecutionPackagePage } from '../../features/execution/ExecutionPackagePage';
import { NotFoundPage } from '../../features/auth/NotFoundPage';
import { RegisterPage } from '../../features/auth/RegisterPage';
import vercelConfig from '../../../vercel.json';

const dashboardRoutes = routesConfig[2].children;
const publicRoutes = routesConfig[0].children;
const authRoutes = routesConfig[1].children;
const landownerPaths = [
  ROUTES.LANDOWNER_DASHBOARD,
  ROUTES.LANDOWNER_PROJECTS,
  ROUTES.LANDOWNER_CREATE_PROJECT,
  ROUTES.LANDOWNER_PROJECT_DETAIL,
  ROUTES.LANDOWNER_PROJECT_EDIT,
  ROUTES.LANDOWNER_PACKAGE_DETAIL,
];

describe('landowner routes', () => {
  it('registers a single protected project edit route', () => {
    const editRoutes = dashboardRoutes.filter((route) => route.path === ROUTES.LANDOWNER_PROJECT_EDIT);

    expect(editRoutes).toHaveLength(1);
    expect(editRoutes[0].element.props.allowedRoles).toEqual([USER_ROLES.LANDOWNER]);
  });

  it('reserves all landowner routes for landowners', () => {
    for (const path of landownerPaths) {
      const route = dashboardRoutes.find((candidate) => candidate.path === path);
      expect(route, `missing route ${path}`).toBeDefined();
      expect(route.element.props.allowedRoles).toEqual([USER_ROLES.LANDOWNER]);
    }
  });
});

describe('authentication and SPA fallback routes', () => {
  const authPaths = [
    ROUTES.LOGIN,
    ROUTES.REGISTER,
    ROUTES.SIGNUP,
    ROUTES.FORGOT_PASSWORD,
    ROUTES.RESET_PASSWORD,
    ROUTES.EMAIL_CONFIRMED,
  ];

  it('resolves every authentication entry and callback path', () => {
    for (const path of authPaths) {
      const matches = matchRoutes(routesConfig, path);
      expect(matches?.some((match) => match.route.path === path), `unresolved auth path ${path}`).toBe(true);
    }
  });

  it('maps /signup to the existing registration page', async () => {
    const route = authRoutes.find((candidate) => candidate.path === ROUTES.SIGNUP);
    const loadedModule = await route.element.type._payload._result();

    expect(loadedModule.default).toBe(RegisterPage);
  });

  it('rewrites direct requests to the SPA and resolves unknown paths to NotFoundPage', async () => {
    expect(vercelConfig.rewrites).toContainEqual({
      source: '/(.*)',
      destination: '/index.html',
    });

    const matches = matchRoutes(routesConfig, '/__unknown_route_for_test__');
    expect(matches?.at(-1)?.route.path).toBe('*');
    const fallbackModule = await matches.at(-1).route.element.type._payload._result();
    expect(fallbackModule.default).toBe(NotFoundPage);
  });
});

describe('contractor routes', () => {
  const contractorPaths = [
    ROUTES.CONTRACTOR_DASHBOARD,
    ROUTES.CONTRACTOR_PROPOSALS,
    ROUTES.CONTRACTOR_PROFILE,
  ];

  it('routes proposals directly to the proposals page', async () => {
    const route = dashboardRoutes.find((candidate) => candidate.path === ROUTES.CONTRACTOR_PROPOSALS);
    const guardedPage = route.element;

    expect(guardedPage.props.allowedRoles).toEqual([USER_ROLES.CONTRACTOR]);
    const loadedModule = await guardedPage.props.children.type._payload._result();
    expect(loadedModule.default).toBe(ContractorProposalsPage);
  });

  describe('execution routes', () => {
    it('reserves the execution package detail route for authorized roles and renders its detail page', async () => {
      const route = dashboardRoutes.find((candidate) => candidate.path === ROUTES.EXECUTION_PACKAGE);
      const guardedPage = route.element;

      expect(guardedPage.props.allowedRoles).toEqual([
        USER_ROLES.LANDOWNER,
        USER_ROLES.CONTRACTOR,
        USER_ROLES.ADMIN,
      ]);
      const loadedModule = await guardedPage.props.children.type._payload._result();
      expect(loadedModule.default).toBe(ExecutionPackagePage);
    });
  });

  describe('authenticated contractor directory routes', () => {
    it('requires the landowner role for directory and public-profile routes', () => {
      for (const path of [ROUTES.CONTRACTOR_DIRECTORY, ROUTES.CONTRACTOR_PUBLIC_PROFILE]) {
        const route = publicRoutes.find((candidate) => candidate.path === path);
        expect(route, `missing route ${path}`).toBeDefined();
        expect(route.element.type.name).toBe('ProtectedRoute');
        expect(route.element.props.children.props.allowedRoles).toEqual([USER_ROLES.LANDOWNER]);
      }
    });
  });

  it('reserves contractor workflow routes for contractors', () => {
    for (const path of contractorPaths) {
      const route = dashboardRoutes.find((candidate) => candidate.path === path);
      expect(route, `missing route ${path}`).toBeDefined();
      expect(route.element.props.allowedRoles).toEqual([USER_ROLES.CONTRACTOR]);
    }

    const discoveryRoute = publicRoutes.find((candidate) => candidate.path === ROUTES.CONTRACTOR_DISCOVERY);
    expect(discoveryRoute.element.props.children.props.allowedRoles).toEqual([USER_ROLES.CONTRACTOR]);
  });

  it('keeps admin workflows on admin-only routes', () => {
    for (const path of [
      ROUTES.ADMIN_DASHBOARD,
      ROUTES.ADMIN_VERIFICATIONS,
      ROUTES.ADMIN_USERS,
      ROUTES.ADMIN_PROJECTS,
      ROUTES.ADMIN_REPORTS,
      ROUTES.ADMIN_AUDIT_LOGS,
    ]) {
      const route = dashboardRoutes.find((candidate) => candidate.path === path);
      expect(route.element.props.allowedRoles).toEqual([USER_ROLES.ADMIN]);
    }
  });
});
