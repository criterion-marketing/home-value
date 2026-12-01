# What's My Home Worth?

Static lead page for Criterion Real Estate LLC, licensed in Connecticut and New York. A postcard opens a personalized page when the Apps Script lookup recognizes the mailer `id` or the `/v/{code}` card. Otherwise the page says “Hi there,” and asks for the address. Tapping “Get my free valuation” posts one row, and sending a phone or email on the next page posts a second row, both to the **Web Submissions** tab of the *Criterion Home Value Leads* sheet. There is no account system, no analytics, and no tracker. Owner names and addresses are not stored in this repo.

## Run locally

```bash
npm install
npm run dev
```

The dev server listens on [http://127.0.0.1:4321/home-value/](http://127.0.0.1:4321/home-value/).

Production output:

```bash
npm run build
npm run preview
```

`npm run build` writes `dist/`. The Vite `base` is `/home-value/`, so asset URLs resolve on GitHub Pages at `https://criterion-marketing.github.io/home-value/`.

## Configure the page URL and lead endpoint

All public settings live in [`site.config.js`](site.config.js):

| Setting | Purpose |
| --- | --- |
| `pageUrl` | Canonical URL, `og:url`, and the absolute share-image URL. Set this to the deployed page, with a trailing slash, then rebuild. |
| `leadEndpoint` | The Apps Script web app `/exec` URL (access "Anyone"). POST appends a lead. GET `?action=lookup` reads one home. |

The form sends one `POST` with `Content-Type: text/plain` and a JSON body, so browsers send no CORS preflight. The script returns `{"ok":true}`. If the response can't be read, the page retries once with `mode: "no-cors"`, and the script drops repeats within 2 minutes.

The body carries these fields, in this order:

`name`, `address`, `phone` (omitted when blank), `email` (omitted when blank), `timeline`, `notes`, `sms_consent`, `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `src`, `page_url`, `referrer`, `user_agent`, `company_website` (hidden spam trap; must be empty), `intent`, `reason`, `owner_estimate`, `agent_priority`, `street`, `city`, `state`, `zip`, `id`, `code`, `submitted_at`, `form_step`

`address` is the full line, `street, city, ST ZIP`, so existing columns keep working. `street`, `city`, `state`, and `zip` stay after the quiz keys. `id`, `code`, `submitted_at`, and `form_step` are last so a script that writes values by position does not shift the existing columns.

`utm_*` and `src` are copied from the page URL (`?src=mailer-expired`, `?src=mailer-canceled`, `?src=paul-mailer`, and the other `src` values), each trimmed to 200 characters, and sent as null when absent. `id` is the mailer MLS number. `code` is the `/v/{code}` card code. `form_step` is `request` for the first button and `contact` for the phone-or-email button. `sms_consent` is the text opt-in (`true` = yes, `false` = no) and the checkbox starts unchecked. `?name=` and `?address=` still prefill the page when the lookup does not know the home. The quiz keys are still sent, as null, so the existing columns do not shift.

Do not rename or reorder the existing sheet columns. A scheduled routine reads the Web Submissions tab. On the request, these keys follow `company_website`, in order: `intent`, `reason`, `owner_estimate`, `agent_priority`, `street`, `city`, `state`, `zip`, `id`, `code`, `submitted_at`, `form_step`. On the sheet, append matching columns after the last existing column. The new page leaves the quiz answers null.

| Field | Values |
| --- | --- |
| `intent` | `Sell`, `Buy`, `Both`, `Just curious`, or null |
| `reason` | `Downsizing`, `Need more space`, `Job or family move`, `Cashing out equity`, `Relocating`, `Other`, or null |
| `timeline` | `0-3 months`, `3-6 months`, `6-12 months`, `12+ months`, `Not sure`, or null. This column already exists. `Just curious` is no longer a timeline; it is an `intent`. |
| `owner_estimate` | Whole-dollar number (commas and a leading `$` are accepted in the form), or null |
| `agent_priority` | `Honest pricing`, `Marketing reach`, `Local expertise`, `Communication`, `Low pressure`, `Other`, or null |
| `street` | Street address, or null |
| `city` | City or town, or null |
| `state` | Two-letter state, or null |
| `zip` | Five-digit ZIP, or ZIP+4, or null |
| `notes` | Free text, or null. This column already exists. |

### Apps Script change outside this repo

Lookup and the four trailing columns (`id`, `code`, `submitted_at`, `form_step`) are deployed by editing the existing web app. The exact functions and the click-by-click deploy steps are in [`docs/apps-script-home-lookup.gs`](docs/apps-script-home-lookup.gs). Deploy a new version of the same web app. Do not create a second `/exec` URL.

The page calls `GET ?action=lookup&id=&code=`. A hit returns `found: true` plus `first_name`, `street`, `city`, `state`, and an optional https `sketch`. Anything else, including today's health check `{"ok":true,"service":"criterion-home-value-leads"}`, shows the generic page. The lookup must not return an email address.

Page 1 posts even when phone and email are blank (`form_step` `request`). Those blank fields are left out of the JSON, not sent as `""`. Page 2 posts again when the visitor gives a phone or an email (`form_step` `contact`): a phone-only row has no `email` key, and an email-only row has no `phone` key. The script's `validate_` must accept that. A blank `phone: ""` is what it currently rejects as `phone_invalid`. Replace `validate_` with the function in [`docs/apps-script-home-lookup.gs`](docs/apps-script-home-lookup.gs) before the next deploy: `form_step` `contact` is valid with a phone, an email, or both, and a missing phone is not `phone_invalid` when the email is valid.

The form is drawn immediately. The Apps Script lookup starts from a small script in `<head>` and fills in the greeting when it returns. A previous lookup for that id or code is reused for seven days. The button is not held until the lookup finishes.

If a visitor enters a phone or email on page 2 and then leaves before tapping send, the page sends that contact payload once with `navigator.sendBeacon` (falling back to `fetch` keepalive). The script's existing two-minute repeat drop still applies.

## Deploy

### GitHub Pages

1. Set `pageUrl` in `site.config.js` to the Pages URL (for example `https://<user>.github.io/<repo>/`) and rebuild.
2. In the repo settings, open Pages and set the source to **GitHub Actions**.
3. Push to `main`. [`.github/workflows/pages.yml`](.github/workflows/pages.yml) builds `dist/` and deploys it.

To publish by hand, run `npm run build` and upload the contents of `dist/`. Keep `dist/.nojekyll` so Pages serves every file.

### Netlify

- Build command: `npm run build`
- Publish directory: `dist`
- Set `pageUrl` to the Netlify site URL before building.

### Vercel

- Framework preset: Vite
- Build command: `npm run build`
- Output directory: `dist`
- Set `pageUrl` to the Vercel URL before building.

No environment variables are required. The page holds no secrets; the endpoint can only append rows.

## What's on the page

Mobile first, one column. The header is the Criterion wordmark. The footer is the Equal Housing Opportunity mark and “Criterion Real Estate LLC, licensed in CT & NY”. This page does not show an office phone number or an email address.

Page 1 shows a pencil sketch (the home's sketch when lookup provides an https URL, otherwise `house-sketch.jpg`), “Hi {FirstName},” or “Hi there,”, the street with town and state under it, “Is this your home? Get your free market analysis. It's free. No cost, no obligation.”, the navy “Get my free valuation” button, an optional note, and “Something's wrong?”. A known home can be corrected from that link. An unknown home gets one address field.

Page 2 is “Thanks, {FirstName}.” with Received / Preparing your analysis / Delivered, then a phone or an email (“Just one is fine.”). The text opt-in is unchecked: “Yes, you can text me my analysis and updates. Reply STOP anytime.” with “Msg and data rates may apply.” Checking it requires a phone number.

Postcard links stay on this host. `/?src=mailer-expired&utm_medium=direct-mail&id=` and `?src=mailer-canceled` keep working, and so do the `/m/{n}` redirects. `/v/{code}` and `/thanks` are served by the built `404.html` copy of the page, because GitHub Pages has no rewrite rules. `/buyer-guide/`, `/daily/`, `/r/`, `/s/`, and `/buttons/` are unchanged.

## Business card

`/card/` is the permanent page for Daniel Durante's business card (`https://criterion-marketing.github.io/home-value/card/`). The QR code points there, so the path stays put. It reuses the one-question form (progress bar, choice buttons, step transition) and posts to the same Apps Script endpoint. `src` is always `Business Card QR`. The visitor's intent and answers are written into `notes`, and repeated in `card_intent` and `card_answers` after `form_step`, so the existing home-value and buyer-guide columns do not move. Selling uses the same timeline and reason choices, and the same address fields, as the home-value lead. The web app requires `address`, so the other paths send the intent there (with the area, when there is one) instead of a street.
