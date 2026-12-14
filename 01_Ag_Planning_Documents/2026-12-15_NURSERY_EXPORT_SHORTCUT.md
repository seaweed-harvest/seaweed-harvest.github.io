# Project Summary nursery export shortcut

Owner continuation: make the already merged nursery growth CSV export easy to find from COSME Project Summary. Runtime base 6814e62b9a7ce888ab14c8343aeeec35cd1998e4. Lane A candidate: ordinary HTML links plus focused test; no access, financial, SQL, deployment configuration, or offline changes.

The Overview and All metrics views link to the existing Nursery – Seaweed Data page; the Offshore Nursery activity card opens All metrics with its filter selected. Links are deliberately not a separate raw-data API or permission grant. The target page retains its authenticated access check and performs the CSV download. Metrics-only access is not sufficient for nursery data.

Acceptance: both links use the same local route, explain nursery access, and leave the existing authenticated download button initially hidden. Existing field tests must pass. Signed-in browser download acceptance remains outstanding because the current browser context is unavailable. Rollback: revert this PR only; the primary nursery export remains intact.
