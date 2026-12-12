import React from 'react';
import { RootLayout } from '../layouts/RootLayout';
import { AuthLayout } from '../layouts/AuthLayout';
import { DashboardLayout } from '../layouts/DashboardLayout';

const HomePage = React.lazy(() => import('../../features/home/HomePage').then((module) => ({ default: module.HomePage })));
const LoginPage = React.lazy(() => import('../../features/auth/LoginPage').then((module) => ({ default: module.LoginPage })));
const RegisterPage = React.lazy(() => import('../../features/auth/RegisterPage').then((module) => ({ default: module.RegisterPage })));
const ForgotPasswordPage = React.lazy(() => import('../../features/auth/ForgotPasswordPage').then((module) => ({ default: module.ForgotPasswordPage })));
const ResetPasswordPage = React.lazy(() => import('../../features/auth/ResetPasswordPage').then((module) => ({ default: module.ResetPasswordPage })));
const EmailConfirmedPage = React.lazy(() => import('../../features/auth/EmailConfirmedPage').then((module) => ({ default: module.EmailConfirmedPage })));
const UnauthorizedPage = React.lazy(() => import('../../features/auth/UnauthorizedPage').then((module) => ({ default: module.UnauthorizedPage })));
const NotFoundPage = React.lazy(() => import('../../features/auth/NotFoundPage').then((module) => ({ default: module.NotFoundPage })));

const LandownerDashboard = React.lazy(() => import('../../features/landowner/LandownerDashboard').then((module) => ({ default: module.LandownerDashboard })));
const CreateProjectPage = React.lazy(() => import('../../features/landowner/CreateProjectPage').then((module) => ({ default: module.CreateProjectPage })));
const MyProjectsPage = React.lazy(() => import('../../features/landowner/MyProjectsPage').then((module) => ({ default: module.MyProjectsPage })));
const ProjectDetailPage = React.lazy(() => import('../../features/landowner/ProjectDetailPage').then((module) => ({ default: module.ProjectDetailPage })));
const EditProjectPage = React.lazy(() => import('../../features/landowner/EditProjectPage').then((module) => ({ default: module.EditProjectPage })));
const ProposalComparisonPage = React.lazy(() => import('../../features/landowner/ProposalComparisonPage').then((module) => ({ default: module.ProposalComparisonPage })));
const ContractorDashboard = React.lazy(() => import('../../features/contractor/ContractorDashboard').then((module) => ({ default: module.ContractorDashboard })));
const ContractorProposalsPage = React.lazy(() => import('../../features/contractor/ContractorProposalsPage').then((module) => ({ default: module.ContractorProposalsPage })));
const ContractorDiscoveryPage = React.lazy(() => import('../../features/contractor/ContractorDiscoveryPage').then((module) => ({ default: module.ContractorDiscoveryPage })));
const ContractorDirectoryPage = React.lazy(() => import('../../features/contractor/ContractorDirectoryPage').then((module) => ({ default: module.ContractorDirectoryPage })));
const PublicContractorProfilePage = React.lazy(() => import('../../features/contractor/PublicContractorProfilePage').then((module) => ({ default: module.PublicContractorProfilePage })));
const ContractorProfilePage = React.lazy(() => import('../../features/contractor/ContractorProfilePage').then((module) => ({ default: module.ContractorProfilePage })));
const ExecutionDashboard = React.lazy(() => import('../../features/execution/ExecutionDashboard').then((module) => ({ default: module.ExecutionDashboard })));
const ExecutionPackagePage = React.lazy(() => import('../../features/execution/ExecutionPackagePage').then((module) => ({ default: module.ExecutionPackagePage })));
const AdminDashboard = React.lazy(() => import('../../features/admin/AdminDashboard').then((module) => ({ default: module.AdminDashboard })));

import { ProtectedRoute } from '../../components/common/ProtectedRoute';
import { RoleGuard } from '../../components/common/RoleGuard';
import { ROUTES } from '../../constants/routes';
import { USER_ROLES } from '../../constants/roles';

