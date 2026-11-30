import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import puppeteer from "puppeteer-core";
import {
  APPENDED_FIELDS,
  EXTRA_FIELDS,
  FREE_LINE,
  LEAD_FIELDS,
  SMS_CONSENT_TEXT,
  SMS_RATES_TEXT,
  TEAM_LINE,
  buildLeadPayload,
  canCapturePartial,
  captureAttribution,
  contactIssue,
  homeFromLookup,
  parseAddress,
  parseMailingAddress,
  requestIssue,
  validate,
} from "../src/lead.js";
import { contactPath, parseRoute } from "../src/route.js";
import { site } from "../site.config.js";

const base = (process.argv[2] || "http://127.0.0.1:4321/home-value").replace(/\/$/, "");
const outDir = path.resolve("docs/screenshots");
const shots = process.argv.includes("--no-shots") ? false : true;
const origin = new URL(base).origin;

function wireKeys({ phone = false, email = false } = {}) {
  return [
    ...LEAD_FIELDS.filter((key) => !APPENDED_FIELDS.includes(key)),
    "page_url",
    "referrer",
    "user_agent",
    "company_website",
    ...APPENDED_FIELDS,
    ...EXTRA_FIELDS,
  ].filter((key) => (key === "phone" ? phone : key === "email" ? email : true));
}

