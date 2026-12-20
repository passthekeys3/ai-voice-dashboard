# Marketplace and partner listings: how to get listed

Researched 2026-12-19 from each program's own public pages (linked). Nothing here has been
submitted. Where a program's pages don't say something, this guide says "not stated" rather than
guessing. Replace anything in `[brackets]`.

Rules for every submission:

- Say only what the product does today. No customer counts, call volumes, ratings or testimonials
  until they are real.
- Never imply a partnership, certification or endorsement that doesn't exist. HighLevel's
  guidelines explicitly reject this, and Retell and Vapi will care too.
- Do not buy reviews or seed your own.

## Recommended order

| # | Listing | Effort | Why this order |
|---|---------|--------|----------------|
| 1 | G2 free profile (may also cover Capterra, GetApp, Software Advice) | ~30 min | Free, fast, starts review collection |
| 2 | Vapi partner application | ~15 min | One short form |
| 3 | Retell App Partner application | ~15 min | Short form; the integration already exists |
| 4 | HighLevel Marketplace | Days | Biggest audience of agencies, but the most work and a few gaps to close first |
| 5 | Optional directories | ~1 hr total | Low-cost discovery; skip any that charge unless you decide it's worth it |

## One-paragraph description (reuse everywhere)

BuildVoiceAI is a white-label platform for agencies that deliver AI voice agents to clients. It
works with Retell, Vapi, Bland and ElevenLabs, so an agency can mix providers in one dashboard.
Agencies build agents from a plain-English description, test them with simulated callers, run
post-call workflows (CRM updates, Calendly and Google Calendar bookings, Slack and SMS
notifications), and give each client a branded portal on the agency's own domain, with optional
Stripe client billing. Plans start at $67/month, with a 7-day free trial and no credit card
required. https://buildvoiceai.com

---

## 1. G2 (and Capterra / GetApp / Software Advice)

- Apply: https://sell.g2.com/create-free-profile (claiming a profile is free; G2 says it reviews
  claim requests in 1-3 business days).
