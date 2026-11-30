# OfferTrust — Cryptographic Offer Verification, Private Salary Sharing & Fraud Reporting

> **"Don't trust the PDF. Trust the issuer's authenticated record."**

## Chosen vertical

OfferTrust serves **recruitment trust and job-offer verification** for job seekers (candidates), corporate hiring teams (HR and Company Admins), compensation share recipients, and platform moderators. It addresses three connected problems in hiring workflows: forged or altered offer letters, oversharing sensitive offer metadata when sharing salary figures with mentors or peers, and unreported or unmoderated recruitment scams.

---

## Approach and logic

OfferTrust separates cryptographic provenance from heuristic text inspection so extracted PDF text or surface formatting never certifies an offer as authentic.

### Verification verdicts (exact evaluation order)

In [`verifyUploadedOffer`](server/src/services/verificationService.ts), every uploaded PDF passes binary validation (`%PDF-` signature, max 5 MB, max 10 pages, parser timeout) and has its exact SHA-256 computed before any status lookup:

1. **Exact SHA-256 lookup across all offer versions (`store.findOfferVersionBySha256`)**
   - Expiration is synced first via `markOfferExpiredIfNeeded`, and `checkOfferIssuerStanding` evaluates the issuing company, company/offer HMAC integrity tags (when HMAC verification is enabled), and issuing HR/Admin account status:
   - **`ISSUER_SUSPENDED`**: Company or offer record failed HMAC integrity verification, or the issuing company's status is not `APPROVED`, or the issuing HR/Admin account is suspended/inactive.
   - **`REVOKED`**: The matched offer record has been revoked by its issuer.
   - **`REVISED`**: The uploaded PDF SHA-256 matches an older version (`version < currentVersion`) that has been superseded by a newer issuance.
   - **`EXPIRED`**: The matched offer has passed its `expiryDate`.
   - **`VERIFIED`**: Exact SHA-256 hash matches the current `ACTIVE` version from an approved, active issuer with valid integrity standing.
2. **Scoped Reference + Corporate Domain lookup (`store.getOfferByReference`, only when no exact SHA-256 match exists and both `offerReference` and `companyDomain` are provided)**
   - **`REVOKED`**: A record matches the supplied reference and domain, and its status is `REVOKED` (while the uploaded PDF hash differs).
   - **`NOT_ORIGINAL`**: A record matches the supplied reference and domain, is not `REVOKED`, and the uploaded PDF SHA-256 differs from the issuer's stored hash.
3. **Fallback when neither exact SHA-256 nor scoped reference+domain matches**
   - **`UNVERIFIED`**: No matching authenticated issuer record was found. Candidates receive neutral cold-start guidance (most employers are not registered) and an option to invite the employer.

### Risk detection, fraud blacklist & AI guardrails

- **Deterministic scam checks** ([`runDeterministicScamChecks`](server/src/services/riskDetection.ts)): Inspects extracted text (and optional `senderEmail`) for upfront fee/deposit requests (`UPFRONT_PAYMENT_REQUEST`), urgency/pressure deadlines (`PRESSURE_URGENCY_TACTIC`), public email domains used in HR/hiring contact context (`PUBLIC_EMAIL_HR_CONTACT`) or as `senderEmail` (`SUSPICIOUS_SENDER_DOMAIN`), and prompt-injection patterns (`PROMPT_INJECTION_CONTENT`). Candidate personal email lines are masked so a candidate's own Gmail address does not trigger false positives.
- **Moderated fraud blacklist**: Users can report `EMAIL`, `DOMAIN`, or `PHONE` indicators. `DOMAIN` reports against public email providers (or their subdomains) are rejected with `400 PUBLIC_PROVIDER_DOMAIN`. Moderators require a typed reason (>= 5 characters) to approve, reject, or overturn reports and run periodic reviews. Approved blacklist matches display warnings but never override cryptographic `VERIFIED` verdicts.
- **Backend-only Gemini assistant** (`GeminiBackendAnalyzer`): Optional `GEMINI_API_KEY` runs strictly server-side with PII redaction, `<UNTRUSTED_PDF_TEXT>` boundaries, strict Zod JSON schema validation, request timeouts, and a bounded in-memory LRU/TTL cache. If AI is unconfigured, times out, or fails, verification still completes normally.

---

## How it works

- **Single deployable TypeScript app**: React + TypeScript + Tailwind CSS frontend (`client/`) served alongside an Express API (`server/`), with shared TypeScript contracts in `shared/types.ts`.
- **Server-verified RBAC & integrity**: Roles (`CANDIDATE`, `HR`, `COMPANY_ADMIN`, `MODERATOR`) and company links are resolved server-side. Moderator permissions rely on `MODERATOR_EMAIL_ALLOWLIST`. Company registrations require non-public corporate domains and explicit Moderator approval. Issued companies and offers carry HMAC-SHA256 integrity tags verified during issuance checks, share creation/viewing, and offer verification.
- **No permanent PDF storage**: Uploaded PDFs are hashed and inspected in memory; original PDF bytes are never written to disk or the database (only metadata, SHA-256 hashes, and a bounded 64-entry in-memory parse cache exist).
- **Private salary sharing**: Creates 256-bit random tokens stored as SHA-256 hashes, omits unchecked fields and company identifiers server-side, sets `Cache-Control: no-store`, and re-checks live offer status, expiry, revocation, and issuer standing on every share view.