function checkLeadLogic() {
  assert.equal(validate("phone", "123"), "Please enter a valid phone number.");
  assert.equal(validate("phone", "(203) 555-0142"), null);
  assert.equal(validate("email", ""), null);
  assert.equal(validate("email", "not-an-email"), "Please enter a valid email, or leave it blank.");
  assert.equal(validate("email", "ada@example.com"), null);
  assert.equal(parseAddress("123 Main Street, Unit 4, Wilton, CT 06897").city, "Wilton");
  assert.deepEqual(parseMailingAddress("10 Oak Avenue, Ridgefield, CT"), {
    street: "10 Oak Avenue",
    city: "Ridgefield",
    state: "CT",
    zip: "",
  });
  assert.equal(parseMailingAddress("10 Oak Avenue, Ridgefield, Connecticut 06877").zip, "06877");
  assert.equal(parseMailingAddress("10 Oak Avenue, Ridgefield, CT 06877-1234").street, "10 Oak Avenue");
  assert.equal(parseMailingAddress("Just a street").city, "");
  assert.equal(requestIssue({ street: "", city: "", state: "", zip: "" })?.message, "Please enter the street, town, and state.");
  assert.equal(requestIssue({ street: "10 Oak Avenue", city: "Ridgefield", state: "CT", zip: "", notes: "" }), null);
  assert.equal(contactIssue({ phone: "", email: "" }, false)?.message, "Enter a phone number or an email. Just one is fine.");
  assert.equal(contactIssue({ phone: "(203) 555-0142", email: "" }, false), null);
  assert.equal(contactIssue({ phone: "", email: "ada@example.com" }, false), null);
  assert.equal(contactIssue({ phone: "555", email: "" }, false)?.field, "phone");
  assert.match(contactIssue({ phone: "", email: "ada@example.com" }, true)?.message ?? "", /leave the box unchecked/);
  assert.equal(canCapturePartial({ street: "10 Oak Avenue", city: "Ridgefield", state: "CT", phone: "" }), false);
  assert.equal(canCapturePartial({ street: "10 Oak Avenue", city: "Ridgefield", state: "CT", email: "ada@example.com" }), true);
  assert.equal(SMS_CONSENT_TEXT, "Yes, you can text me my analysis and updates. Reply STOP anytime.");
  assert.equal(SMS_RATES_TEXT, "Msg and data rates may apply.");
  assert.match(FREE_LINE, /no cost/i);
  assert.match(FREE_LINE, /no obligation/i);
  assert.equal(/no spam/i.test(`${SMS_CONSENT_TEXT} ${FREE_LINE} ${TEAM_LINE}`), false);

  assert.equal(homeFromLookup({ ok: true, service: "criterion-home-value-leads" }), null);
  assert.equal(homeFromLookup({ ok: true, found: false }), null);
  assert.equal(homeFromLookup({ ok: true, found: true, first_name: "ada@email.com", street: "" }), null);
  assert.equal(homeFromLookup({ ok: true, found: true, first_name: "ada@email.com", street: "1 Main" }).firstName, "");
  const home = homeFromLookup({
    ok: true,
    found: true,
    first_name: "Ada",
    street: "10 Oak Avenue",
    city: "Ridgefield",
    state: "ct",
    sketch: "https://example.com/sketch.jpg",
  });
  assert.equal(home.firstName, "Ada");
  assert.equal(home.state, "CT");
  assert.equal(home.sketch, "https://example.com/sketch.jpg");
  assert.equal(homeFromLookup({ ok: true, found: true, first_name: "Ada", street: "1 Main", city: "Town", state: "CT", sketch: "http://example.com/a.jpg" }).sketch, "");
  assert.equal(homeFromLookup({ ok: true, found: true, first_name: "Ada", street: "1 Main", sketch: "https://user@example.com/a.jpg" }).sketch, "");

  const mailer = parseRoute(
    "https://criterion-marketing.github.io/home-value/?src=mailer-expired&utm_medium=direct-mail&id=TEST",
    "/home-value/",
  );
  assert.equal(mailer.screen, "request");
  assert.equal(mailer.id, "TEST");
  assert.equal(mailer.code, "");
  assert.equal(mailer.params.get("src"), "mailer-expired");
  const card = parseRoute("https://criterion-marketing.github.io/home-value/v/x7k2q9", "/home-value/");
  assert.equal(card.screen, "request");
  assert.equal(card.code, "x7k2q9");
  const thanks = parseRoute("https://criterion-marketing.github.io/home-value/v/x7k2q9/thanks?id=1", "/home-value/");
  assert.equal(thanks.screen, "contact");
  assert.equal(thanks.code, "x7k2q9");
  assert.equal(thanks.id, "1");
  const bare = parseRoute("https://criterion-marketing.github.io/home-value/", "/home-value/");
  assert.equal(bare.screen, "request");
  assert.equal(bare.id, "");
  assert.equal(bare.code, "");
  assert.equal(contactPath("/home-value/", "x7k2q9"), "/home-value/v/x7k2q9/thanks");
  assert.equal(contactPath("/home-value/", ""), "/home-value/thanks");

  const utm = captureAttribution(mailer.params);
  const payload = buildLeadPayload(
    {
      name: "Ada",
      street: "10 Oak Avenue",
      city: "Ridgefield",
      state: "ct",
      zip: "",
      phone: "",
      email: "",
      notes: " Corner lot ",
    },
    false,
    utm,
    { id: "TEST", code: "", form_step: "request", submitted_at: "2026-01-01T00:00:00.000Z" },
  );
  assert.deepEqual(
    Object.keys(payload),
    [...LEAD_FIELDS, ...EXTRA_FIELDS].filter((key) => key !== "phone" && key !== "email"),
  );
  assert.equal(payload.address, "10 Oak Avenue, Ridgefield, CT");
  assert.equal("phone" in payload, false);
  assert.equal("email" in payload, false);
  const phoneOnly = buildLeadPayload(
    { street: "10 Oak Avenue", city: "Ridgefield", state: "CT", phone: "(203) 555-0142", email: "" },
    false,
    utm,
    { form_step: "contact", submitted_at: "2026-01-01T00:00:00.000Z" },
  );
  assert.equal(phoneOnly.phone, "(203) 555-0142");
  assert.equal("email" in phoneOnly, false);
  const emailOnly = buildLeadPayload(
    { street: "10 Oak Avenue", city: "Ridgefield", state: "CT", phone: "", email: "ada@example.com" },
    false,
    utm,
    { form_step: "contact", submitted_at: "2026-01-01T00:00:00.000Z" },
  );
  assert.equal(emailOnly.email, "ada@example.com");
  assert.equal("phone" in emailOnly, false);
  assert.equal(payload.sms_consent, false);
  assert.equal(payload.notes, "Corner lot");
  assert.equal(payload.src, "mailer-expired");
  assert.equal(payload.utm_medium, "direct-mail");
  assert.equal(payload.intent, null);
  assert.equal(payload.id, "TEST");
  assert.equal(payload.code, null);
  assert.equal(payload.form_step, "request");
  assert.equal(payload.submitted_at, "2026-01-01T00:00:00.000Z");
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function shot(page, name) {
  if (!shots) return;
  await sleep(250);
  await page.screenshot({ path: path.join(outDir, name), fullPage: true });
}

async function waitReady(page) {
  await page.waitForFunction(() => document.querySelector(".greet, .thanks-title"));
  await page.waitForFunction(() => {
    const img = document.querySelector(".sketch");
    return !img || (img.complete && img.naturalWidth > 0);
  });
  await page.evaluate(() => document.fonts.ready);
}

function assertNoPrivate(text, html) {
  assert.equal(/no spam/i.test(text), false);
  assert.equal(/won['’]t call/i.test(text), false);
  assert.equal(/unless you ask/i.test(text), false);
  assert.equal(/\bdaniel\b/i.test(text), false);
  assert.equal(/durantehomegroup/i.test(text), false);
  assert.equal(/stamford/i.test(text), false);
  assert.equal(/made with lovable/i.test(text), false);
  assert.equal(/897-5114/.test(html), false);
  assert.equal(/mailto:/i.test(html), false);
  assert.equal(/tel:/i.test(html), false);
}

checkLeadLogic();

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--hide-scrollbars", "--font-render-hinting=none"],
});
const page = await browser.newPage();
const posts = [];
const lookups = [];
let lookupBody = { ok: true, service: "criterion-home-value-leads" };
let lookupDelay = 0;
let failNext = false;
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(String(error)));
await page.setRequestInterception(true);
page.on("request", async (request) => {
  const url = request.url();
  if (!url.startsWith(site.leadEndpoint)) {
    await request.continue();
    return;
  }
  const headers = {
    "access-control-allow-origin": origin,
    "access-control-allow-headers": "content-type",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "content-type": "application/json",
  };
  if (request.method() === "OPTIONS") {
    await request.respond({ status: 204, headers });
    return;
  }
  if (request.method() === "GET") {
    lookups.push(url);
    if (lookupDelay) await new Promise((resolve) => setTimeout(resolve, lookupDelay));
    await request.respond({ status: 200, headers, body: JSON.stringify(lookupBody) });
    return;
  }
  let body = request.postData();
  if (!body && request.hasPostData()) body = await request.fetchPostData();
  posts.push({
    method: request.method(),
    headers: request.headers(),
    body,
  });
  if (failNext) {
    failNext = false;
    await request.respond({ status: 500, headers, body: "" });
    return;
  }
  await request.respond({ status: 200, headers, body: JSON.stringify({ ok: true }) });
});

