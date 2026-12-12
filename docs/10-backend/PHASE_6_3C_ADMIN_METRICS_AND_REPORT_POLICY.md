# Phase 6.3C — Admin Metrics and Duplicate Report Policy

## Dashboard metrics

The Admin overview reads its summary from `public.admin_get_dashboard_metrics()`.
The function aggregates persisted records in one request and requires an
authenticated Admin. Counts are exact totals, have no implied date range, and
do not include percentages or historical trends.

| Metric | Source and definition |
|---|---|
| User accounts | Rows in `public.profiles`. |
| Landowners | Profile rows with `role = 'landowner'`. |
| Contractor profiles | Rows in `public.contractor_profiles`. |
| Verification states | Contractor-profile counts for `pending`, `approved`, and `rejected`. |
| Projects | All rows in `public.projects`, plus exact counts for `open_for_proposals`, `in_progress`, and `completed`. |
| Report states | Rows in `public.reports` counted separately as `pending`, `investigating`, `resolved`, and `dismissed`. |

A successful empty result is displayed as zero. RPC failures or malformed
responses are errors, not zero-valued metrics; the dashboard shows a retry
state and does not render stale or fabricated counts.

## Recent Admin activity

The dashboard displays at most five events from `public.audit_logs`, ordered
by `created_at DESC, id DESC`. The supported event types are
`ADMIN_VERIFY_CONTRACTOR` and `ADMIN_RESOLVE_REPORT`, because these actions are
explicitly recorded by the current Admin RPCs. The activity projection contains
only the action, actor display name, and timestamp. It excludes audit payloads,
notes, identifiers, email, IP addresses, and credentials.

Audit logging is not comprehensive for every Admin or platform action. The
dashboard labels this view as a limited set of recorded decisions and does not
present it as a complete activity history.

## Duplicate report rule

A report is considered an active duplicate only when the same authenticated
reporter submits the same `reported_type` and `reported_id` while an earlier
report for that tuple is `pending` or `investigating`.

- A different reporter may report the same target.
- The same reporter may report a different target or a different target type.
- A new report is allowed after the previous report becomes `resolved` or
  `dismissed`.
- The reason text is not part of duplicate identity.

The database trigger enforces this policy. It takes a transaction-scoped
advisory lock for the reporter/target tuple before checking for an active
report, so concurrent ordinary report submissions serialize and one receives
the stable `BM006` duplicate error. Existing report creation authorization and
target validation remain in force. The client maps `BM006` to a safe Arabic
message, keeps the entered reason, and does not show success.

The policy intentionally does not merge reports or block other users from
reporting the same issue. It allows a fresh report after closure so new
evidence or recurrence can be reported without changing the existing Admin
resolution state machine.
