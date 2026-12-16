# Architecture

- FinanceProvider owns the selected financial year and reloads year-filtered records and offline snapshots when it changes; all screens share the same period to avoid mixed-year writes.
- Keep the selected year in session storage keyed by the current calendar year; this preserves navigation and reloads without freezing the app in a past year after January 1.
- Use finance/year helpers for adjacent months, period labels and initial transaction dates so December/January boundaries stay consistent.
- Calendar commitments use a read-only authenticated client query scoped to workspace and month, with shared pure calendar helpers for dates and totals; this preserves agent APIs and prevents cross-workspace display.