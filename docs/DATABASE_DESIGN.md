# BuildMatch Database Design

## Purpose

This document summarizes the PostgreSQL entities, relationships, constraints, migrations, and security boundaries implemented in the repository.

## Contents

- [Database platform](#database-platform)
- [Core entities](#core-entities)
- [Profiles and roles](#profiles-and-roles)
- [Projects](#projects)
- [Project files](#project-files)
- [Work packages](#work-packages)
- [Proposals and BOQ](#proposals-and-boq)
- [Execution](#execution)
- [Completion and communication](#completion-and-communication)
- [Relationships](#relationships)
- [Constraints and indexes](#constraints-and-indexes)
- [RPC and transactional behavior](#rpc-and-transactional-behavior)
- [Row-level security](#row-level-security)

## Database platform

BuildMatch uses PostgreSQL through Supabase. Schema definitions are versioned in `supabase/migrations/`. The repository contains 34 migration files. Storage metadata is referenced through file-path fields and Supabase Storage buckets.

## Core entities

The initial schema defines these core tables:

1. `profiles`
2. `contractor_profiles`
3. `verification_documents`
4. `projects`
5. `project_files`
6. `project_packages`
7. `proposals`
8. `proposal_items`
9. `milestones`
10. `progress_updates`
11. `change_requests`
12. `reviews`
13. `notifications`
14. `reports`
15. `audit_logs`

Later migrations add or alter behavior and authorization for these entities.

## Profiles and roles

`profiles.id` is the foreign key to `auth.users.id`. The role is constrained to:

- `landowner`
- `contractor`
- `admin`

`contractor_profiles.id` is linked to its profile and contains business details, specializations, experience, verification status, portfolio, and verification metadata.

## Projects

`projects` is owned by `owner_id` and contains title, description, location, land area, floors, construction type, budget, expected dates, and lifecycle status.

Project status constraints include draft, open, under review, partially assigned, assigned, in progress, completed, cancelled, and closed states. SQL migrations refine transition rules.

## Project files

`project_files` belongs to a project and records category, storage path, file name/size, and public/private classification.

## Work packages

`project_packages` belongs to a project and contains scope, category, budget, duration, status, assigned contractor, assigned proposal, handover timestamp, and completion timestamp.

Package categories cover excavation/foundation, concrete, masonry, plumbing, electrical, HVAC, insulation, finishes, carpentry/aluminum, facades, and turnkey scopes.

## Proposals and BOQ

`proposals` belongs to one package and contractor. It contains price, currency, duration, scope summary, materials, exclusions, payment terms, status, and decision metadata.

`proposal_items` provides itemized BOQ rows. A unique partial index limits one active proposal per contractor/package to `draft`, `submitted`, or `accepted`.

## Execution

`milestones` belongs to a work package and defines sequence, due date, payment percentage/amount, and execution status.

`progress_updates` records notes, percentage, and photo metadata against a milestone.

`change_requests` represents scope, cost, and time impacts requiring a decision.

## Completion and communication

`notifications` stores user-facing events. `reviews` stores platform/project or contractor review records. `reports` supports report management. `audit_logs` records administrative and business actions.

## Relationships

Key relationships:

- Auth user 1:1 profile.
- Profile 1:1 contractor profile.
- Landowner/profile 1:N projects.
- Project 1:N project files.
- Project 1:N work packages.
- Work package 1:N proposals.
- Proposal 1:N proposal items.
- Work package 1:N milestones.
- Milestone 1:N progress updates.
- Work package 1:N change requests.
- Package assignment references one accepted proposal and contractor.

## Constraints and indexes

The migrations use:

- Check constraints for roles, statuses, dates, quantities, prices, and percentage ranges.
- Foreign keys with CASCADE or SET NULL deletion behavior.
- Unique constraints for package/milestone sequence and active proposals.
- GIN index for contractor specializations.
- Foreign-key and status/category indexes for discovery and filtering.

## RPC and transactional behavior

Important RPC functions include publication/cancellation, proposal BOQ submission, proposal withdrawal, atomic package selection, milestone lifecycle, progress submission, handover/completion, change requests, and admin verification/report operations.

These functions use locks and authorization checks for state transitions. Later migrations harden search paths and remediated security gaps.

## Row-level security

RLS migrations enable policies on core public tables. Policies use helper functions for role and ownership checks. Protected storage and signed URLs are also part of the security design.

The repository contains SQL security assertion tests, but the real PostgreSQL migration suite could not complete in this environment because it requires PostgreSQL 17.12 and only PostgreSQL 18.6 was available. This limitation is documented in the final acceptance report.
