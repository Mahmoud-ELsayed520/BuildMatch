# BuildMatch Architecture

## Purpose

This document describes the implemented application structure and data-flow boundaries.

## Contents

- [Architectural style](#architectural-style)
- [Technology stack](#technology-stack)
- [Application layers](#application-layers)
- [Feature modules](#feature-modules)
- [Role routing](#role-routing)
- [Data flow](#data-flow)
- [Database and security boundary](#database-and-security-boundary)
- [Deployment](#deployment)

## Architectural style

BuildMatch is implemented as a modular monolith:

- React single-page application.
- Feature-based frontend modules.
- Supabase as the backend platform.
- PostgreSQL as the database and transaction boundary.
- RLS and SQL RPC functions as the authorization and state-transition boundary.
- Vite for development and production bundling.
- Vercel-compatible static SPA deployment.

It is not implemented as independent microservices.

## Technology stack

- React 18
- Vite 5
- JavaScript / JSX
- Tailwind CSS 3
- React Router 6
- React Hook Form
- Zod
- Lucide React
- Supabase Auth, PostgreSQL, Storage, and RPC
- Vitest and React Testing Library
- ESLint

## Application layers

```text
Browser / UI
  -> React Router
  -> ProtectedRoute and RoleGuard
  -> Feature components
  -> React Context / hooks
  -> Frontend service modules
  -> Supabase JavaScript client

Supabase
  -> Auth
  -> PostgreSQL tables, constraints, views, RLS
  -> SECURITY DEFINER RPC functions where authorized
  -> Storage buckets and signed URLs
```

## Feature modules

- `auth`: login, registration, password recovery, email confirmation.
- `landowner`: dashboard, project CRUD, packages, proposal comparison, change decisions.
- `contractor`: profile, verification, package discovery, proposals and BOQ.
- `execution`: milestones, progress evidence, change requests, handover.
- `admin`: metrics, verification, users, projects, reports, audit logs.
- `home`: public landing page.

Shared infrastructure includes layouts, navigation, guards, context providers, UI components, constants, validations, formatters, and Supabase services.

## Role routing

Protected dashboard routes first require an authenticated user and loaded profile. `RoleGuard` then compares the profile role with the route's allowed roles.

- Landowner: `/landowner`, `/landowner/projects`, project/package routes.
- Contractor: `/contractor`, `/contractor/discovery`, `/contractor/proposals`, `/contractor/profile`.
- Shared execution routes: `/execution` and `/execution/packages/:packageId`.
- Admin: `/admin` and tab-specific admin route aliases.

Frontend routing improves UX but database authorization remains the final security boundary.

## Data flow

### Project lifecycle

1. A landowner creates a project.
2. Work packages are created.
3. The project and/or package is published through RPC constraints.
4. Contractors discover published packages.
5. Contractors submit proposals and BOQ items.
6. The landowner compares proposals and invokes atomic package selection.
7. The package enters execution.
8. Milestones and progress updates are recorded.
9. The landowner approves work or requests rework.
10. The contractor requests handover and the landowner approves completion.

### Change requests

An execution participant submits a change request through an RPC. Authorization and lifecycle checks determine whether the owner/admin can decide it.

## Database and security boundary

PostgreSQL owns constraints, ownership checks, RLS policies, transaction locking, and RPC state transitions. Migration files are the source of truth for the database layer.

## Deployment

The frontend is a Vite SPA and is compatible with Vercel SPA fallback configuration. Supabase is configured through environment variables. This documentation does not claim or perform any deployment change.
