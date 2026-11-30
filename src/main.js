import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import "@fontsource/inter/latin-ext-400.css";
import "@fontsource/inter/latin-ext-500.css";
import "@fontsource/inter/latin-ext-600.css";
import "@fontsource/inter/latin-ext-700.css";
import "./styles.css";
import { site } from "../site.config.js";
import {
  FREE_LINE,
  OFFER_LINE,
  SMS_CONSENT_TEXT,
  SMS_RATES_TEXT,
  TEAM_LINE,
  buildLeadPayload,
  canCapturePartial,
  captureAttribution,
  cleanFirstName,
  contactIssue,
  homeAddressIssue,
  homeFromLookup,
  parseMailingAddress,
  requestIssue,
} from "./lead.js";
import { contactPath, parseRoute } from "./route.js";

const emptyFields = () => ({
  intent: "",
  reason: "",
  timeline: "",
  owner_estimate: "",
  agent_priority: "",
  notes: "",
  street: "",
  city: "",
  state: "",
  zip: "",
  address: "",
  name: "",
  phone: "",
  email: "",
});

const state = {
  fields: emptyFields(),
  firstName: "",
  known: false,
  editing: false,
  sketch: "",
  sms: false,
  utm: captureAttribution(new URLSearchParams()),
  id: "",
  code: "",
  screen: "request",
  sending: false,
  requestPosted: false,
  requestKey: "",
  contactPosted: false,
  beaconSent: false,
};

