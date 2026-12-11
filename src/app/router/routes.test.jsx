import { describe, expect, it } from 'vitest';
import { ROUTES } from '../../constants/routes';
import { USER_ROLES } from '../../constants/roles';
import { routesConfig } from './routes';
import { ContractorProposalsPage } from '../../features/contractor/ContractorProposalsPage';

const dashboardRoutes = routesConfig[2].children;
const publicRoutes = routesConfig[0].children;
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
    for (const path of [ROUTES.ADMIN_DASHBOARD, ROUTES.ADMIN_VERIFICATIONS]) {
      const route = dashboardRoutes.find((candidate) => candidate.path === path);
      expect(route.element.props.allowedRoles).toEqual([USER_ROLES.ADMIN]);
    }
  });
});
