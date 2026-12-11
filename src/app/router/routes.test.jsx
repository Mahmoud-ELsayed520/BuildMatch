import { describe, expect, it } from 'vitest';
import { ROUTES } from '../../constants/routes';
import { USER_ROLES } from '../../constants/roles';
import { routesConfig } from './routes';

const dashboardRoutes = routesConfig[2].children;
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