function el(tag, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

function genericSketch() {
  return `${import.meta.env.BASE_URL}house-sketch.jpg`;
}

function townLine(fields) {
  const city = String(fields.city ?? "").trim();
  const region = String(fields.state ?? "").trim();
  return [city, region].filter(Boolean).join(", ");
}

function requestFingerprint() {
  return [state.fields.street, state.fields.city, state.fields.state, state.fields.zip, state.fields.notes]
    .map((part) => String(part ?? "").trim())
    .join("|");
}

function applyAddressLine(value) {
  state.fields.address = value;
  const parsed = parseMailingAddress(value);
  if (!homeAddressIssue(parsed)) {
    state.fields.street = parsed.street;
    state.fields.city = parsed.city;
    state.fields.state = parsed.state;
    state.fields.zip = parsed.zip;
    return;
  }
  state.fields.street = "";
  state.fields.city = "";
  state.fields.state = "";
  state.fields.zip = "";
}

function syncFromDom() {
  const address = document.getElementById("address");
  const street = document.getElementById("street");
  const notes = document.getElementById("notes");
  const phone = document.getElementById("phone");
  const email = document.getElementById("email");
  const sms = document.getElementById("sms");
  if (street) {
    state.fields.street = street.value;
    state.fields.city = document.getElementById("city")?.value ?? "";
    state.fields.state = document.getElementById("region")?.value ?? "";
  } else if (address) {
    applyAddressLine(address.value);
  }
  if (notes) state.fields.notes = notes.value;
  if (phone) state.fields.phone = phone.value;
  if (email) state.fields.email = email.value;
  if (sms) state.sms = sms.checked === true;
}

function applyIdentity(home, params) {
  const queryName = (params.get("name") ?? "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 100);
  const queryAddress = (params.get("address") ?? "").slice(0, 300);
  if (home?.firstName) {
    state.firstName = home.firstName;
    state.fields.name = home.firstName;
  } else {
    const token = cleanFirstName(queryName.split(/\s+/)[0] ?? "");
    if (token) {
      state.firstName = token;
      state.fields.name = queryName;
    }
  }
  state.sketch = home?.sketch || "";
  const homeKnown = !!(home?.street && home.city && home.state && !homeAddressIssue(home));
  if (homeKnown) {
    state.fields.street = home.street;
    state.fields.city = home.city;
    state.fields.state = home.state;
    state.fields.zip = "";
    state.known = true;
    return;
  }
  const parsed = parseMailingAddress(queryAddress);
  if (!homeAddressIssue(parsed)) {
    state.fields.street = parsed.street;
    state.fields.city = parsed.city;
    state.fields.state = parsed.state;
    state.fields.zip = parsed.zip;
    state.known = true;
  }
}

function showError(issue) {
  const node = document.getElementById("form-error");
  if (!node) return;
  node.textContent = issue?.message || "";
  node.hidden = !issue?.message;
  if (!issue?.field) return;
  const preferred = issue.field === "state" ? "region" : issue.field;
  const fallback = preferred === "address" && !document.getElementById("address") ? "street" : preferred;
  const field = document.getElementById(fallback);
  field?.setAttribute("aria-invalid", "true");
  field?.focus();
}

function leadBody(step) {
  const sms = step === "contact" ? state.sms : false;
  const {
    intent,
    reason,
    owner_estimate,
    agent_priority,
    street,
    city,
    state: region,
    zip,
    id,
    code,
    submitted_at,
    form_step,
    ...core
  } = buildLeadPayload(state.fields, sms, state.utm, {
    id: state.id,
    code: state.code,
    form_step: step,
    submitted_at: new Date().toISOString(),
  });
  return {
    ...core,
    page_url: window.location.href.slice(0, 500),
    referrer: document.referrer.slice(0, 500),
    user_agent: navigator.userAgent.slice(0, 300),
    company_website: document.getElementById("company_website")?.value ?? "",
    intent,
    reason,
    owner_estimate,
    agent_priority,
    street,
    city,
    state: region,
    zip,
    id,
    code,
    submitted_at,
    form_step,
  };
}

function deliverQuietly(body) {
  try {
    const blob = new Blob([body], { type: "text/plain;charset=utf-8" });
    if (navigator.sendBeacon?.(site.leadEndpoint, blob)) return;
  } catch {
    // Some browsers reject the beacon body. The fetch below is the fallback.
  }
  fetch(site.leadEndpoint, {
    method: "POST",
    mode: "no-cors",
    keepalive: true,
    credentials: "omit",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body,
  }).catch(() => {});
}

async function postLead(payload) {
  const body = JSON.stringify(payload);
  try {
    // text/plain keeps this a CORS "simple request": no preflight, and Apps Script's
    // redirected response is readable.
    const response = await fetch(site.leadEndpoint, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body,
      redirect: "follow",
    });
    if (!response.ok) throw new Error(String(response.status));
    const result = await response.json();
    if (!result || result.ok !== true) throw new Error(result?.error || "rejected");
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    await fetch(site.leadEndpoint, { method: "POST", mode: "no-cors", body });
  }
}

const LOOKUP_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function lookupCacheKey() {
  if (state.id) return `hv-lookup:id:${state.id}`;
  if (state.code) return `hv-lookup:code:${state.code}`;
  return "";
}

function readLookupCache(key) {
  if (!key) return null;
  const early = window.__homeLookup;
  if (early?.key === key && early.cached) {
    const home = homeFromLookup(early.cached);
    if (home) return home;
  }
  try {
    const raw = sessionStorage.getItem(key) || localStorage.getItem(key);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (typeof data?.savedAt === "number" && Date.now() - data.savedAt > LOOKUP_CACHE_TTL_MS) return null;
    return homeFromLookup(data);
  } catch {
    return null;
  }
}

function writeLookupCache(key, payload) {
  if (!key || !payload || payload.found !== true) return;
  try {
    const raw = JSON.stringify({ ...payload, savedAt: Date.now() });
    sessionStorage.setItem(key, raw);
    localStorage.setItem(key, raw);
  } catch {
    // Private mode or full storage: skip cache, lookup still works.
  }
}

function lookupUrl() {
  const url = new URL(site.leadEndpoint);
  url.searchParams.set("action", "lookup");
  if (state.id) url.searchParams.set("id", state.id);
  if (state.code) url.searchParams.set("code", state.code);
  return url.href;
}

async function fetchLookupJson(timeoutMs) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(lookupUrl(), {
      method: "GET",
      redirect: "follow",
      credentials: "omit",
      signal: controller.signal,
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

async function resolveLookup() {
  if (!state.id && !state.code) return null;
  const key = lookupCacheKey();
  const early = window.__homeLookup;
  let payload = null;
  if (early?.promise && early.key === key) {
    try {
      payload = await Promise.race([
        early.promise,
        new Promise((_, reject) => {
          window.setTimeout(() => reject(new Error("timeout")), 15000);
        }),
      ]);
    } catch {
      payload = null;
    }
  } else {
    payload = await fetchLookupJson(15000);
  }
  if (payload?.found === true) writeLookupCache(key, payload);
  return homeFromLookup(payload);
}

function userTypedAddress() {
  if (state.editing) return true;
  const address = document.getElementById("address");
  if (address && address.value.trim()) return true;
  const street = document.getElementById("street");
  if (!street) return false;
  const city = document.getElementById("city");
  const region = document.getElementById("region");
  return (
    street.value !== state.fields.street ||
    (city && city.value !== state.fields.city) ||
    (region && region.value !== state.fields.state)
  );
}

function applyLookupWhenReady(home, params) {
  if (!home) return;
  syncFromDom();
  const keepAddress = userTypedAddress();
  const previous = {
    street: state.fields.street,
    city: state.fields.city,
    state: state.fields.state,
    zip: state.fields.zip,
    address: state.fields.address,
    known: state.known,
    editing: state.editing,
  };
  applyIdentity(home, params);
  if (keepAddress) {
    state.fields.street = previous.street;
    state.fields.city = previous.city;
    state.fields.state = previous.state;
    state.fields.zip = previous.zip;
    state.fields.address = previous.address;
    state.known = previous.known;
    state.editing = previous.editing;
  }
  if (state.screen === "request" && !state.sending) render();
}

function renderSketch() {
  const frame = el("div", "frame");
  const img = document.createElement("img");
  img.className = "sketch";
  img.alt = state.known ? "Pencil sketch of this home" : "Pencil sketch of a house";
  img.width = 1200;
  img.height = 675;
  img.decoding = "async";
  img.referrerPolicy = "no-referrer";
  img.src = state.sketch || genericSketch();
  img.addEventListener("error", () => {
    if (img.dataset.fallback === "1") return;
    img.dataset.fallback = "1";
    img.alt = "Pencil sketch of a house";
    img.src = genericSketch();
  });
  frame.append(img);
  return frame;
}

function textInput(id, label, value, options) {
  const wrap = el("label", "editor-field");
  wrap.htmlFor = id;
  const caption = el("span", "editor-label");
  caption.textContent = label;
  const input = document.createElement("input");
  input.id = id;
  input.name = id;
  input.type = "text";
  input.className = "field";
  input.value = value ?? "";
  input.placeholder = options.placeholder;
  input.maxLength = options.maxLength;
  input.autocomplete = options.autocomplete;
  input.autocapitalize = options.autocapitalize ?? "words";
  input.spellcheck = false;
  input.enterKeyHint = options.enterKeyHint ?? "next";
  wrap.append(caption, input);
  return wrap;
}

function renderEditor() {
  const box = el("div", "editor");
  box.append(textInput("street", "Street", state.fields.street, {
    placeholder: "123 Main Street",
    maxLength: 200,
    autocomplete: "address-line1",
  }));
  const row = el("div", "editor-row");
  row.append(textInput("city", "Town", state.fields.city, {
    placeholder: "Town",
    maxLength: 80,
    autocomplete: "address-level2",
  }));
  row.append(textInput("region", "State", state.fields.state, {
    placeholder: "CT",
    maxLength: 20,
    autocomplete: "address-level1",
    autocapitalize: "characters",
    enterKeyHint: "done",
  }));
  box.append(row);
  return box;
}

function renderOffer() {
  const offer = el("p", "offer");
  offer.textContent = `${OFFER_LINE} ${FREE_LINE}`;
  return offer;
}

function renderNotes() {
  const wrap = el("div", "notes-block");
  const more = el("p", "more");
  const title = el("span", "more-title");
  title.textContent = "Want to tell us more?";
  const optional = el("span", "optional");
  optional.textContent = "Optional";
  more.append(title, optional);
  const area = document.createElement("textarea");
  area.id = "notes";
  area.name = "notes";
  area.className = "notes";
  area.rows = 3;
  area.maxLength = 2000;
  area.placeholder = "Anything we should know about your home?";
  area.value = state.fields.notes;
  area.autocomplete = "off";
  wrap.append(more, area);
  return wrap;
}

function renderWrong() {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "wrong";
  button.textContent = "Something's wrong?";
  button.addEventListener("click", () => {
    if (!state.editing) {
      const address = document.getElementById("address");
      if (address) applyAddressLine(address.value);
      state.editing = true;
      render();
      document.getElementById("street")?.focus();
      return;
    }
    syncFromDom();
    const issue = homeAddressIssue(state.fields);
    if (issue) {
      showError(issue);
      return;
    }
    state.known = true;
    state.editing = false;
    render();
  });
  return button;
}

function renderError() {
  const error = el("p", "error");
  error.id = "form-error";
  error.setAttribute("role", "alert");
  error.hidden = true;
  return error;
}

function renderRequest() {
  const form = document.createElement("form");
  form.className = "screen";
  form.noValidate = true;
  form.autocomplete = "on";
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void submitRequest();
  });
  form.append(renderSketch());

  const greet = el("p", "greet");
  greet.textContent = state.firstName ? `Hi ${state.firstName},` : "Hi there,";
  form.append(greet);

  if (state.known && !state.editing) {
    const street = el("h1", "street");
    street.textContent = state.fields.street;
    const town = el("p", "town");
    town.textContent = townLine(state.fields);
    form.append(street, town);
  } else if (state.editing) {
    form.append(renderEditor());
  } else {
    const input = document.createElement("input");
    input.id = "address";
    input.name = "address";
    input.className = "address-input";
    input.type = "text";
    input.autocomplete = "street-address";
    input.autocapitalize = "words";
    input.spellcheck = false;
    input.maxLength = 300;
    input.placeholder = "Street, town, ST";
    input.value = state.fields.address;
    input.setAttribute("aria-label", "Property address");
    input.enterKeyHint = "done";
    form.append(input);
    const hint = el("p", "sr-only");
    hint.textContent = "Get your free home valuation";
    const heading = el("h1", "sr-only");
    heading.textContent = "Get your free home valuation";
    form.append(heading);
  }

  form.append(renderOffer());
  const error = renderError();
  form.append(error);

  const button = document.createElement("button");
  button.type = "submit";
  button.id = "request-btn";
  button.className = "btn";
  button.textContent = state.sending ? "Sending…" : "Get my free valuation";
  button.disabled = state.sending;
  form.append(button, renderNotes(), renderWrong());
  return form;
}

function checkIcon() {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "12");
  svg.setAttribute("height", "12");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", "M3.2 8.2 6.4 11.3 12.8 4.7");
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "2");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.append(path);
  return svg;
}

