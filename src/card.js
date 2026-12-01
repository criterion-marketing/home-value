import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import "@fontsource/inter/latin-ext-400.css";
import "@fontsource/inter/latin-ext-500.css";
import "@fontsource/inter/latin-ext-600.css";
import "@fontsource/inter/latin-ext-700.css";
import "./card.css";
import { site } from "../site.config.js";
import {
  REASONS,
  SMS_RATES_TEXT,
  STATES,
  TEAM_LINE,
  TIMELINES,
  buildLeadPayload,
  captureAttribution,
  cleanFirstName,
  composeAddress,
  contactIssue,
  homeAddressIssue,
  timeLeftLabel,
  validate,
} from "./lead.js";

/** Sheet tag for every lead from this page. */
const CARD_SRC = "Business Card QR";

const SMS_TEXT = "Yes, a member of the team can text me. Reply STOP anytime.";

/** Closest value the existing intent column already accepts. Others stay in notes. */
const INTENT_MAP = {
  Buying: "Buy",
  Selling: "Sell",
  "Simply connecting": "Just curious",
};

const INTENTS = ["Buying", "Selling", "Renting", "Investing", "Joining Criterion", "Simply connecting"];

const PRICE = ["Under $500k", "$500k–$800k", "$800k–$1.2M", "$1.2M–$2M", "$2M+", "Not sure"];
const RENT_BUDGET = ["Under $2,500", "$2,500–$4,000", "$4,000–$6,000", "$6,000–$10,000", "$10,000+", "Not sure"];
const INVEST_BUDGET = ["Under $500k", "$500k–$1M", "$1M–$2M", "$2M–$5M", "$5M+", "Not sure"];
const PROPERTY = ["Single family", "Multi-family", "Condo", "Commercial", "Land", "Not sure"];
const LICENSE = ["Yes, in CT", "Yes, in NY", "Yes, in CT and NY", "Not yet"];
const INTEREST = ["Joining the team", "Learning how Criterion works", "Just exploring"];
const PREAPPROVAL = ["Yes", "In progress", "Not yet", "Prefer not to say"];

const LABELS = {
  area: "Area",
  price: "Price range",
  timeline: "Timeline",
  preapproval: "Pre-approval",
  reason: "Reason",
  budget: "Budget",
  property: "Property type",
  licensed: "Licensed",
  brokerage: "Brokerage",
  interest: "Interest",
  notes: "Note",
};

const CONTACT = [
  { key: "name", type: "text", q: "What's your name?", hint: "Optional", placeholder: "Full name", optional: true },
  {
    key: "phone",
    type: "text",
    q: "Best phone number?",
    hint: "A phone or an email is enough.",
    placeholder: "(203) 555-0142",
    optional: true,
  },
  {
    key: "email",
    type: "text",
    q: "Email address?",
    hint: "Optional if you already gave a phone.",
    placeholder: "you@example.com",
    optional: true,
  },
  { key: "consent", type: "consent", q: "Last step", hint: TEAM_LINE },
];

