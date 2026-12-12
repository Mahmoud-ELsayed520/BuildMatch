export const ROUTES = {
  HOME: '/',
  LOGIN: '/login',
  REGISTER: '/register',
  SIGNUP: '/signup',
  FORGOT_PASSWORD: '/forgot-password',
  RESET_PASSWORD: '/reset-password',
  EMAIL_CONFIRMED: '/auth/confirmed',
  UNAUTHORIZED: '/unauthorized',

  // Landowner
  LANDOWNER_DASHBOARD: '/landowner',
  LANDOWNER_PROJECTS: '/landowner/projects',
  LANDOWNER_CREATE_PROJECT: '/landowner/projects/new',
  LANDOWNER_PROJECT_DETAIL: '/landowner/projects/:projectId',
  LANDOWNER_PROJECT_EDIT: '/landowner/projects/:projectId/edit',
  LANDOWNER_PACKAGE_DETAIL: '/landowner/packages/:packageId',

  // Contractor
  CONTRACTOR_DASHBOARD: '/contractor',
  CONTRACTOR_DISCOVERY: '/contractor/discovery',
  CONTRACTOR_PROPOSALS: '/contractor/proposals',
  CONTRACTOR_PROFILE: '/contractor/profile',
  CONTRACTOR_DIRECTORY: '/contractors',
  CONTRACTOR_PUBLIC_PROFILE: '/contractors/:contractorId',

  // Execution
  EXECUTION_DASHBOARD: '/execution',
  EXECUTION_PACKAGE: '/execution/packages/:packageId',

  // Admin
  ADMIN_DASHBOARD: '/admin',
  ADMIN_VERIFICATIONS: '/admin/verifications',
  ADMIN_USERS: '/admin/users',
  ADMIN_PROJECTS: '/admin/projects',
  ADMIN_AUDIT_LOGS: '/admin/audit-logs',
  ADMIN_REPORTS: '/admin/reports',
};
