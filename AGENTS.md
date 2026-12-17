# Architecture

- FinanceProvider owns the selected financial year and reloads year-filtered records and offline snapshots when it changes; all screens share the same period to avoid mixed-year writes.
- Keep the selected year in session storage keyed by the current calendar year; this preserves navigation and reloads without freezing the app in a past year after January 1.
- Use finance/year helpers for adjacent months, period labels and initial transaction dates so December/January boundaries stay consistent.
- Calendar commitments use a read-only authenticated client query scoped to workspace and month, with shared pure calendar helpers for dates and totals; this preserves agent APIs and prevents cross-workspace display.
- Annual category spending uses the actual cash-outflow perimeter of monthSummary, with legacy payment categories grouped visibly and card purchases excluded until invoice payment, to avoid double counting.
- Card and category management live in dedicated routes with reusable managers; settings contains only subscription, integrations and data, to keep financial setup discoverable.
- Monetary contribution inputs parse Brazilian decimal notation and commit valid cent-rounded values on blur, to avoid truncated amounts during typing.