function pathSteps(intent) {
  if (intent === "Buying") {
    return [
      { key: "area", type: "text", q: "Which area are you looking in?", placeholder: "Town or neighborhood", maxLength: 120 },
      { key: "price", type: "choice", q: "What's your price range?", choices: PRICE },
      { key: "timeline", type: "choice", q: "What's your timeline?", choices: TIMELINES },
      { key: "preapproval", type: "choice", q: "Are you pre-approved for a mortgage?", choices: PREAPPROVAL },
    ];
  }
  if (intent === "Selling") {
    return [
      { key: "address", type: "address", q: "What's the property address?", hint: "Street, town, and state" },
      { key: "timeline", type: "choice", q: "What's your timeline?", choices: TIMELINES },
      { key: "reason", type: "choice", q: "What's the main reason for a possible move?", choices: REASONS },
    ];
  }
  if (intent === "Renting") {
    return [
      { key: "area", type: "text", q: "Which area do you want to rent in?", placeholder: "Town or neighborhood", maxLength: 120 },
      { key: "budget", type: "choice", q: "What's your monthly budget?", choices: RENT_BUDGET },
      { key: "timeline", type: "choice", q: "When do you want to move?", choices: TIMELINES },
    ];
  }
  if (intent === "Investing") {
    return [
      { key: "property", type: "choice", q: "What kind of property?", choices: PROPERTY },
      { key: "budget", type: "choice", q: "What's your budget?", choices: INVEST_BUDGET },
      { key: "area", type: "text", q: "Which area?", placeholder: "Town or neighborhood", maxLength: 120 },
    ];
  }
  if (intent === "Joining Criterion") {
    return [
      { key: "licensed", type: "choice", q: "Are you licensed?", choices: LICENSE },
      {
        key: "brokerage",
        type: "text",
        q: "Where do you work now?",
        hint: "Brokerage, and how long you've been in the business.",
        placeholder: "Brokerage and experience",
        maxLength: 200,
      },
      { key: "interest", type: "choice", q: "What interests you?", choices: INTEREST },
    ];
  }
  if (intent === "Simply connecting") {
    return [
      {
        key: "notes",
        type: "notes",
        q: "What's a good note to start with?",
        hint: "Optional",
        placeholder: "Say hello, or what you'd like to talk about",
        optional: true,
      },
    ];
  }
  return [];
}

const emptyFields = () => ({
  intent: "",
  area: "",
  price: "",
  preapproval: "",
  budget: "",
  property: "",
  licensed: "",
  brokerage: "",
  interest: "",
  reason: "",
  timeline: "",
  notes: "",
  street: "",
  city: "",
  state: "CT",
  zip: "",
  address: "",
  name: "",
  phone: "",
  email: "",
});

const state = {
  fields: emptyFields(),
  sms: false,
  utm: captureAttribution(new URLSearchParams()),
  step: 0,
  sending: false,
  submitted: false,
  beaconSent: false,
};

let choiceTimer = 0;

function steps() {
  const intent = state.fields.intent;
  const rest = INTENTS.includes(intent) ? [...pathSteps(intent), ...CONTACT] : [];
  return [{ key: "intent", type: "choice", q: "What brings you here?", choices: INTENTS }, ...rest];
}

function totalSteps() {
  const count = steps().length;
  return count > 1 ? count : 9;
}

function svgIcon(paths, className) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", className);
  for (const d of paths) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

const checkIcon = () => svgIcon(["M20 6 9 17l-5-5"], "icon-sm");
const arrowIcon = () => svgIcon(["m12 19-7-7 7-7", "M19 12H5"], "icon-sm");
const enterIcon = () => svgIcon(["m9 10-5 5 5 5", "M20 4v7a4 4 0 0 1-4 4H4"], "icon-xs");

function syncAddress() {
  state.fields.address = composeAddress(state.fields);
}

function readAddressFromDom() {
  const street = document.getElementById("street");
  if (!street) return;
  state.fields.street = street.value;
  state.fields.city = document.getElementById("city")?.value ?? "";
  state.fields.state = document.getElementById("region")?.value ?? "CT";
  state.fields.zip = document.getElementById("zip")?.value ?? "";
  syncAddress();
}

function clearPathAnswers() {
  state.fields.area = "";
  state.fields.price = "";
  state.fields.preapproval = "";
  state.fields.budget = "";
  state.fields.property = "";
  state.fields.licensed = "";
  state.fields.brokerage = "";
  state.fields.interest = "";
  state.fields.reason = "";
  state.fields.timeline = "";
  state.fields.notes = "";
  state.fields.street = "";
  state.fields.city = "";
  state.fields.state = "CT";
  state.fields.zip = "";
  state.fields.address = "";
}

function readQuery() {
  const params = new URLSearchParams(window.location.search);
  state.utm = captureAttribution(params);
  state.utm.src = CARD_SRC;
}

function focusField() {
  if (state.step === 0) return;
  window.setTimeout(() => {
    const target = document.querySelector("[data-autofocus]") || document.getElementById("step-question");
    if (!target) return;
    try {
      target.focus({ preventScroll: true });
    } catch {
      target.focus();
    }
  }, 50);
}

