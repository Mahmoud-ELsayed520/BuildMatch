# BuildMatch

BuildMatch is a React and Supabase platform for the Egyptian residential construction market. It connects landowners, contractors, and administrators through project publishing, work packages, proposals, Bill of Quantities data, contractor selection, milestones, change requests, and handover workflows.

## Technology

- React 18 and Vite 5
- Tailwind CSS 3
- React Router 6
- React Hook Form and Zod
- Supabase Auth, PostgreSQL, Row Level Security, RPC, and Storage
- Vitest, React Testing Library, and ESLint

## Local setup

Requirements:

- Node.js 20 and npm 10 or later
- Git
- PostgreSQL 17.12 for the real database test runner

```powershell
npm ci
Copy-Item .env.example .env.local
npm run dev
```

Configure only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env.local`. Never place service-role credentials or database passwords in Vite variables or source files.

Open `http://localhost:5173`.

## Validation

```powershell
npm run lint
npm test
npm run build
npm run test:db
```

`npm run test:db` requires PostgreSQL 17.12. It creates a uniquely named temporary cluster with an ownership marker and a unique database for each migration cycle. `PG_DATA_DIR` is rejected; `PG_BIN` may select the local 17.12 binaries, and `PG_PORT` may select a valid free loopback port (55433 by default). An occupied port is refused without contacting or stopping its listener. After success, cleanup stops and removes only resources whose marker, canonical path, and process identity are verified; if ownership is uncertain, it leaves them untouched. If a database assertion fails, the owned cluster and server are preserved for diagnosis. PostgreSQL 18.6 and frontend tests do not establish PostgreSQL 17 compatibility or hosted database acceptance.

## Documentation

Use the canonical documentation index at [`docs/README.md`](docs/archive/audits/README.md).

- [Project documentation](docs/PROJECT_DOCUMENTATION.pdf)
- [Architecture](docs/ARCHITECTURE.md)
- [API integration](docs/API_INTEGRATION.md)
- [Database design](docs/DATABASE_DESIGN.md)
- [Security and authorization](docs/SECURITY_AND_AUTHORIZATION.md)
- [Testing and quality](docs/TESTING_AND_QUALITY.md)
- [UI/UX design](docs/UI_UX_DESIGN.md)
- [Team contributions](docs/TEAM_CONTRIBUTIONS.md)
- [Final acceptance report](docs/FINAL_ACCEPTANCE_REPORT.md)
- [Final DEPI presentation](presentation/BuildMatch_DEPI_Final_Evaluation.pptx)

Detailed installation, environment setup, migration safety, and development instructions are in [`README-INSTALL.md`](README-INSTALL.md). Contribution rules are in [`CONTRIBUTING.md`](CONTRIBUTING.md).

## Project links

- Repository: https://github.com/Mahmoud-ELsayed520/BuildMatch
- Official Figma design: https://www.figma.com/design/oNUAk7viZgNJ82x8B92wqn
- Recorded production report URL: https://build-match-virid.vercel.app

## Team

- Mahmoud EL Sayed: Project Leader, architecture, backend/Supabase, authentication, Admin Dashboard, and integration.
- Remon Awad: Landowner module.
- Mohamed Magdy: Contractor module.
- Kareem Mostafa: Execution and Milestones module.
