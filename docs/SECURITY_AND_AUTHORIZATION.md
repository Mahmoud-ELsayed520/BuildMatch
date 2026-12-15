# BuildMatch Security and Authorization

## Purpose

This document describes authentication, route guards, database authorization, storage security, and the evidence limits for the implemented system.

## Contents

- [Security model](#security-model)
- [Authentication](#authentication)
- [Roles](#roles)
- [Frontend route guards](#frontend-route-guards)
- [RLS](#rls)
- [RPC authorization](#rpc-authorization)
- [Storage security](#storage-security)
- [SQL safety](#sql-safety)
- [Verification status](#verification-status)

## Security model

BuildMatch uses a layered authorization model:

1. Supabase Auth establishes the authenticated identity.
2. `profiles.role` identifies landowner, contractor, or admin.
3. React protected routes improve navigation and user experience.
4. PostgreSQL RLS restricts row access.
5. SQL RPC functions authorize and execute sensitive state transitions.
6. Storage policies and signed URLs control private file access.

UI hiding is not treated as authorization.

## Authentication

Supported flows:

- Signup for landowner or contractor.
- Email confirmation.
- Password login.
- Password reset.
- Auth user profile bootstrap.
- Local sign-out.

The browser must use only public Supabase configuration values. Service-role credentials must not be placed in frontend environment variables or source files.

## Roles

| Role | Access scope |
|---|---|
| Landowner | Own projects, manage owned packages, review proposals, select contractors, oversee execution, approve completion |
| Contractor | Own profile, discover published opportunities, submit/manage proposals, execute assigned work |
| Admin | Verification, user directory, projects, reports, audit logs, and authorized platform operations |

The shared execution routes allow landowner, contractor, and admin roles. RPC and RLS checks still determine whether each specific action is permitted.

## Frontend route guards

`ProtectedRoute`:

- Displays a loading state while Auth/profile initialization is pending.
- Redirects unauthenticated users to login.
- Handles missing or unreadable profile states safely.

`RoleGuard`:

- Redirects users whose role is not allowed for the route to `/unauthorized`.

Routes are covered by Vitest tests, including unauthorized and logged-out behavior.

## RLS

RLS is enabled by migration SQL for core public tables. Helper functions distinguish the current role and ownership/assignment relationships.

Representative protected behavior:

- Project owners manage their projects.
- Contractors manage their own contractor profile and authorized proposals.
- Assigned contractors and project owners participate in package execution.
- Admin-only RPC operations verify admin role.
- Public contractor directory operations expose only explicitly permitted profile fields.

## RPC authorization

Sensitive operations run through PostgreSQL RPC functions, for example:

- Proposal submission and withdrawal.
- Atomic contractor selection.
- Project publish/cancel.
- Milestone and progress updates.
- Handover and completion.
- Change-request decisions.
- Admin verification and report resolution.

Later migrations harden function search paths, privileges, package lifecycle, and concurrency behavior.

## Storage security

The repository defines private or controlled buckets:

- `project-files`
- `verification-docs`
- `progress-photos`

Frontend upload validation checks MIME type and size. Storage object paths are validated and traversal components are rejected before the value is passed to Supabase. Admin verification document access uses short-lived signed URLs in the implementation.

## SQL safety

Migrations include constraints, locking, authorization checks, transaction state updates, and audit/notification actions.

## Verification status

The SQL source contains RLS and security assertions. The repository also has unit/component tests for protected routes and role behavior.

The actual real-Postgres suite could not complete during the documentation validation run because the environment has PostgreSQL 18.6 while the runner requires PostgreSQL 17.12. No database certification is claimed beyond the migration/source evidence.
