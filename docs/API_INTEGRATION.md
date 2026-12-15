# BuildMatch API and Supabase Integration

## Purpose

This document describes the implemented frontend-to-Supabase integration contract.

## Contents

- [Integration overview](#integration-overview)
- [Supabase client](#supabase-client)
- [Authentication operations](#authentication-operations)
- [Core frontend services](#core-frontend-services)
- [RPC API](#rpc-api)
- [Proposal and BOQ contract](#proposal-and-boq-contract)
- [Storage contract](#storage-contract)
- [Error handling](#error-handling)
- [External integrations](#external-integrations)

## Integration overview

The React application communicates directly with Supabase using `@supabase/supabase-js`. There is no separately implemented REST application server or GraphQL gateway in this repository.

Integration categories:

1. Supabase Auth.
2. PostgreSQL table and view operations through the Supabase client.
3. PostgreSQL RPC calls for authorized state transitions.
4. Supabase Storage for project files, verification documents, and progress photos.
5. Notification UI backed by database-backed notification records.

## Supabase client

The client is created in `src/services/supabase/client.js` from `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (or a supported publishable key, subject to repository configuration). Configuration rejects missing values and known privileged key formats.

The service layer uses the browser anon/publishable identity. Authorization is enforced by RLS and RPC checks, not by hiding UI routes.

## Authentication operations

`authService.js` provides:

- `register`: `supabase.auth.signUp`, with role and profile metadata.
- `resendSignupConfirmation`: resend confirmation email.
- `login`: password sign-in.
- `logout`: local sign-out.
- `requestPasswordReset`: reset email with redirect URL.
- `updatePassword`: authenticated password update.
- `getCurrentProfile`: current Auth user plus `profiles` row.

Database trigger `handle_new_auth_user` bootstraps profile and contractor-profile records from Auth metadata.

## Core frontend services

| Service | Implemented operations |
|---|---|
| `projectService` | List owned projects, published projects, project detail, create/update project, publish/cancel project |
| `packageService` | Package CRUD and publication/discovery operations |
| `proposalService` | Package proposals, current contractor proposals, BOQ submission, edit, withdrawal, atomic selection |
| `executionService` | Milestones, progress updates, handover, completion, change requests |
| `contractorService` | Profile, verification documents, discovery, public directory, verification status |
| `adminService` | Verification review, dashboard metrics, user/project/audit/report administration |
| `projectFileService` | Project file metadata and storage operations |
| `reportService` | User reports |
| `storageService` | Validated upload, signed URL, and deletion operations |

## RPC API

The repository defines and invokes RPC functions for operations that require transactional and authorization-sensitive behavior.

| RPC | Purpose |
|---|---|
| `publish_project` | Publish an eligible project |
| `cancel_project` | Cancel a project under its lifecycle rules |
| `submit_proposal_with_boq` | Submit a proposal with itemized proposal items |
| `withdraw_proposal` | Withdraw an eligible proposal |
| `select_contractor_for_package` | Atomically award a package and reject competing submitted proposals |
| `create_milestone` | Create an execution milestone |
| `submit_milestone_progress` | Record milestone progress |
| `update_milestone_status` | Update milestone lifecycle status within authorization constraints |
| `request_package_handover` | Contractor requests package handover after approved milestones |
| `approve_package_completion` | Owner/admin approves package completion |
| `submit_change_request` | Submit an execution change request |
| `decide_change_request` | Approve/reject a change request |
| `admin_verify_contractor` | Approved/rejected contractor verification decision |
| `admin_get_dashboard_metrics` | Aggregated admin dashboard metrics |
| `admin_list_users` | Filtered/paginated admin user directory |
| `admin_get_user_by_id` | Admin user detail |
| `resolve_admin_report` | Resolve or dismiss a report |

RPC names and parameters must be treated as SQL implementation contracts. Frontend calls are present in the service modules listed above.

## Proposal and BOQ contract

The BOQ submission RPC accepts:

- `p_package_id`: target work package.
- `p_proposal`: proposal fields such as total price, currency, duration, scope summary, materials, exclusions, and payment terms.
- `p_items`: itemized quantity, unit, unit price, and total price rows.

The frontend validates item count and field ranges before calling Supabase. Database constraints and RPC checks provide server-side enforcement.

## Storage contract

| Bucket | Maximum size | Allowed types |
|---|---|---|
| `project-files` | 25 MiB | PDF, JPEG, PNG, WebP, DWG/ACAD types |
| `verification-docs` | 10 MiB | PDF, JPEG, PNG |
| `progress-photos` | 15 MiB | JPEG, PNG, WebP |

Uploads use relative object paths and reject traversal components. Verification and progress content uses private/controlled access patterns. Signed URLs are limited by the frontend to 1-3600 seconds.

## Error handling

Supabase errors propagate through service methods and are handled by feature components and shared utilities. The repository includes URL/configuration validation, authentication error mapping, loading/error states, and test coverage for the service layer.

## External integrations

The repository is a connected frontend/Supabase application. It does not demonstrate payment, escrow, supplier, SMS, mapping, or AI-estimation integrations.
