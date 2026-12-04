# Security Policy

## Supported Versions

Only the latest state of the `main` branch and the most recent tagged release receive security updates.

| Version | Supported |
| ------- | --------- |
| `main` (latest) | Yes |
| Older snapshots / forks | No |

## Trust Model & Privacy Guarantees

Igi is a local-only desktop screen OCR and search overlay designed around a strict offline trust model:

- **100% Local Processing:** Screen capture, PDF ingestion (when Poppler is enabled), Tesseract OCR, and fuzzy search all execute locally on the user's machine.
- **Zero Network & Zero Telemetry:** Igi makes no outbound network requests, sends no analytics or crash telemetry, and does not upload screen contents, OCR text, or search queries to any remote service.
- **Ephemeral In-Memory Processing:** Captured frames and OCR results are processed in memory for the active search session and are not written to persistent disk caches or debug logs.
- **System Permissions Scope:** Screen recording / X11 capture and global hotkey permissions are used solely to capture the user-invoked screen region and display the local search overlay.
- **Build & Runtime Hardening:** Release builds enable standard compiler and linker hardening flags (`-fstack-protector-strong`, `_GLIBCXX_ASSERTIONS`, `_FORTIFY_SOURCE=2`, PIE, and full RELRO on Linux), and macOS CI verifies hardened runtime signing and write-deny sandboxing.

## Reporting a Vulnerability

Please **do not** open public GitHub issues for security vulnerabilities.

Instead, report vulnerabilities privately through GitHub Private Vulnerability Reporting:

- https://github.com/Ethan-da-Tech-Wizard/igi-visual-search/security/advisories/new

Please include:
1. A clear description of the vulnerability and its potential impact.
2. Steps to reproduce, proof-of-concept inputs, or affected file paths.
3. Your operating system, compiler/Qt/Tesseract versions, and the commit SHA or release tag tested.

We aim to acknowledge reports within 5 business days and coordinate a fix before public disclosure.