await mkdir(outDir, { recursive: true });
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

await page.goto(`${base}/`, { waitUntil: "networkidle0" });
await waitReady(page);
assert.equal(await page.$eval(".greet", (node) => node.textContent), "Hi there,");
assert.equal(await page.$("#address") !== null, true);
assert.equal(await page.$(".street"), null);
assert.equal(lookups.length, 0, "a bare URL does not look up a home");
const bareText = await page.evaluate(() => document.body.innerText);
const bareHtml = await page.content();
assertNoPrivate(bareText, bareHtml);
assert.match(bareText, /Is this your home\? Get your free market analysis\./);
assert.match(bareText, /It's free\. No cost, no obligation\./);
assert.match(bareText, /Get my free valuation/);
assert.match(bareText, /Want to tell us more\?/);
assert.match(bareText, /Optional/);
assert.match(bareText, /Something's wrong\?/);
assert.match(bareText, /Equal Housing Opportunity/);
assert.match(bareText, /Criterion Real Estate LLC, licensed in CT & NY/);
assert.equal(await page.title(), "What's My Home Worth? | Criterion Real Estate");
const logoOk = await page.$eval(".logo", (img) => img.complete && img.naturalWidth === 1200);
assert.equal(logoOk, true);
const inputSize = await page.$eval("#address", (node) => parseFloat(getComputedStyle(node).fontSize));
assert.ok(inputSize >= 16, "inputs stay at least 16px so iOS does not zoom");
await shot(page, "generic-mobile.png");

const beforeEmpty = posts.length;
await page.click("#request-btn");
await sleep(200);
assert.equal(posts.length, beforeEmpty, "an empty generic page does not post");
assert.match(await page.$eval("#form-error", (node) => node.textContent), /street, town, and state/);

await page.type("#address", "10 Oak Avenue, Ridgefield, CT");
await page.type("#notes", "Corner lot");
failNext = true;
await page.click("#request-btn");
await page.waitForFunction(() => document.getElementById("form-error")?.textContent?.includes("couldn't send"));
assert.equal(await page.$(".thanks-title"), null);
await page.click("#request-btn");
await page.waitForSelector(".thanks-title");
assert.match(page.url(), /\/thanks/);
assert.equal(await page.$eval(".thanks-title", (node) => node.textContent), "Thanks.");
assert.equal(await page.$eval(".team", (node) => node.textContent), TEAM_LINE);
const steps = await page.$$eval(".step-label", (nodes) => nodes.map((node) => node.textContent));
assert.deepEqual(steps, ["Received", "Preparing your analysis", "Delivered"]);
assert.equal(await page.$eval("#sms", (node) => node.checked), false);
assert.equal(await page.$eval(".consent-text", (node) => node.textContent), SMS_CONSENT_TEXT);
assert.equal(await page.$eval("#sms-rates", (node) => node.textContent), SMS_RATES_TEXT);
const contactText = await page.evaluate(() => document.body.innerText);
assertNoPrivate(contactText, await page.content());
assert.match(contactText, /Where should we send your free analysis\?/);
assert.match(contactText, /Just one is fine\./);
await shot(page, "contact-mobile.png");

const requestPost = JSON.parse(posts.at(-1).body);
assert.match(posts.at(-1).headers["content-type"], /^text\/plain/);
assert.deepEqual(Object.keys(requestPost), wireKeys());
assert.equal(requestPost.form_step, "request");
assert.equal(requestPost.address, "10 Oak Avenue, Ridgefield, CT");
assert.equal(requestPost.street, "10 Oak Avenue");
assert.equal(requestPost.city, "Ridgefield");
assert.equal(requestPost.state, "CT");
assert.equal(requestPost.zip, null);
assert.equal("phone" in requestPost, false);
assert.equal("email" in requestPost, false);
assert.equal(requestPost.sms_consent, false);
assert.equal(requestPost.notes, "Corner lot");
assert.equal(requestPost.name, null);
assert.equal(requestPost.src, null);
assert.equal(requestPost.id, null);
assert.equal(requestPost.code, null);
assert.equal(requestPost.intent, null);
assert.equal(requestPost.company_website, "");
assert.match(requestPost.submitted_at, /^\d{4}-\d{2}-\d{2}T/);

await page.click("#contact-btn");
await sleep(150);
assert.match(await page.$eval("#form-error", (node) => node.textContent), /Just one is fine/);
const beforeContact = posts.length;
await page.type("#email", "not-an-email");
await page.click("#contact-btn");
assert.match(await page.$eval("#form-error", (node) => node.textContent), /valid email/);
assert.equal(posts.length, beforeContact);
await page.$eval("#email", (node) => {
  node.value = "";
});
await page.type("#phone", "(203) 555-0142");
await page.click("#sms");
assert.equal(await page.$eval("#sms", (node) => node.checked), true);
await page.click("#contact-btn");
await page.waitForSelector(".sent");
const contactPost = JSON.parse(posts.at(-1).body);
assert.equal(contactPost.form_step, "contact");
assert.equal(contactPost.phone, "(203) 555-0142");
assert.equal("email" in contactPost, false);
assert.deepEqual(Object.keys(contactPost), wireKeys({ phone: true }));
assert.equal(contactPost.sms_consent, true);
assert.equal(contactPost.address, "10 Oak Avenue, Ridgefield, CT");
assert.equal(contactPost.notes, "Corner lot");
assert.match(await page.$eval(".sent", (node) => node.textContent), /No cost, no obligation/);
await shot(page, "contact-sent-mobile.png");

await page.goto(`${base}/?src=mailer-expired&utm_medium=direct-mail&id=TEST`, { waitUntil: "networkidle0" });
await waitReady(page);
assert.equal(await page.$eval(".greet", (node) => node.textContent), "Hi there,");
assert.equal(lookups.at(-1).includes("action=lookup"), true);
assert.equal(lookups.at(-1).includes("id=TEST"), true);
assertNoPrivate(await page.evaluate(() => document.body.innerText), await page.content());
await shot(page, "mailer-expired-mobile.png");
await page.type("#address", "9 Pine Road, Norwalk, CT 06850");
await page.click("#request-btn");
await page.waitForSelector(".thanks-title");
const mailerPost = JSON.parse(posts.at(-1).body);
assert.equal(mailerPost.src, "mailer-expired");
assert.equal(mailerPost.utm_medium, "direct-mail");
assert.equal(mailerPost.id, "TEST");
assert.equal(mailerPost.code, null);
assert.equal(mailerPost.form_step, "request");
assert.equal(mailerPost.address, "9 Pine Road, Norwalk, CT 06850");
assert.equal(mailerPost.zip, "06850");
const beforeLeave = posts.length;
await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: false })));
await sleep(200);
assert.equal(posts.length, beforeLeave, "page 2 without a phone or email does not post again");
await page.type("#email", "ada@example.com");
await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: false })));
await sleep(300);
assert.equal(posts.length, beforeLeave + 1, "leaving after an email posts the contact lead");
const beacon = JSON.parse(posts.at(-1).body);
assert.equal(beacon.form_step, "contact");
assert.equal(beacon.email, "ada@example.com");
assert.equal("phone" in beacon, false);
assert.equal(beacon.sms_consent, false);
assert.equal(beacon.id, "TEST");
assert.equal(await page.$eval("#sms", (node) => node.checked), false);