function setStep(nextStep) {
  window.clearTimeout(choiceTimer);
  state.step = nextStep;
  render();
  focusField();
}

function showError(message) {
  const node = document.getElementById("form-error");
  if (!node) return;
  node.textContent = message || "";
  node.hidden = !message;
}

function textIssue(step) {
  const value = String(state.fields[step.key] ?? "");
  if (step.key === "name" || step.key === "phone" || step.key === "email" || step.type === "notes") {
    if (!value.trim()) return null;
    return validate(step.key === "notes" || step.type === "notes" ? "notes" : step.key, value);
  }
  if (!value.trim()) return "Please fill this in.";
  if (value.length > (step.maxLength || 200)) return "Please keep it a little shorter.";
  return null;
}

function next() {
  const list = steps();
  const cur = list[state.step];
  if (!cur || state.sending || state.submitted) return;
  if (cur.type === "address") {
    readAddressFromDom();
    const issue = homeAddressIssue(state.fields);
    if (issue) {
      showError(issue.message);
      const field = document.getElementById(issue.field === "address" ? "street" : issue.field === "state" ? "region" : issue.field);
      field?.focus();
      return;
    }
  } else if (cur.type === "choice") {
    if (!cur.choices.includes(state.fields[cur.key])) {
      showError("Please choose one.");
      return;
    }
  } else if (cur.type !== "consent") {
    state.fields[cur.key] = String(state.fields[cur.key] ?? "").trim();
    const err = textIssue(cur);
    if (err) {
      showError(err);
      return;
    }
    if (cur.key === "email") {
      const contact = contactIssue(state.fields, false);
      if (contact) {
        showError(contact.message);
        return;
      }
    }
  }
  setStep(state.step + 1);
}

function choose(key, choice) {
  if (key === "intent" && state.fields.intent !== choice) clearPathAnswers();
  state.fields[key] = choice;
  for (const button of document.querySelectorAll("[data-choice]")) {
    const selected = button.dataset.choice === choice;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", selected ? "true" : "false");
  }
  showError("");
  window.clearTimeout(choiceTimer);
  choiceTimer = window.setTimeout(() => setStep(state.step + 1), 220);
}

function cardSummary() {
  const parts = [`Intent: ${state.fields.intent}`];
  for (const step of steps()) {
    if (step.key === "intent" || step.key === "name" || step.key === "phone" || step.key === "email" || step.key === "consent") {
      continue;
    }
    if (step.key === "address") {
      const line = composeAddress(state.fields);
      if (line) parts.push(`Address: ${line}`);
      continue;
    }
    const value = String(state.fields[step.key] ?? "").trim();
    if (!value) continue;
    parts.push(`${LABELS[step.key] || step.key}: ${value}`);
  }
  return parts.join(" | ").slice(0, 2000);
}

function leadBody() {
  // Same key order as the home-value page. card_intent and card_answers stay
  // after form_step so a positional writer does not shift existing columns.
  // The web app rejects a missing address. Selling sends the property.
  // Every other path sends the intent (and area, when they gave one) so the
  // row still lands, without a made-up street in the address parts.
  const built = buildLeadPayload(
    { ...state.fields, notes: cardSummary() },
    state.sms,
    { ...state.utm, src: CARD_SRC },
    { form_step: "contact", submitted_at: new Date().toISOString() },
  );
  if (!String(state.fields.street ?? "").trim()) {
    // parseAddress defaults a blank line to CT. Don't file that as a property.
    built.street = null;
    built.city = null;
    built.state = null;
    built.zip = null;
    const area = String(state.fields.area ?? "").trim();
    built.address = area ? `${state.fields.intent}: ${area}` : state.fields.intent || CARD_SRC;
  }
  built.intent = INTENT_MAP[state.fields.intent] ?? null;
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
  } = built;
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
    card_intent: state.fields.intent || null,
    card_answers: core.notes,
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