function renderProgress() {
  const list = document.createElement("ol");
  list.className = "steps";
  list.setAttribute("aria-label", "Analysis status");
  const items = [
    ["Received", "is-done", true],
    ["Preparing your analysis", "is-current", false],
    ["Delivered", "is-next", false],
  ];
  for (const [label, className, done] of items) {
    const item = el("li", className);
    const dot = el("span", "dot");
    if (done) dot.append(checkIcon());
    const text = el("span", "step-label");
    text.textContent = label;
    item.append(dot, text);
    if (className === "is-current") item.setAttribute("aria-current", "step");
    list.append(item);
  }
  return list;
}

function renderContact() {
  const form = document.createElement("form");
  form.className = "screen";
  form.noValidate = true;
  form.autocomplete = "on";
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void submitContact();
  });

  const title = el("h1", "thanks-title");
  title.tabIndex = -1;
  title.textContent = state.firstName ? `Thanks, ${state.firstName}.` : "Thanks.";
  const team = el("p", "team");
  team.textContent = TEAM_LINE;
  form.append(title, team, renderProgress());

  const rule = el("hr", "rule");
  form.append(rule);

  if (homeAddressIssue(state.fields)) {
    const input = document.createElement("input");
    input.id = "address";
    input.name = "address";
    input.className = "address-input";
    input.type = "text";
    input.autocomplete = "street-address";
    input.autocapitalize = "words";
    input.spellcheck = false;
    input.maxLength = 300;
    input.placeholder = "Street, town, ST";
    input.value = state.fields.address;
    input.setAttribute("aria-label", "Property address");
    form.append(input);
  }

  if (state.contactPosted) {
    const done = el("p", "sent");
    done.setAttribute("role", "status");
    done.textContent = `We'll send your free analysis to the contact you gave us. ${FREE_LINE}`;
    form.append(done);
    return form;
  }

  const heading = el("h2", "send-title");
  heading.textContent = "Where should we send your free analysis?";
  const fine = el("p", "fine");
  fine.textContent = "Just one is fine.";
  const free = el("p", "fine");
  free.textContent = FREE_LINE;
  form.append(heading, fine, free);

  const phoneLabel = el("label", "field-label");
  phoneLabel.htmlFor = "phone";
  phoneLabel.textContent = "Phone";
  const phone = document.createElement("input");
  phone.id = "phone";
  phone.name = "phone";
  phone.className = "field";
  phone.type = "tel";
  phone.inputMode = "tel";
  phone.autocomplete = "tel";
  phone.maxLength = 30;
  phone.placeholder = "(203) 555-0142";
  phone.value = state.fields.phone;
  phone.enterKeyHint = "next";
  form.append(phoneLabel, phone);

  const or = el("div", "or");
  or.textContent = "or";
  form.append(or);

  const emailLabel = el("label", "field-label");
  emailLabel.htmlFor = "email";
  emailLabel.textContent = "Email";
  const email = document.createElement("input");
  email.id = "email";
  email.name = "email";
  email.className = "field";
  email.type = "email";
  email.inputMode = "email";
  email.autocomplete = "email";
  email.autocapitalize = "none";
  email.spellcheck = false;
  email.maxLength = 255;
  email.placeholder = "name@email.com";
  email.value = state.fields.email;
  email.enterKeyHint = "done";
  form.append(emailLabel, email);

  const consent = el("label", "consent");
  const box = document.createElement("input");
  box.type = "checkbox";
  box.id = "sms";
  box.name = "sms_consent";
  box.checked = state.sms === true;
  box.addEventListener("change", () => {
    state.sms = box.checked === true;
  });
  const consentText = el("span", "consent-text");
  consentText.textContent = SMS_CONSENT_TEXT;
  consent.append(box, consentText);
  const rates = el("p", "rates");
  rates.id = "sms-rates";
  rates.textContent = SMS_RATES_TEXT;
  box.setAttribute("aria-describedby", "sms-rates");
  form.append(consent, rates, renderError());

  const button = document.createElement("button");
  button.type = "submit";
  button.id = "contact-btn";
  button.className = "btn";
  button.textContent = state.sending ? "Sending…" : "Send my analysis";
  button.disabled = state.sending;
  form.append(button);
  return form;
}