### Quick Start (Local Demo Mode — No Credentials Required)

1. Install dependencies:
   ```bash
   npm install
   ```
2. Build client assets and run the server on `http://localhost:3000`:
   ```bash
   npm run dev
   ```
   Or run backend (`:3000`) and Vite hot-reload dev server (`:5173`, proxying `/api` to `http://localhost:3000`) concurrently:
   ```bash
   npm run dev:local
   ```
3. Build for production and start compiled output:
   ```bash
   npm run build
   npm start
   ```
4. Run lint, TypeScript checks, and tests:
   ```bash
   npm run lint
   npm run typecheck
   npm test
   ```

In `OFFERTRUST_MODE=local-demo`, OfferTrust uses Node's built-in `node:sqlite` database (`./data/offertrust.sqlite`), HMAC-SHA256 demo tokens, and seeded synthetic **DEMO ONLY** records (Northstar Systems DEMO).

### Production Setup (Firebase + Firestore + Gemini + Cloud Run)

- Configure environment variables using [`.env.example`](.env.example): set `OFFERTRUST_MODE=firebase`, `NODE_ENV=production`, `APP_HMAC_SECRET`, `MODERATOR_EMAIL_ALLOWLIST`, `FRAME_ANCESTORS` (if embedded), Firebase Admin credentials, `VITE_FIREBASE_*` web config, and optional backend `GEMINI_API_KEY`.
- Deploy [`firestore.rules`](firestore.rules) (`allow read, write: if false;` — denying all direct client Firestore access so all reads/writes go through the authenticated Express Admin SDK backend) and `firestore.indexes.json`.
- Deploy the single-container [`Dockerfile`](Dockerfile) (configured with `PORT=8080`) to Google Cloud Run or another Node 22.13+ host.

---

## Assumptions

- **Authorized corporate domain is necessary but insufficient**: Rejecting public email providers (`gmail.com`, `yahoo.com`, etc.) prevents casual spoofing, while genuine legitimacy depends on human Moderator approval before any HR or Company Admin can issue offers.
- **Exact original PDF files are used for verification**: `VERIFIED` intentionally requires matching the exact byte-level SHA-256 of the employer-uploaded PDF rather than fuzzy text comparison.
- **Environment-specific persistence**: Production mode assumes Firebase Auth (verified emails) and Cloud Firestore via Firebase Admin SDK; local demo mode is restricted to development unless explicitly overridden via `ALLOW_DEMO_IN_PRODUCTION=true`.
- **Share recipient verification in demo vs production**: Production salary shares verify the signed-in recipient's Firebase email; local demo mode uses a demo OTP revealed only to the authenticated candidate creator.

---

## Known limitations

- **PDF re-encoding changes SHA-256**: Re-saving, compressing, printing to PDF, or adding annotations alters the file hash and yields `NOT_ORIGINAL` rather than `VERIFIED`.
- **Cold-start coverage**: Offers from unregistered employers return `UNVERIFIED`; OfferTrust cannot cryptographically attest to issuers not onboarded and approved by a Moderator.
- **Image-only / scanned PDFs**: Deterministic text checks and Gemini extraction rely on embedded PDF text via `pdfjs-dist` (no OCR pipeline is included), so image-only scans yield empty extracted text.
- **Single-instance in-memory state in demo/runtime**: `node:sqlite`, `express-rate-limit` memory counters, the 64-entry PDF parse cache, and the 100-entry Gemini response cache live per server instance.
- **Manual cleanup / no outbound email service**: Expired salary share deletion runs on demand via the moderator maintenance endpoint rather than an automatic background cron; demo notifications and cold-start employer invitations are logged/returned in-app without an external SMTP/email integration.
- **Transitive dependency audit advisories**: Existing `firebase`, `firebase-admin`, and `zod` major pins carry upstream `npm audit` advisories (`@grpc/grpc-js`, `uuid`, `zod`) that require breaking major version upgrades (`npm audit fix --force`).
- **Passwordless demo login**: In local-demo mode anyone can sign in with any demo role, including moderator. It is for evaluation only.
- **Demo data is temporary**: The demo SQLite database is per server instance and can reset on restart or redeploy.
- **Firebase mode not live-tested**: It has not been tested against a real Firebase project.
- **Integrity tag scope**: HMAC integrity tags do not cover salary fields.
- **Browser storage**: The auth token is kept in localStorage.
- **Text-only fraud evidence**: Reports accept a written summary, not file attachments.
- **Screenshots**: Salary share recipients can still screenshot what they see.
- **Framing**: The Content Security Policy allows embedding by Google AI Studio origins.