- Rules (G2 research FAQ, https://research.g2.com/methodology/research-faq): B2B products only;
  duplicates rejected; the profile name must match the product name with no marketing words, so
  use **BuildVoiceAI**; each category has required features and G2 checks them. Pick the category
  the product fully fits (look for voice AI / AI agents) rather than the most popular one.
- You'll be asked to verify you work for the company: use a buildvoiceai.com email.
- Capterra, GetApp and Software Advice: third-party sources report that G2 now runs the vendor
  side for all four and that one listing appears across them. That was not confirmed on an
  official page, so when you create the G2 profile, check whether it offers the other three, and
  check Capterra's vendor page for the current process.
- One source reports free Capterra profiles don't link to your website. Don't count on these for
  SEO; count on them for discovery and reviews.
- Free plan: basic profile and basic review collection. Sources disagree on how many admin users
  it includes (2 vs 3), so check the current plan terms.
- Fields: product name BuildVoiceAI; website https://buildvoiceai.com; description from the
  paragraph above (first two sentences for the short version); free trial link
  https://buildvoiceai.com/signup.

## 2. Vapi: partner directory

Source: https://vapi.ai/partnerships and https://vapi.ai/partnerships/directory

- Program: "Vapi Solutions Partner Program" with two tracks: **Solution Partners** (agencies and
  consultancies that build for customers) and **Technology Partners** (platforms and tools that
  extend Vapi). BuildVoiceAI fits Technology Partner by the page's wording, but the page doesn't
  say which track a dashboard should pick. Say you're a platform and ask.
- Apply: the directory page links to an Airtable form
  (https://airtable.com/appIiKzv30xnGzxdi/pagxMcqfn8Zc6oD7N/form). The "Apply now" buttons on the
  partnerships page may go to the same place; I couldn't confirm their destination.
- Requirements, fees, review process and timeline: not stated. The form asks you to describe your
  business, your team and how you'd like to partner.
- Benefits listed: a partner manager and Slack channel, enablement, co-selling "on qualified
  deals", and joint-launch marketing support. The pages don't say whether a Technology Partner
  also gets a docs integration page.
- For reference, ChatDash has a page at https://docs.vapi.ai/providers/chat-dash (intro, key
  benefits, a four-step "how it works", a tutorial video, a support email). Vapi doesn't say how
  those pages get added. Ask whether they'd host a similar page for you.

Draft form answers:

- Business: the one-paragraph description above.
- Team: [number] people. [One or two sentences on background.]
- Partnership goals: "Be discoverable to agencies already building on Vapi, and co-promote a
  white-label client portal and post-call workflow layer that works with their Vapi agents."
- Integration summary: agents and calls sync with the Vapi API using the customer's own API key;
  call events arrive through Vapi's webhook with signature verification; the agency's clients
  never see BuildVoiceAI branding.

## 3. Retell: App Partner Program

Source: https://www.retellai.com/app-partner

- Program: **App Partner Program** ("Build the tools Retell developers reach for"), for software
  companies using Retell. Listing is in the App Partner Directory. A close existing listing is
  ChatDash, under the category "Whitelabel Service", so that's the category to ask for.
- Not the same as: Solution Partner (agencies building for clients), Forge (a paid-per-post
  creator program) or the Affiliate Program. Retell's older docs URL for partners now redirects
  to the Solution Partner page, so don't use it.
- Apply: https://partners.retellai.com/join (labelled "Apply to become an App Partner"). The same
  link sits behind the other programs' buttons, so make sure the form says App Partner.
- Submit: your app, its category, and how it works with Retell. Retell's steps are build the
  integration, apply, "the Retell team reviews the integration and your listing details", then
  publication in the directory.
- Eligibility, fees, timeline and specific benefits: not stated.

Draft submission:

> **App:** BuildVoiceAI (https://buildvoiceai.com)
> **Category:** Whitelabel Service
> **How it works with Retell:** Agencies paste their own Retell API key. BuildVoiceAI syncs their
> Retell agents and calls into a branded client dashboard on the agency's domain, shows
> transcripts, summaries and cost per call, and runs post-call workflows (CRM updates, calendar
> bookings, notifications). Agents can also be created from a plain-English description. Works
> alongside Vapi, Bland and ElevenLabs.

## 4. HighLevel (GoHighLevel) Marketplace

Sources: App review guidelines
(https://marketplace.gohighlevel.com/docs/oauth/AppReviewGuidelines), plus the marketplace
getting-started, preflight-checks and app-pricing articles on help.gohighlevel.com.

### How listing works

- Sign up for a developer account at https://marketplace.gohighlevel.com. A HighLevel agency
  admin without a developer account is provisioned automatically (password, accept terms,
  emailed code). Which HighLevel plan is required: not stated.
- My Apps > Create App. Fields named in their article: App Name, Search Keywords (up to 200
  characters), App Type (Public or Private), Distribution Type (Agency or Sub-Account). You also
  add scopes, generate a Client ID and Secret, and set the OAuth redirect URL.
- Choose Standard or White-Label at creation. Standard apps appear in the Marketplace and may
  name HighLevel factually; HighLevel logos and marks still need authorization. White-label apps
  must not mention HighLevel anywhere (listing, screenshots, video, OAuth screens, docs, your
  website). BuildVoiceAI is a standard listing.
- Private apps are capped at 5 unique agency installs; beyond that you must publish as Public or
  request a security review.
- An AI preflight scan checks name, tagline, description, logo and preview images before you
  submit. It doesn't replace review or guarantee approval.
- Asset sizes and counts, and the review timeline: not stated.

### Pricing and money

- Paid apps are supported (free, subscription, one-time, freemium; free trials of 1-90 days).
  HighLevel takes no commission and pays out monthly on the 15th through Tipalti.
- Payment can be collected inside HighLevel (recommended) or on an external payment page. With
  an external page, agencies **cannot resell** the app, and switching later means deleting and
  recreating the app.
- BuildVoiceAI bills through Stripe on its own site, which is the "external" case. The simplest
  fit is to list the HighLevel connector as free and disclose that a BuildVoiceAI account is
  required (the guidelines require disclosing extra costs and external accounts). Confirm that
  with HighLevel support before you build the listing around it.

### Review requirements that apply to us

1. Description says what it does, who it's for, extra costs, external accounts and setup. No
   unsupported performance claims, no false partnership claims.
2. Avoid HighLevel-internal terms in public copy: say "business account" or "client account"
   rather than "sub-account" or "location", and don't use "agency" for your customers.
3. Installation completes without errors and works as described in the listing and demo.
4. OAuth redirect URL is HTTPS, on a verified domain, stable and production-ready.
5. Request the minimum scopes and be able to justify each one.
6. No secrets in client-side code; HTTPS with valid TLS; no customer data in logs.
7. A direct support channel (email or phone), with a first response within 24 hours, from you,
   not a redirect to someone else's support.
8. A clear disconnect option, and it should trigger HighLevel's Uninstall API where applicable;
   explain what access is removed and whether synced data is kept.
9. A Loom demo is the final submission step: installation, setup, main flows, third-party
   authorization, errors and disconnect. Data-sync apps must also show what is synced, source and
   destination, duplicate prevention and latency.

### Integration gaps (status)

**Closed in code (branch `custom-kpis`, needs merging and deploying):**

- **Scopes trimmed from about 20 to 8**, each tied to an API call the code makes
  (`src/lib/integrations/ghl/scopes.ts`):

  | Scope | Used for |
  | --- | --- |
  | `contacts.readonly`, `contacts.write` | find/create/update contacts, tags, custom fields, notes, add to workflow |
  | `calendars.readonly` | list calendars, free slots |
  | `calendars/events.readonly`, `calendars/events.write` | read, book, update and cancel appointments |
  | `opportunities.readonly`, `opportunities.write` | list pipelines, find/create/update opportunities |
  | `oauth.write` | call "Uninstall Application" when an agency disconnects |

  Dropped as unused: all `conversations*`, `workflows.readonly`, `locations*` (including custom
  values, custom fields and tags), `users.readonly`, `calendars.write`. **The same eight must be
  enabled on the Marketplace app under Advanced Settings > Auth** (scopes can only be edited while
  the app is a draft). If the app is configured differently, set the `GHL_SCOPES` env var
  (space or comma separated) to match instead of changing code.
- **Uninstall from HighLevel.** The platform webhook now handles the `UNINSTALL` event and clears
  the stored tokens for that location. Subscribe to the Uninstall event under Advanced Settings >
  Webhooks and point the webhook URL at `/api/ghl/platform-webhook`.
- **Disconnect calls HighLevel.** Disconnecting in BuildVoiceAI (agency or client level) calls
  `DELETE /marketplace/app/{appId}/installations` first, then removes the stored connection, and
  skips the call if another client still uses the same location. The app id comes from
  `GHL_CLIENT_ID` (the part before the first `-`); set `GHL_APP_ID` to override.
- **Signing key rotation.** HighLevel switches to a new webhook signing key on 2026-12-21 at
  07:30 UTC. The handler now looks keys up by `X-GHL-Signature-Kid` and also carries both
  published keys, so webhooks keep verifying before and after the switch.
- **Bug fixed along the way:** the platform webhook's lookups for "which agency/client owns this
  location" used a jsonb comparison that Postgres rejects, so they never matched. They now compare
  as text.

**Still open (yours):**

- **Support address.** Publish one that is monitored, with a 24-hour first-response target. The
  app currently shows `hello@buildvoiceai.com` on the legal pages and defaults feedback email to
  `support@buildvoiceai.com`; pick one and make sure someone reads it.
- **Redirect URL.** Confirm the `GHL_REDIRECT_URI` value in Vercel is
  `https://<production domain>/api/auth/crm/callback` (HTTPS, no preview or localhost URL) and
  that the same URL is registered on the Marketplace app.
- **Not verifiable without a real HighLevel app:** the uninstall call's `Version` header
  (`2021-07-28` is used, HighLevel's docs page was ambiguous) and whether a Location token with
  `oauth.write` is accepted. Test one real connect and disconnect on a HighLevel test account
  before recording the Loom demo.

### Draft listing copy

> **Name:** BuildVoiceAI
> **Tagline:** Send AI voice agent call results into your CRM
> **Description:** BuildVoiceAI runs AI voice agents (Retell, Vapi, Bland, ElevenLabs) and sends
> each call's transcript, summary and outcome into your business account. Create or update
> contacts, log call notes and trigger follow-ups after every call, and start outbound calls
> from a workflow. **Requires** a BuildVoiceAI account (paid plans from $67/month after a 7-day
> free trial, no card needed) and an account with at least one supported voice provider.
> **Setup:** connect from Settings > Integrations in BuildVoiceAI, then choose which agents and
> calls to sync. **Disclaimer:** not affiliated with or endorsed by HighLevel.

Before submitting, verify every capability in that copy against the working integration and
cut anything that doesn't hold.

## 5. Optional directories

All claims below come from search results and newsletters, so check each site before relying on
it.

- AlternativeTo and SaaSHub: general software directories with free submissions.
- Slashdot and SourceForge: have voice AI category pages; vendor listings appear to be claimable.
- aiagentsdirectory.com: free agency/product listing with a paid featured upgrade.
- AI Agents List (aiagentslist.com): reported one-time $29 fee for a permanent listing. Skip
  unless you decide it's worth it.
- Product Hunt: a launch, not a listing. Worth doing once you have a few real customers to
  comment.

## After any listing goes live

Add real proof the moment you have it: a named case study, a quote you have written permission to
use, a published integration page. Reviewers and prospects look for it, and it's the biggest gap
against ChatDash today.