function render() {
  const main = document.getElementById("main");
  main.dataset.screen = state.screen;
  main.replaceChildren(state.screen === "contact" ? renderContact() : renderRequest());
}

function goToContact() {
  const url = new URL(window.location.href);
  url.pathname = contactPath(import.meta.env.BASE_URL, state.code);
  history.pushState({ screen: "contact" }, "", url);
  state.screen = "contact";
  state.sending = false;
  render();
  document.querySelector(".thanks-title")?.focus();
}

async function submitRequest() {
  if (state.sending || state.screen !== "request") return;
  syncFromDom();
  const issue = requestIssue(state.fields);
  if (issue) {
    showError(issue);
    return;
  }
  const key = requestFingerprint();
  if (state.requestPosted && state.requestKey === key) {
    goToContact();
    return;
  }
  state.sending = true;
  render();
  try {
    await postLead(leadBody("request"));
    state.requestPosted = true;
    state.requestKey = key;
    goToContact();
  } catch {
    state.sending = false;
    render();
    showError({ message: "Sorry, we couldn't send your request. Please check your connection and try again." });
  }
}

async function submitContact() {
  if (state.sending || state.contactPosted || state.screen !== "contact") return;
  syncFromDom();
  const issue = contactIssue(state.fields, state.sms) || homeAddressIssue(state.fields);
  if (issue) {
    showError(issue);
    return;
  }
  state.sending = true;
  const button = document.getElementById("contact-btn");
  if (button) {
    button.disabled = true;
    button.textContent = "Sending…";
  }
  try {
    await postLead(leadBody("contact"));
    state.contactPosted = true;
    state.sending = false;
    render();
  } catch {
    state.sending = false;
    if (button) {
      button.disabled = false;
      button.textContent = "Send my analysis";
    }
    showError({ message: "Sorry, we couldn't send your request. Please check your connection and try again." });
  }
}

