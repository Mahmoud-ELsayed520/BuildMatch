import { generatePath } from 'react-router-dom';
import { ROUTES } from '../../constants/routes';

export const projectPath = (projectId) => generatePath(ROUTES.LANDOWNER_PROJECT_DETAIL, { projectId });

export const projectEditPath = (projectId) => generatePath(ROUTES.LANDOWNER_PROJECT_EDIT, { projectId });

export const packagePath = (packageId) => generatePath(ROUTES.LANDOWNER_PACKAGE_DETAIL, { packageId });

export const executionPath = (packageId) => generatePath(ROUTES.EXECUTION_PACKAGE, { packageId });