lookupBody = {
  ok: true,
  found: true,
  first_name: "Ada",
  street: "10 Oak Avenue",
  city: "Ridgefield",
  state: "CT",
};
await page.goto(`${base}/v/x7k2q9`, { waitUntil: "networkidle0" });
await waitReady(page);
assert.equal(await page.$eval(".greet", (node) => node.textContent), "Hi Ada,");
assert.equal(await page.$eval(".street", (node) => node.textContent), "10 Oak Avenue");
assert.equal(await page.$eval(".town", (node) => node.textContent), "Ridgefield, CT");
assert.equal(await page.$("#address"), null);
assert.equal(new URL(lookups.at(-1)).searchParams.get("code"), "x7k2q9");
const cardText = await page.evaluate(() => document.body.innerText);
assertNoPrivate(cardText, await page.content());
assert.match(cardText, /free market analysis/);
await shot(page, "card-personalized-mobile.png");
await page.click(".wrong");
await page.waitForSelector("#street");
assert.equal(await page.$eval("#street", (node) => node.value), "10 Oak Avenue");
await page.click("#city", { clickCount: 3 });
await page.keyboard.press("Backspace");
await page.type("#city", "Wilton");
await page.click("#request-btn");
await page.waitForSelector(".thanks-title");
assert.match(page.url(), /\/v\/x7k2q9\/thanks$/);
assert.equal(await page.$eval(".thanks-title", (node) => node.textContent), "Thanks, Ada.");
const cardPost = JSON.parse(posts.at(-1).body);
assert.equal(cardPost.code, "x7k2q9");
assert.equal(cardPost.id, null);
assert.equal(cardPost.name, "Ada");
assert.equal(cardPost.city, "Wilton");
assert.equal(cardPost.form_step, "request");
assert.equal("phone" in cardPost, false);
assert.equal("email" in cardPost, false);
assert.equal(cardPost.sms_consent, false);
await page.type("#email", "ada@example.com");
await page.click("#contact-btn");
await page.waitForSelector(".sent");
const cardContact = JSON.parse(posts.at(-1).body);
assert.equal(cardContact.form_step, "contact");
assert.equal(cardContact.email, "ada@example.com");
assert.equal("phone" in cardContact, false);
assert.equal(cardContact.sms_consent, false);
assert.equal(cardContact.code, "x7k2q9");
assert.equal(cardContact.name, "Ada");

