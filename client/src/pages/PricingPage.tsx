import { Link } from 'react-router-dom';
import { ArrowRight, Building2, Check, ShieldCheck, Sparkles, UserCheck } from 'lucide-react';
import {
  PageTransition,
  SpringCard,
  StaggerItem,
  StaggerList,
} from '../components/MotionPrimitives';

const PLANS = [
  {
    name: 'Candidates & Mentors',
    price: '$0',
    cadence: 'Free forever',
    tagline: 'Verify job offers cryptographically and share selected salary terms privately.',
    icon: UserCheck,
    accent: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/12',
    ctaLabel: 'Verify Offer Now',
    ctaTo: '/verify',
    highlighted: false,
    features: [
      'Unlimited SHA-256 PDF offer verification',
      'Deterministic advance-fee & scam rule checks',
      'AI-assisted explanation & discrepancy summary',
      '256-bit private salary sharing with expiry & revocation',
      'Moderator-reviewed fraud reporting & public blacklist',
      'One-click JSON data export & self-service deletion',
    ],
  },
  {
    name: 'Verified Employer',
    price: '$49',
    cadence: 'per month / workspace',
    tagline: 'Protect candidates from fake offer scams using your brand and corporate domain.',
    icon: Building2,
    accent: 'text-blue-600 dark:text-blue-400 bg-blue-600/12',
    ctaLabel: 'Register Company',
    ctaTo: '/company-admin',
    highlighted: true,
    features: [
      'Moderator-verified corporate domain badge',
      'Up to 15 authorized HR issuer seats',
      'Instant offer issuance with atomic duplicate lock',
      'Immutable version revisions & immediate revocations',
      'Company Admin HR suspension & reactivation controls',
      'Full issuance audit logs & domain fraud appeals',
    ],
  },
  {
    name: 'Enterprise & Recruiting Ops',
    price: 'Custom',
    cadence: 'annual billing',
    tagline: 'Dedicated deployment isolation, security compliance, and high-volume issuance.',
    icon: ShieldCheck,
    accent: 'text-violet-600 dark:text-violet-400 bg-violet-500/12',
    ctaLabel: 'Review Security Specs',
    ctaTo: '/security',
    highlighted: false,
    features: [
      'Unlimited HR issuer seats & multi-region Cloud Run',
      'Strict Firebase Authentication & Firestore Admin SDK',
      'HMAC record integrity verification on all ledgers',
      'Dedicated moderator escalation & appeal SLAs',
      'Configurable CORS origins & CSP security policies',
      'Automated expired-share retention sweeps',
    ],
  },
];

const FAQS = [
  {
    q: 'Why do companies need moderator approval before issuing offers?',
    a: 'Matching an email to a domain alone does not prove corporate authority. Every employer registration requires moderator verification before HR accounts can register SHA-256 offer hashes.',
  },
  {
    q: 'Does OfferTrust store our offer letter PDFs?',
    a: 'No. PDFs are inspected in memory for %PDF- binary validity, page count (max 10 pages, 5 MB), and text risk checks, then discarded immediately. Only the SHA-256 hash and offer metadata are stored.',
  },
  {
    q: 'What happens when a candidate re-saves an authentic PDF?',
    a: 'Re-saving or printing to PDF alters the file bytes and changes the SHA-256 hash, so OfferTrust returns NOT_ORIGINAL (rather than falsely claiming fraud or trusting lookalike text) and advises checking with HR.',
  },
];

export function PricingPage() {
  return (
    <PageTransition className="space-y-12">
      <section className="text-center max-w-2xl mx-auto space-y-4">
        <div className="inline-flex items-center gap-2 rounded-full border border-blue-500/25 bg-blue-500/10 px-3.5 py-1 text-xs font-semibold text-blue-700 dark:text-blue-300">
          <Sparkles className="h-3.5 w-3.5 text-blue-600 dark:text-cyan-400" />
          Transparent Plans
        </div>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-950 dark:text-white">
          Free for candidates. Built for trusted employers.
        </h1>
        <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed">
          Every job seeker can verify offer PDFs and share compensation terms privately at zero cost. Employers subscribe when onboarding verified corporate domains and HR teams.
        </p>
      </section>

      <StaggerList className="grid gap-6 lg:grid-cols-3">
        {PLANS.map((plan) => {
          const Icon = plan.icon;
          return (
            <StaggerItem key={plan.name}>
              <SpringCard
                interactive
                className={`p-7 h-full flex flex-col justify-between space-y-6 ${
                  plan.highlighted
                    ? 'border-blue-600/50 dark:border-blue-400/40 ring-1 ring-blue-600/20'
                    : ''
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${plan.accent}`}>
                      <Icon className="h-5 w-5" />
                    </div>
                    {plan.highlighted && (
                      <span className="rounded-full bg-blue-600/12 border border-blue-600/25 px-2.5 py-0.5 text-[11px] font-bold text-blue-700 dark:text-blue-300">
                        MOST POPULAR
                      </span>
                    )}
                  </div>

                  <div>
                    <h2 className="text-lg font-bold text-slate-950 dark:text-white">{plan.name}</h2>
                    <div className="mt-2 flex items-baseline gap-1.5">
                      <span className="text-3xl font-extrabold text-slate-950 dark:text-white tabular-nums">
                        {plan.price}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {plan.cadence}
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      {plan.tagline}
                    </p>
                  </div>

                  <ul className="space-y-2.5 pt-2 border-t border-slate-200/70 dark:border-white/[0.07]">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300">
                        <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Link
                  to={plan.ctaTo}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-full px-5 py-2.5 text-xs font-semibold transition-colors ${
                    plan.highlighted
                      ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/25 hover:bg-blue-500'
                      : 'border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.04] text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-white/[0.08]'
                  }`}
                >
                  {plan.ctaLabel}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </SpringCard>
            </StaggerItem>
          );
        })}
      </StaggerList>

      <SpringCard className="p-7 space-y-5">
        <h2 className="text-lg font-bold text-slate-950 dark:text-white">
          Frequently Asked Questions
        </h2>
        <div className="grid gap-4 md:grid-cols-3">
          {FAQS.map((item) => (
            <div key={item.q} className="ot-subcard p-4 space-y-1.5">
              <h3 className="text-xs font-bold text-slate-900 dark:text-white">{item.q}</h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{item.a}</p>
            </div>
          ))}
        </div>
      </SpringCard>
    </PageTransition>
  );
}