async function submit() {
  if (state.sending || state.submitted) return;
  const issue = contactIssue(state.fields, state.sms);
  if (issue) {
    showError(issue.message);
    return;
  }
  if (state.fields.intent === "Selling") {
    const address = homeAddressIssue(state.fields);
    if (address) {
      showError(address.message);
      return;
    }
  }
  state.sending = true;
  const button = document.getElementById("submit-btn");
  if (button) {
    button.disabled = true;
    button.textContent = "Sending…";
  }
  showError("");
  try {
    await postLead(leadBody());
    state.submitted = true;
    state.sending = false;
    setStep(steps().length);
  } catch {
    state.sending = false;
    if (button) {
      button.disabled = false;
      button.textContent = "Send";
    }
    showError("Sorry, we couldn't send that. Please check your connection and try again.");
  }
}

function onPageHide(event) {
  if (event.persisted || state.submitted || state.sending || state.beaconSent) return;
  readAddressFromDom();
  if (contactIssue(state.fields, state.sms)) return;
  state.beaconSent = true;
  deliverQuietly(JSON.stringify(leadBody()));
}

function onKey(event) {
  const cur = steps()[state.step];
  if (!cur || event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
  if (cur.type === "choice") {
    const number = /^[1-9]$/.test(event.key) ? Number(event.key) - 1 : -1;
    const letter = "abcdef".indexOf(event.key.toLowerCase());
    const index = number >= 0 ? number : letter;
    const choice = cur.choices[index];
    if (choice) {
      event.preventDefault();
      choose(cur.key, choice);
      return;
    }
  }
  if (event.key === "Enter" && !(cur.type === "notes" && event.shiftKey)) {
    const target = event.target;
    if (target && target.tagName === "TEXTAREA" && event.shiftKey) return;
    event.preventDefault();
    if (cur.type === "consent") void submit();
    else next();
  }
}

function addressControl(id, label, options) {
  const wrap = document.createElement("div");
  wrap.className = "addr-field";
  const caption = document.createElement("label");
  caption.className = "addr-label";
  caption.htmlFor = id;
  caption.textContent = label;
  const input = document.createElement("input");
  input.className = "field-input";
  input.id = id;
  input.name = id === "region" ? "state" : id;
  input.type = "text";
  input.autocomplete = options.autocomplete;
  input.placeholder = options.placeholder;
  input.maxLength = options.maxLength;
  input.enterKeyHint = options.enterKeyHint ?? "next";
  const key = id === "region" ? "state" : id;
  input.value = state.fields[key] ?? "";
  if (options.autofocus) input.dataset.autofocus = "true";
  if (options.inputMode) input.inputMode = options.inputMode;
  if (options.autocapitalize) input.autocapitalize = options.autocapitalize;
  input.spellcheck = false;
  const remember = () => {
    state.fields[key] = input.value;
    syncAddress();
  };
  input.addEventListener("input", remember);
  input.addEventListener("change", remember);
  wrap.append(caption, input);
  return wrap;
}

function renderAddress() {
  const form = document.createElement("form");
  form.className = "address-form";
  form.autocomplete = "on";
  form.noValidate = true;
  form.setAttribute("aria-labelledby", "step-question");
  form.addEventListener("submit", (event) => {
    event.preventDefault();
  });
  form.append(
    addressControl("street", "Street", {
      autocomplete: "address-line1",
      placeholder: "123 Main Street",
      maxLength: 200,
      autofocus: true,
      autocapitalize: "words",
    }),
  );
  const row = document.createElement("div");
  row.className = "address-row";
  row.append(
    addressControl("city", "Town", {
      autocomplete: "address-level2",
      placeholder: "Town",
      maxLength: 80,
      autocapitalize: "words",
    }),
  );
  const stateWrap = document.createElement("div");
  stateWrap.className = "addr-field";
  const stateLabel = document.createElement("label");
  stateLabel.className = "addr-label";
  stateLabel.htmlFor = "region";
  stateLabel.textContent = "State";
  const select = document.createElement("select");
  select.className = "field-select";
  select.id = "region";
  select.name = "state";
  select.autocomplete = "address-level1";
  for (const [abbr, name] of STATES) {
    const option = document.createElement("option");
    option.value = abbr;
    option.textContent = abbr;
    option.title = name;
    select.append(option);
  }
  select.value = state.fields.state || "CT";
  select.addEventListener("change", () => {
    state.fields.state = select.value;
    syncAddress();
  });
  stateWrap.append(stateLabel, select);
  row.append(stateWrap);
  form.append(row);
  form.append(
    addressControl("zip", "ZIP", {
      autocomplete: "postal-code",
      placeholder: "06902",
      maxLength: 10,
      inputMode: "numeric",
      enterKeyHint: "done",
    }),
  );
  return form;
}

function fieldControl(step) {
  if (step.type === "address") return renderAddress();
  if (step.type === "choice") {
    const list = document.createElement("div");
    list.className = "timeline";
    list.setAttribute("role", "group");
    list.setAttribute("aria-labelledby", "step-question");
    step.choices.forEach((choice, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "timeline-btn";
      button.dataset.choice = choice;
      const selected = state.fields[step.key] === choice;
      button.setAttribute("aria-pressed", selected ? "true" : "false");
      if (selected) button.classList.add("is-selected");
      const cap = document.createElement("span");
      cap.className = "keycap";
      cap.setAttribute("aria-hidden", "true");
      cap.textContent = String(index + 1);
      const label = document.createElement("span");
      label.textContent = choice;
      button.append(cap, label, svgIcon(["M20 6 9 17l-5-5"], "timeline-check"));
      button.addEventListener("click", () => choose(step.key, choice));
      list.append(button);
    });
    return list;
  }
  if (step.type === "notes") {
    const area = document.createElement("textarea");
    area.className = "field-input field-notes";
    area.id = "step-field";
    area.name = "notes";
    area.rows = 3;
    area.maxLength = 2000;
    area.placeholder = step.placeholder || "";
    area.value = state.fields.notes;
    area.dataset.autofocus = "true";
    area.setAttribute("aria-labelledby", "step-question");
    area.autocomplete = "off";
    area.addEventListener("input", () => {
      state.fields.notes = area.value;
    });
    return area;
  }
  if (step.type === "consent") {
    const wrap = document.createElement("div");
    const label = document.createElement("label");
    label.className = "consent";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.id = "sms";
    box.name = "sms_consent";
    box.checked = state.sms;
    box.dataset.autofocus = "true";
    box.addEventListener("change", () => {
      state.sms = box.checked === true;
    });
    const text = document.createElement("span");
    text.textContent = SMS_TEXT;
    label.append(box, text);
    const rates = document.createElement("p");
    rates.className = "rates";
    rates.id = "sms-rates";
    rates.textContent = SMS_RATES_TEXT;
    box.setAttribute("aria-describedby", "sms-rates");
    wrap.append(label, rates);
    return wrap;
  }
  const input = document.createElement("input");
  input.className = "field-input";
  input.id = "step-field";
  input.name = step.key;
  input.placeholder = step.placeholder ?? "";
  input.value = state.fields[step.key] ?? "";
  input.dataset.autofocus = "true";
  input.setAttribute("aria-labelledby", "step-question");
  input.enterKeyHint = "done";
  input.maxLength = step.maxLength || (step.key === "name" ? 100 : step.key === "email" ? 255 : step.key === "phone" ? 30 : 200);
  if (step.key === "phone") {
    input.type = "tel";
    input.inputMode = "tel";
    input.autocomplete = "tel";
  } else if (step.key === "email") {
    input.type = "email";
    input.inputMode = "email";
    input.autocomplete = "email";
    input.autocapitalize = "none";
    input.spellcheck = false;
  } else if (step.key === "name") {
    input.autocomplete = "name";
    input.autocapitalize = "words";
  } else {
    input.autocomplete = "off";
    input.autocapitalize = "sentences";
  }
  input.addEventListener("input", () => {
    state.fields[step.key] = input.value;
  });
  return input;
}

function renderStep() {
  const list = steps();
  const step = list[state.step];
  const card = document.createElement("div");
  card.className = "card step-in";

  const kicker = document.createElement("p");
  kicker.className = "step-kicker";
  kicker.textContent = `${state.step + 1} of ${totalSteps()}`;

  const question = document.createElement("h2");
  question.className = "step-q font-display";
  question.id = "step-question";
  question.tabIndex = -1;
  question.textContent = step.q;
  card.append(kicker, question);

  if (step.hint) {
    const hint = document.createElement("p");
    hint.className = "step-hint";
    hint.id = "step-hint";
    hint.textContent = step.hint;
    card.append(hint);
  }

  const field = document.createElement("div");
  field.className = "field";
  field.append(fieldControl(step));
  card.append(field);

  const error = document.createElement("p");
  error.id = "form-error";
  error.className = "error";
  error.setAttribute("role", "alert");
  error.hidden = true;
  card.append(error);

  const actions = document.createElement("div");
  actions.className = "actions";
  if (step.type === "consent") {
    const submitButton = document.createElement("button");
    submitButton.type = "button";
    submitButton.id = "submit-btn";
    submitButton.className = "pill pill-block";
    submitButton.textContent = state.sending ? "Sending…" : "Send";
    submitButton.disabled = state.sending;
    submitButton.addEventListener("click", () => void submit());
    actions.append(submitButton);
  } else if (step.type !== "choice") {
    const ok = document.createElement("button");
    ok.type = "button";
    ok.className = "pill";
    ok.append(document.createTextNode(step.optional ? "Continue" : "OK"), checkIcon());
    ok.addEventListener("click", next);
    const hint = document.createElement("span");
    hint.className = "enter-hint";
    hint.append(document.createTextNode("press Enter"), enterIcon());
    actions.append(ok, hint);
  } else {
    const hint = document.createElement("span");
    hint.className = "key-hint";
    hint.append(document.createTextNode("Tap a choice"));
    const keys = document.createElement("span");
    keys.className = "key-hint-keys";
    keys.textContent = `, or press 1–${step.choices.length}`;
    hint.append(keys);
    actions.append(hint);
  }
  card.append(actions);

  const foot = document.createElement("div");
  foot.className = "step-foot";
  const back = document.createElement("button");
  back.type = "button";
  back.className = "back";
  back.append(arrowIcon(), document.createTextNode("Back"));
  back.hidden = state.step === 0;
  back.addEventListener("click", () => setStep(state.step - 1));
  const time = document.createElement("p");
  time.className = "time-left";
  time.textContent = timeLeftLabel(state.step, totalSteps());
  foot.append(back, time);
  card.append(foot);
  return card;
}

function renderThanks() {
  const wrap = document.createElement("div");
  wrap.className = "thanks step-in";
  wrap.setAttribute("role", "status");
  const mark = document.createElement("div");
  mark.className = "thanks-mark";
  mark.append(svgIcon(["M20 6 9 17l-5-5"], "icon-sm"));
  const title = document.createElement("h2");
  title.className = "thanks-title font-display";
  const first = cleanFirstName(String(state.fields.name ?? "").split(/\s+/)[0] ?? "");
  title.textContent = first ? `Thanks, ${first}.` : "Thanks.";
  const team = document.createElement("p");
  team.className = "team";
  team.textContent = TEAM_LINE;
  wrap.append(mark, title, team);
  return wrap;
}

function render() {
  const list = steps();
  const done = state.step >= list.length;
  const value = done ? 100 : ((state.step + 1) / totalSteps()) * 100;
  const bar = document.getElementById("progress");
  bar.style.width = `${value}%`;
  const track = document.getElementById("progress-track");
  track.setAttribute("aria-valuenow", String(Math.round(value)));
  track.setAttribute("aria-valuetext", `${Math.round(value)} percent`);
  const main = document.getElementById("main");
  main.dataset.step = String(state.step);
  main.dataset.key = done ? "thanks" : list[state.step].key;
  main.replaceChildren(done ? renderThanks() : renderStep());
}

readQuery();
document.addEventListener("keydown", onKey);
window.addEventListener("pagehide", onPageHide);
render();
