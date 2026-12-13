# Annual KMFRI Mombasa tide data renewal

Related issue: #100. On 13 December 2026, the official index (https://kmfri.go.ke/tide-predictions) listed 2026 and prior years; no verified 2027 PDF. Never extrapolate or fill missing days. The existing 2026 dataset remains unchanged.

The proposed read-only workflow checks the official publisher index weekly in December and January once merged; manual dispatch is also available. A candidate link is not proof of publication or correct data: check the actual PDF cover, station, year, high/low table pages, time zone and vertical datum. Review the result in the GitHub Actions job summary. No automatic deploy or data mutation occurs. If the document format/URL changes, update discovery/validation after human inspection.

## Candidate data build
1. Obtain the official PDF and record its SHA-256, source URL, year, station Mombasa, timezone Africa/Nairobi, datum LAT (confirm in document), relevant page range and human reviewer. Do not substitute another datum.
2. Transcribe or extract **all** high/low events in CSV with header `date,time,type,height_m`, ISO date, 24-hour EAT, high/low and metres; independently compare the extraction against the PDF including page/month boundaries and representative lows. The script does not yet parse PDF layouts; that cannot be validated without the published annual document.
3. Write reviewed metadata JSON with `year, station, timezone, datum, source_url, pdf_sha256, pages, reviewer`.
4. Run `python3 scripts/kmfri_annual_tides.py build-candidate --csv events.csv --pdf official.pdf --metadata metadata.json --output candidate.json`. It verifies complete annual coverage (leap years included), valid time, type, range, duplicate events, alternation, daily high/low counts, PDF hash and declared publisher provenance. It derives only the lowest published low per calendar day, retaining EAT. These are sanity checks, not independent proof of transcription or astronomical accuracy. Unexpected valid tide-table patterns require review, not silent coercion.
5. Compare candidate against official source, then integrate the reviewed artifact in the actual chart extension, preserve existing years and the coverage warning, test ordering/threshold shading and source attribution, and release via reviewed PR. Until a real annual PDF is available this final integration and actual data acceptance remain open. No synthetic tide values are checked into production assets.

No historical dates or current chart files are changed by this package.
