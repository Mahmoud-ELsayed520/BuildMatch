# BuildMatch UI/UX Design

## Purpose

This document describes implemented interfaces and the approved visual reference. It does not treat presentation mockups or pending screenshots as runtime evidence.

## Contents

- [Official Figma reference](#official-figma-reference)
- [Design system](#design-system)
- [Role-based interfaces](#role-based-interfaces)
- [Main user journeys](#main-user-journeys)
- [Responsive behavior](#responsive-behavior)
- [States and feedback](#states-and-feedback)
- [Verification boundary](#verification-boundary)

## Official Figma reference

Official design: https://www.figma.com/design/oNUAk7viZgNJ82x8B92wqn

The Figma link is the approved visual reference. This document describes implementation evidence in the repository and does not imply that every presentation mockup is live.

## Design system

The application uses:

- Tailwind CSS 3 utility classes.
- A shared component layer in `src/components/ui/`.
- Shared page layouts and navigation.
- RTL dashboard layout (`dir="rtl"`).
- Lucide React icons.
- Reusable badge, button, card, input, modal, empty state, page header, and spinner components.

The dashboard layout uses a responsive desktop sidebar and mobile navigation drawer.

## Role-based interfaces

### Public and authentication

- Public landing page.
- Login.
- Registration with landowner or contractor role selection.
- Forgot password.
- Reset password.
- Email-confirmed state.
- Unauthorized and not-found states.

### Landowner

- Landowner dashboard.
- My projects.
- Create project.
- Project detail and edit.
- Work package management.
- Proposal comparison.
- Execution overview and change decisions.
- Contractor directory and public contractor profile.

### Contractor

- Contractor dashboard.
- Opportunity discovery.
- Contractor profile and verification documents.
- Contractor proposals.
- Proposal creation/edit/withdrawal views.
- Assigned execution package view.

### Admin

- Admin dashboard.
- Verification queue.
- User directory.
- Project directory.
- Reports.
- Audit logs.

## Main user journeys

### Landowner

1. Register and authenticate.
2. Create a project and define requirements.
3. Add work packages.
4. Publish the project.
5. Discover and review contractors.
6. Compare submitted proposals and BOQ rows.
7. Select a contractor for a package.
8. Monitor milestones and progress.
9. Decide change requests.
10. Approve completion/handover.

### Contractor

1. Register and complete profile.
2. Submit verification documents.
3. Discover published packages.
4. Submit structured proposal and BOQ.
5. Manage proposal state.
6. Execute an assigned package.
7. Submit progress and milestone work.
8. Request handover.

### Admin

1. Review contractor verification requests.
2. Inspect user and project directories.
3. Review reports and audit logs.
4. Resolve reports through protected admin operations.

## Responsive behavior

The dashboard layout is responsive:

- Desktop: persistent sidebar.
- Mobile: navigation drawer.
- Escape-key closes the mobile drawer.
- Navigation closes after route changes.

Component tests cover mobile navigation behavior and route guards.

## States and feedback

Implemented patterns include:

- Loading spinners.
- Empty states.
- Error states and retry actions.
- Confirmation dialogs.
- Modal workflows.
- Status badges and localized Arabic status labels.
- File signing and download actions.

## Verification boundary

No screenshots or visual acceptance evidence are included unless they were captured and reviewed. The finalized presentation remains unchanged. It may contain illustration or pending screenshots that must not be interpreted as implementation proof.