lookupBody = { ok: true, found: false };
await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
await page.goto(`${base}/?name=Ada%20Lovelace&address=10%20Oak%20Avenue%2C%20Ridgefield%2C%20CT%2006877`, { waitUntil: "networkidle0" });
await waitReady(page);
assert.equal(await page.$eval(".greet", (node) => node.textContent), "Hi Ada,");
assert.equal(await page.$eval(".street", (node) => node.textContent), "10 Oak Avenue");
await shot(page, "prefill-desktop.png");
await page.click("#request-btn");
await page.waitForSelector(".thanks-title");
const prefill = JSON.parse(posts.at(-1).body);
assert.equal(prefill.name, "Ada Lovelace");
assert.equal(prefill.zip, "06877");
assert.equal(prefill.form_step, "request");

lookupDelay = 2500;
lookupBody = {
  ok: true,
  found: true,
  first_name: "Ada",
  street: "10 Oak Avenue",
  city: "Ridgefield",
  state: "CT",
};
const started = Date.now();
await page.goto(`${base}/?src=mailer-expired&utm_medium=direct-mail&id=DELAY`, { waitUntil: "domcontentloaded" });
await page.waitForSelector("#request-btn");
const earlyMs = Date.now() - started;
const early = await page.evaluate(() => ({
  greet: document.querySelector(".greet")?.textContent || "",
  label: document.querySelector("#request-btn")?.textContent || "",
  disabled: document.querySelector("#request-btn")?.disabled,
  address: Boolean(document.querySelector("#address")),
}));
assert.equal(early.greet, "Hi there,");
assert.equal(early.label, "Get my free valuation");
assert.equal(early.disabled, false);
assert.equal(early.address, true);
assert.ok(earlyMs < 2000, `form should be usable before lookup returns, took ${earlyMs}ms`);
await page.$eval("#address", (node) => {
  node.value = "1 Typed Lane, Wilton, CT";
});
await page.waitForFunction(() => document.querySelector(".greet")?.textContent === "Hi Ada,");
assert.equal(await page.$eval("#address", (node) => node.value), "1 Typed Lane, Wilton, CT");
assert.equal(await page.$(".street"), null, "a typed address is not replaced by the lookup");
assert.equal(await page.$eval("#request-btn", (node) => node.disabled), false);
lookupDelay = 0;

assert.equal(pageErrors.length, 0, pageErrors.join("\n"));
await browser.close();
console.log(`ok: ${posts.length} lead posts, ${lookups.length} lookups, screenshots in ${outDir}`);
