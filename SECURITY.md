# Security review

Reviewed 30 November 2026. Scope: the static application and its repository files. This is a targeted source review with automated checks, not a guarantee or an independent penetration test.

## Controls

- No third-party scripts, remote assets, backend, login, analytics or application network requests. The font files are served from this repository.
- User-controlled values are inserted with textContent and SVG attributes, never parsed as HTML.
- CSP denies resources by default. Only the hash-approved app script and the same-origin stylesheet, fonts, icons and manifest are permitted. Inline code, inline styles, eval, network connections, form submissions, embedded frames, workers, objects and base URL changes are blocked.
- JavaScript and CSS carry SHA-256 Subresource Integrity values. Keep the script CSP hash and both integrity values in index.html in step when editing these files. Run `node tests/security.mjs` before publishing.
- Referrer metadata prevents sending this page's URL as a referrer.
- Saved JSON is size-limited before parsing. It must be a list of at most 400 readings, each holding exactly a bounded whole-number mileage and a real ISO date between the agreement start and today. Only those validated fields are copied, one reading per date, and a reading lower than the one before it is dropped. CSV export uses these validated fields.
- Clearing readings takes two presses within five seconds, with no browser dialog.

## Limits

The public repository and site expose the agreement dates and starting mileage by design. Readings stay in browser localStorage and are not encrypted. Any script running on the same origin, including another project under zqnhighe.github.io, can read that storage. Browser extensions and anyone with access to the device may also read it. Do not use it for sensitive personal or financial records.

Live hosting was checked on 12 November 2026 to redirect HTTP to HTTPS and send HSTS. That check was not repeated for this version.

GitHub Pages does not send frame-ancestors, X-Frame-Options, X-Content-Type-Options or Permissions-Policy headers. A meta CSP cannot enforce frame-ancestors, so it is not presented here as clickjacking protection. Full control over those response headers needs a hosting layer that supports custom headers. See https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors .

Integrity hashes and CSP do not protect against someone who can change the HTML and hashes together. GitHub account access remains the deployment trust boundary. This review did not inspect account MFA, recovery methods, collaborators or branch rules, or change account permissions.
