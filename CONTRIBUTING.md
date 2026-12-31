# Contributing to TEI

TEI is proprietary software. This repository is not open source, and public visibility of the source code does not grant permission to use, copy, modify, redistribute, or create derivative works.

Contributions are accepted only when the project owner has explicitly authorized the contribution in writing. Opening a pull request, submitting an issue, or sending a patch does not by itself authorize its inclusion or grant the submitter any rights to use or distribute TEI.

Before work begins, agree in writing with the project owner on the scope of the contribution and the applicable intellectual-property and confidentiality terms. Where required, the project owner may request a signed contributor agreement or other written assignment/licence before accepting or merging the contribution. Do not submit third-party code, data, documents, or other materials unless you have the rights and permissions needed for the proposed submission.

## Before an authorized change

1. Read the architecture overview and relevant domain methodology.
2. Identify the owning module and its public interface.
3. Check whether the change affects financial conventions, data provenance, security, permissions, or data rights.
4. Add or update an architecture decision record when a lasting architectural choice changes.

## Engineering expectations

- Keep UI, application orchestration, domain logic, and persistence separate.
- Use explicit types and validate untrusted inputs.
- Keep financial functions deterministic and independently testable.
- Add benchmark, boundary, and invalid-input tests for calculation changes.
- Never replace missing data with zero without an explicit, documented method.
- Never commit credentials, private source documents, or production data.
- Use versioned migrations for database changes.
- Document source, units, conventions, and assumptions for financial data.

## Pull requests

For a contribution that has been authorized in writing, a pull request should explain:

- What changed and why
- Which domain owns the change
- Data, security, licensing, and confidentiality implications
- Tests executed and their results
- Any assumptions, limitations, or follow-up work

Do not merge a financial calculation change without tests against independently checked expected results. The project owner may decline or close any submission.

See [PROPRIETARY.md](PROPRIETARY.md) for the project notice.