export const routesConfig = [
  // Public Root Layout
  {
    path: ROUTES.HOME,
    element: <RootLayout />,
    children: [
      { index: true, element: <HomePage /> },
      { path: ROUTES.UNAUTHORIZED, element: <UnauthorizedPage /> },
      {
        path: ROUTES.CONTRACTOR_DISCOVERY,
        element: <ProtectedRoute><RoleGuard allowedRoles={[USER_ROLES.CONTRACTOR]}><ContractorDiscoveryPage /></RoleGuard></ProtectedRoute>,
      },
      {
        path: ROUTES.CONTRACTOR_DIRECTORY,
        element: <ProtectedRoute><RoleGuard allowedRoles={[USER_ROLES.LANDOWNER]}><ContractorDirectoryPage /></RoleGuard></ProtectedRoute>,
      },
      {
        path: ROUTES.CONTRACTOR_PUBLIC_PROFILE,
        element: <ProtectedRoute><RoleGuard allowedRoles={[USER_ROLES.LANDOWNER]}><PublicContractorProfilePage /></RoleGuard></ProtectedRoute>,
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },

  // Auth Layout
  {
    element: <AuthLayout />,
    children: [
      { path: ROUTES.LOGIN, element: <LoginPage /> },
      { path: ROUTES.REGISTER, element: <RegisterPage /> },
      { path: ROUTES.SIGNUP, element: <RegisterPage /> },
      { path: ROUTES.FORGOT_PASSWORD, element: <ForgotPasswordPage /> },
      { path: ROUTES.RESET_PASSWORD, element: <ResetPasswordPage /> },
      { path: ROUTES.EMAIL_CONFIRMED, element: <EmailConfirmedPage /> },
    ],
  },

  // Protected Dashboard Layout
  {
    element: (
      <ProtectedRoute>
        <DashboardLayout />
      </ProtectedRoute>
    ),
    children: [
      // Landowner Role Routes
      {
        path: ROUTES.LANDOWNER_DASHBOARD,
        element: (
          <RoleGuard allowedRoles={[USER_ROLES.LANDOWNER]}>
            <LandownerDashboard />
          </RoleGuard>
        ),
      },
      {
        path: ROUTES.LANDOWNER_PROJECTS,
        element: (
          <RoleGuard allowedRoles={[USER_ROLES.LANDOWNER]}>
            <MyProjectsPage />
          </RoleGuard>
        ),
      },
      {
        path: ROUTES.LANDOWNER_CREATE_PROJECT,
        element: (
          <RoleGuard allowedRoles={[USER_ROLES.LANDOWNER]}>
            <CreateProjectPage />
          </RoleGuard>
        ),
      },
      {
        path: ROUTES.LANDOWNER_PROJECT_DETAIL,
        element: <RoleGuard allowedRoles={[USER_ROLES.LANDOWNER]}><ProjectDetailPage /></RoleGuard>,
      },
      {
        path: ROUTES.LANDOWNER_PROJECT_EDIT,
        element: <RoleGuard allowedRoles={[USER_ROLES.LANDOWNER]}><EditProjectPage /></RoleGuard>,
      },
      {
        path: ROUTES.LANDOWNER_PACKAGE_DETAIL,
        element: <RoleGuard allowedRoles={[USER_ROLES.LANDOWNER]}><ProposalComparisonPage /></RoleGuard>,
      },

      // Contractor Role Routes
      {
        path: ROUTES.CONTRACTOR_DASHBOARD,
        element: (
          <RoleGuard allowedRoles={[USER_ROLES.CONTRACTOR]}>
            <ContractorDashboard />
          </RoleGuard>
        ),
      },
      {
        path: ROUTES.CONTRACTOR_PROPOSALS,
        element: (
          <RoleGuard allowedRoles={[USER_ROLES.CONTRACTOR]}>
            <ContractorProposalsPage />
          </RoleGuard>
        ),
      },
      {
        path: ROUTES.CONTRACTOR_PROFILE,
        element: (
          <RoleGuard allowedRoles={[USER_ROLES.CONTRACTOR]}>
            <ContractorProfilePage />
          </RoleGuard>
        ),
      },

      // Construction Execution (Shared landowner & contractor)
      {
        path: ROUTES.EXECUTION_DASHBOARD,
        element: (
          <RoleGuard allowedRoles={[USER_ROLES.LANDOWNER, USER_ROLES.CONTRACTOR, USER_ROLES.ADMIN]}>
            <ExecutionDashboard />
          </RoleGuard>
        ),
      },
      {
        path: ROUTES.EXECUTION_PACKAGE,
        element: (
          <RoleGuard allowedRoles={[USER_ROLES.LANDOWNER, USER_ROLES.CONTRACTOR, USER_ROLES.ADMIN]}>
            <ExecutionPackagePage />
          </RoleGuard>
        ),
      },

      // Admin Role Routes
      {
        path: ROUTES.ADMIN_DASHBOARD,
        element: (
          <RoleGuard allowedRoles={[USER_ROLES.ADMIN]}>
            <AdminDashboard />
          </RoleGuard>
        ),
      },
      {
        path: ROUTES.ADMIN_VERIFICATIONS,
        element: (
          <RoleGuard allowedRoles={[USER_ROLES.ADMIN]}>
            <AdminDashboard />
          </RoleGuard>
        ),
      },
      {
        path: ROUTES.ADMIN_USERS,
        element: (
          <RoleGuard allowedRoles={[USER_ROLES.ADMIN]}>
            <AdminDashboard />
          </RoleGuard>
        ),
      },
      {
        path: ROUTES.ADMIN_PROJECTS,
        element: (
          <RoleGuard allowedRoles={[USER_ROLES.ADMIN]}>
            <AdminDashboard />
          </RoleGuard>
        ),
      },
      {
        path: ROUTES.ADMIN_REPORTS,
        element: (
          <RoleGuard allowedRoles={[USER_ROLES.ADMIN]}>
            <AdminDashboard />
          </RoleGuard>
        ),
      },
      {
        path: ROUTES.ADMIN_AUDIT_LOGS,
        element: (
          <RoleGuard allowedRoles={[USER_ROLES.ADMIN]}>
            <AdminDashboard />
          </RoleGuard>
        ),
      },
    ],
  },
];
