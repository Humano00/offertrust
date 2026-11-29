# OfferTrust — Cryptographic Offer Verification, Private Salary Sharing & Fraud Reporting

> **"Don't trust the PDF. Trust the issuer's authenticated record."**

OfferTrust is a full-stack MVP that verifies job offer PDFs via exact SHA-256 hashes against moderator-approved corporate records, lets candidates selectively share verified compensation fields without leaking hidden data, and provides deterministic + Gemini-assisted recruitment scam warnings.

---

## Quick Start (Local Demo Mode — No Credentials Required)

1. Install dependencies:
   ```bash
   npm install
   ```
2. Run development mode (Express backend on `:8080` + Vite React frontend on `:5173`):
   ```bash
   npm run dev
   ```
   Or build and run the single deployable app on `http://localhost:8080`:
   ```bash
   npm run build
   npm start
   ```
3. Run the automated security & functional test suite:
   ```bash
   npm test
   ```

In local demo mode (`OFFERTRUST_MODE=local-demo`), OfferTrust uses Node's built-in `node:sqlite` database (`./data/offertrust.sqlite`) and HMAC-SHA256 demo auth tokens, and seeds clearly labeled **DEMO ONLY** records (Northstar Systems DEMO).

---

## Production Setup (Firebase Auth + Cloud Firestore + Gemini + Cloud Run)

### 1. Environment Variables
Copy `.env.example` to `.env` and fill in your real credentials:
- `OFFERTRUST_MODE=firebase`
- `NODE_ENV=production` (OfferTrust refuses to boot into passwordless `local-demo` in production unless both `OFFERTRUST_MODE=local-demo` and `ALLOW_DEMO_IN_PRODUCTION=true` are explicitly set)
- `APP_HMAC_SECRET=<strong-32-byte-random-hex>`
- `CORS_ORIGINS=` (empty for single-origin Cloud Run deployment, or comma-separated allowed origins)
- `TRUST_PROXY=1` (set to `1` behind Cloud Run load balancer; `false` when directly exposed)
- `MODERATOR_EMAIL_ALLOWLIST=<your-moderator-email@yourdomain.com>`
- `GOOGLE_APPLICATION_CREDENTIALS=/path/to/serviceAccount.json` (or `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`)
- `GEMINI_API_KEY=<your-gemini-api-key>` (backend-only; never prefix with `VITE_`)
- `VITE_FIREBASE_*` for Firebase Web SDK sign-in (`client/src/lib/firebaseClient.ts`)

### 2. Deploy Firestore Security Rules & Indexes
OfferTrust denies all direct client-side Firestore access (`firestore.rules`) so every read/write is authorized through the Express backend using the Firebase Admin SDK:
```bash
firebase deploy --only firestore:rules,firestore:indexes
```

### 3. Deploy to Google Cloud Run
A single-container `Dockerfile` is included:
```bash
gcloud run deploy offertrust --source . --platform managed --region us-central1
```
Set your secrets (`APP_HMAC_SECRET`, `GEMINI_API_KEY`, `MODERATOR_EMAIL_ALLOWLIST`, `OFFERTRUST_MODE=firebase`) in Cloud Run environment/Secret Manager.

---

## Security & Architecture Highlights

- **Exact SHA-256 Only for `VERIFIED`**: Extracted text similarity or reference numbers never declare an offer verified. PDFs are validated for `%PDF-` signature, max 5 MB, max 10 pages, and parser timeouts, and are never permanently stored.
- **Server-Verified RBAC**: Roles (`CANDIDATE`, `HR`, `COMPANY_ADMIN`, `MODERATOR`) and company links are resolved exclusively on the backend. Moderator access requires membership in `MODERATOR_EMAIL_ALLOWLIST`.
- **Private Salary Sharing**: Uses 256-bit random tokens stored as SHA-256 hashes, strict server-side allowlisted field filtering (hidden fields and company identifiers are completely omitted from JSON responses), `Cache-Control: no-store`, and live offer/issuer status rechecks on every view.
- **AI Guardrails**: Gemini runs strictly on the backend with PII redaction, prompt-injection delimiters, strict JSON schema validation, zero privileged tools, and graceful fallback so AI outages never block verification.