function onPageHide(event) {
  if (event.persisted || state.contactPosted || state.sending || state.beaconSent) return;
  if (state.screen !== "contact") return;
  syncFromDom();
  if (state.sms && !String(state.fields.phone ?? "").trim()) state.sms = false;
  if (!canCapturePartial(state.fields) || contactIssue(state.fields, state.sms)) return;
  state.beaconSent = true;
  deliverQuietly(JSON.stringify(leadBody("contact")));
}

function onPop() {
  const next = parseRoute(window.location.href, import.meta.env.BASE_URL);
  state.screen = next.screen;
  state.sending = false;
  render();
}

function readRoute() {
  const route = parseRoute(window.location.href, import.meta.env.BASE_URL);
  state.screen = route.screen;
  state.id = route.id;
  state.code = route.code;
  state.utm = captureAttribution(route.params);
  return route;
}

async function start() {
  const route = readRoute();
  const cached = readLookupCache(lookupCacheKey());
  applyIdentity(cached, route.params);
  // Show the full form immediately. Do not block the CTA on the lookup.
  render();
  if (route.id || route.code) {
    const home = await resolveLookup();
    if (home) applyLookupWhenReady(home, route.params);
  }
}

window.addEventListener("pagehide", onPageHide);
window.addEventListener("popstate", onPop);
void start();
