/* Criterion buyer hub.
   Posts to the lead endpoint from site.config.js. The build injects it.
   The page never sends texts and never holds a Quo key. Apps Script does that
   after the row is saved, when AUTO_TEXT_MODE is test or live.
   source is buyer-hub. lead_type is buyer. lead_event is signup, budget, or discovery. */
(function () {
  var LEAD_ENDPOINT = __LEAD_ENDPOINT_JSON__;
  var STORE = "criterion-buyer-hub-v1";
  var SIGNUP_CONSENT = "Yes, you can text me about new listings and my Buyer Guide. Reply STOP to opt out. Msg and data rates may apply.";
  var DISCOVERY_CONSENT = "By requesting, you agree to receive texts about your call. Reply STOP to opt out.";
  var ATTR = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "src"];
  var TOWNS = [
    { name: "Norwalk", price: 650000, home: "typically 3 bd · 1,700 sq ft" },
    { name: "Stamford", price: 650000, home: "typically 2 bd · 1,250 sq ft" },
    { name: "Fairfield", price: 730000, home: "typically 3 bd · 1,800 sq ft" },
    { name: "Greenwich", price: 730000, home: "typically 2 bd · 1,400 sq ft" },
    { name: "Danbury", price: 500000, home: "typically 4 bd · 2,100 sq ft" },
    { name: "Bridgeport", price: 480000, home: "typically 4 bd · 2,300 sq ft" },
  ];
  var RATE = 0.0675;
  var YEARS = 30;
  var DOWN = 0.2;
  var TAX_INS = 0.015;
  var monthlyRate = RATE / 12;
  var payments = YEARS * 12;
  var factor = (monthlyRate * Math.pow(1 + monthlyRate, payments)) / (Math.pow(1 + monthlyRate, payments) - 1);
  var PER_DOLLAR = (1 - DOWN) * factor + TAX_INS / 12;

  function blank() {
    return {
      name: "", email: "", phone: "", sms: false,
      beds: "", baths: "", priceMin: null, priceMax: null,
      towns: [], mustHaves: [], wishlistOn: true, wishlist: [],
      budgetMonthly: null, budgetPrice: null, budgetMin: null, budgetMax: null,
      callDay: "", callTime: "", signed: false, budgetPosted: false, quiz: {}, utm: {},
    };
  }

  function load() {
    var base = blank();
    try {
      var raw = JSON.parse(localStorage.getItem(STORE) || "null");
      if (!raw || typeof raw !== "object") return base;
      Object.keys(base).forEach(function (key) {
        if (raw[key] !== undefined) base[key] = raw[key];
      });
      base.towns = Array.isArray(base.towns) ? base.towns : [];
      base.mustHaves = Array.isArray(base.mustHaves) ? base.mustHaves : [];
      base.wishlist = Array.isArray(base.wishlist) ? base.wishlist : [];
      base.quiz = base.quiz && typeof base.quiz === "object" ? base.quiz : {};
      base.utm = base.utm && typeof base.utm === "object" ? base.utm : {};
    } catch (e) { /* keep blank */ }
    return base;
  }

  function save(state) {
    try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* private mode */ }
  }

  function captureUtm() {
    var params = new URLSearchParams(location.search);
    var state = load();
    var changed = false;
    ATTR.forEach(function (key) {
      var value = params.get(key);
      if (value) { state.utm[key] = value.slice(0, 200); changed = true; }
    });
    if (changed) save(state);
  }

  function money(value) {
    if (value == null || value === "") return "";
    return "$" + Math.round(Number(value)).toLocaleString("en-US");
  }

  function compact(value) {
    var amount = Math.round(Number(value) || 0);
    if (amount >= 1000000) {
      var millions = amount / 1000000;
      return "$" + (Math.round(millions * 10) / 10).toString().replace(/\.0$/, "") + "m";
    }
    return "$" + Math.round(amount / 1000) + "k";
  }

  function parseMoney(value) {
    var cleaned = String(value || "").replace(/[^0-9.]/g, "");
    if (!cleaned) return null;
    var amount = Number(cleaned);
    if (!isFinite(amount) || amount <= 0 || amount > 100000000) return null;
    return Math.round(amount);
  }

  function digits(value) {
    return String(value || "").replace(/\D/g, "").replace(/^1(?=\d{10})/, "").slice(0, 10);
  }

  function formatPhone(value) {
    var d = digits(value);
    if (d.length < 4) return d;
    if (d.length < 7) return "(" + d.slice(0, 3) + ") " + d.slice(3);
    return "(" + d.slice(0, 3) + ") " + d.slice(3, 6) + "-" + d.slice(6);
  }

  function validEmail(value) {
    var text = String(value || "").trim();
    return text.length <= 255 && /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(text);
  }

  function validName(value) {
    var text = String(value || "").replace(/\s+/g, " ").trim();
    if (!text || text.length > 100) return "";
    if (/@/.test(text) || /https?:|www\./i.test(text)) return "";
    if (!/^[\p{L}][\p{L} .'-]*$/u.test(text)) return "";
    return text;
  }

  function roundTo(value, step) {
    return Math.round(value / step) * step;
  }

  function estimate(monthly) {
    var price = roundTo(monthly / PER_DOLLAR, 1000);
    return {
      price: price,
      min: roundTo(price * 0.9, 5000),
      max: roundTo(price * 1.05, 5000),
      stretch: roundTo(price * 1.2, 5000),
    };
  }

  function pageDir() {
    var path = location.pathname;
    if (!path.endsWith("/")) {
      if (/\.html?$/i.test(path)) path = path.slice(0, path.lastIndexOf("/") + 1);
      else path += "/";
    }
    return location.origin + path;
  }

  function guideLink() {
    return new URL("guide.html", pageDir()).href;
  }

  function addressLine(state) {
    var towns = (state.towns || []).filter(Boolean).join(", ");
    var line = towns ? "Buyer search: " + towns + ", CT & NY" : "Buyer search, CT & NY";
    return line.slice(0, 300);
  }

  function notesFor(event, state) {
    var parts = ["Buyer hub " + event];
    if (state.towns && state.towns.length) parts.push("Towns: " + state.towns.join(", "));
    if (state.priceMin || state.priceMax) {
      parts.push("Price: " + (state.priceMin ? money(state.priceMin) : "open") + " to " + (state.priceMax ? money(state.priceMax) : "open"));
    }
    if (state.beds) parts.push("Beds: " + state.beds);
    if (state.baths) parts.push("Baths: " + state.baths);
    if (state.mustHaves && state.mustHaves.length) parts.push("Must-haves: " + state.mustHaves.join(", "));
    if (state.wishlistOn && state.wishlist && state.wishlist.length) parts.push("Wish list: " + state.wishlist.join(", "));
    else if (!state.wishlistOn) parts.push("Wish list: off");
    if (state.budgetMonthly) parts.push("Monthly payment: " + money(state.budgetMonthly));
    if (state.budgetPrice) parts.push("Estimated price: " + money(state.budgetPrice));
    if (state.budgetMin && state.budgetMax) parts.push("Estimated range: " + money(state.budgetMin) + " to " + money(state.budgetMax));
    if (event === "discovery" && state.callDay) parts.push("Call: " + state.callDay + ", " + state.callTime);
    return parts.join(" | ").slice(0, 2000);
  }

  function buildPayload(event) {
    var state = load();
    var honeypot = document.getElementById("company_website");
    var towns = (state.towns || []).join(", ").slice(0, 80);
    var consent = event === "discovery" ? true : state.sms === true;
    var consentText = event === "discovery" ? DISCOVERY_CONSENT : SIGNUP_CONSENT;
    var payload = {
      name: validName(state.name) || null,
      address: addressLine(state),
      phone: formatPhone(state.phone),
      email: String(state.email || "").trim() || null,
      timeline: null,
      notes: notesFor(event, state),
      sms_consent: consent,
      utm_source: state.utm.utm_source || null,
      utm_medium: state.utm.utm_medium || null,
      utm_campaign: state.utm.utm_campaign || null,
      utm_content: state.utm.utm_content || null,
      utm_term: state.utm.utm_term || null,
      src: state.utm.src || null,
      page_url: location.href.slice(0, 500),
      referrer: (document.referrer || "").slice(0, 500),
      user_agent: navigator.userAgent.slice(0, 300),
      company_website: honeypot ? honeypot.value : "",
      intent: "Buy",
      reason: null,
      owner_estimate: null,
      agent_priority: null,
      street: null,
      city: (state.towns && state.towns[0]) || null,
      state: null,
      zip: null,
      lead_type: "buyer",
      mailer_id: null,
      town: towns || null,
      renting: null,
      lender_optin: null,
      quiz_score: null,
      quiz_band: null,
      results_id: null,
      results_url: guideLink().slice(0, 3000),
      sms_consent_text: consentText.slice(0, 1000),
      lead_event: event,
      agent: null,
      source: "buyer-hub",
    };
    if (!payload.phone || digits(payload.phone).length < 10) delete payload.phone;
    if (!payload.email) delete payload.email;
    return payload;
  }

  function postLead(payload) {
    var body = JSON.stringify(payload);
    return fetch(LEAD_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: body,
      redirect: "follow",
    }).then(function (response) {
      if (!response.ok) throw new Error(String(response.status));
      return response.json();
    }).then(function (result) {
      if (!result || result.ok !== true) throw new Error((result && result.error) || "rejected");
    }).catch(function (error) {
      if (!(error instanceof TypeError)) throw error;
      return fetch(LEAD_ENDPOINT, { method: "POST", mode: "no-cors", body: body });
    });
  }

  function showError(id, message) {
    var node = document.getElementById(id);
    if (!node) return;
    node.hidden = !message;
    node.textContent = message || "";
  }

  function selected(list, value) {
    return Array.isArray(list) && list.indexOf(value) >= 0;
  }

  function paintChips(root) {
    var state = load();
    root.querySelectorAll(".chip[data-key]").forEach(function (button) {
      var key = button.getAttribute("data-key");
      var value = button.getAttribute("data-value");
      var on = key === "beds" || key === "baths" || key === "callTime"
        ? state[key] === value
        : selected(state[key], value);
      if (key === "wishlist" && value === "Garage") on = on || selected(state.mustHaves, "Garage");
      button.setAttribute("aria-pressed", on ? "true" : "false");
    });
    root.querySelectorAll("[data-money]").forEach(function (input) {
      if (document.activeElement === input) return;
      var amount = state[input.getAttribute("data-money")];
      input.value = amount ? money(amount) : "";
    });
    root.querySelectorAll("[data-wish]").forEach(function (box) {
      var on = state.wishlistOn !== false;
      var toggle = box.querySelector(".sw");
      if (toggle) toggle.setAttribute("aria-checked", on ? "true" : "false");
      var picks = box.querySelector(".wish-picks");
      if (picks) picks.hidden = !on;
    });
    paintCustomTowns(root);
  }

  function paintCustomTowns(root) {
    var slot = root.querySelector("[data-custom-towns]");
    if (!slot) return;
    var known = {};
    root.querySelectorAll('.chip[data-key="towns"]').forEach(function (button) {
      known[button.getAttribute("data-value").toLowerCase()] = true;
    });
    slot.innerHTML = "";
    load().towns.forEach(function (town) {
      if (known[town.toLowerCase()]) return;
      var button = document.createElement("button");
      button.type = "button";
      button.className = "chip";
      button.setAttribute("data-key", "towns");
      button.setAttribute("data-value", town);
      button.setAttribute("aria-pressed", "true");
      button.textContent = town;
      slot.appendChild(button);
    });
  }

  function toggleValue(state, key, value) {
    if (key === "beds" || key === "baths" || key === "callTime") {
      state[key] = state[key] === value ? "" : value;
      if (key === "baths") {
        var two = state.baths === "2+" || state.baths === "3+";
        var has = state.mustHaves.indexOf("2+ baths");
        if (two && has < 0) state.mustHaves.push("2+ baths");
        if (!two && has >= 0) state.mustHaves.splice(has, 1);
      }
      return;
    }
    if (key === "wishlist" && value === "Garage") {
      var garageOn = state.wishlist.indexOf("Garage") >= 0 || state.mustHaves.indexOf("Garage") >= 0;
      state.wishlist = state.wishlist.filter(function (item) { return item !== "Garage"; });
      state.mustHaves = state.mustHaves.filter(function (item) { return item !== "Garage"; });
      if (!garageOn) state.wishlist.push("Garage");
      return;
    }
    var list = state[key].slice();
    var index = list.indexOf(value);
    if (index >= 0) list.splice(index, 1);
    else list.push(value);
    state[key] = list;
    if (key === "mustHaves" && value === "2+ baths") {
      if (list.indexOf(value) >= 0) {
        if (state.baths !== "3+") state.baths = "2+";
      } else if (state.baths === "2+") state.baths = "";
    }
  }

  function bindSearch(root) {
    root.addEventListener("click", function (event) {
      var button = event.target.closest(".chip[data-key]");
      if (!button || !root.contains(button)) return;
      var state = load();
      toggleValue(state, button.getAttribute("data-key"), button.getAttribute("data-value"));
      save(state);
      paintChips(root);
    });
    function rememberMoney() {
      var state = load();
      var changed = false;
      root.querySelectorAll("[data-money]").forEach(function (input) {
        var key = input.getAttribute("data-money");
        var amount = parseMoney(input.value);
        if (amount !== state[key] && !(amount == null && !state[key])) {
          state[key] = amount;
          changed = true;
        }
      });
      if (changed) save(state);
    }
    root.querySelectorAll("[data-money]").forEach(function (input) {
      input.addEventListener("focus", function () {
        var amount = load()[input.getAttribute("data-money")];
        input.value = amount ? String(amount) : "";
      });
      input.addEventListener("blur", function () {
        rememberMoney();
        paintChips(root);
      });
    });
    window.addEventListener("pagehide", rememberMoney);
    root.querySelectorAll("[data-wish] .sw").forEach(function (toggle) {
      toggle.addEventListener("click", function () {
        var state = load();
        state.wishlistOn = !state.wishlistOn;
        save(state);
        paintChips(root);
      });
    });
    var add = root.querySelector("[data-add-town]");
    var row = root.querySelector("[data-town-row]");
    var townInput = root.querySelector("[data-town-input]");
    if (add && row && townInput) {
      add.addEventListener("click", function () {
        row.hidden = false;
        townInput.focus();
      });
      townInput.addEventListener("keydown", function (event) {
        if (event.key !== "Enter") return;
        event.preventDefault();
        commitTown(townInput, root);
      });
      var addGo = root.querySelector("[data-town-go]");
      if (addGo) addGo.addEventListener("click", function () { commitTown(townInput, root); });
    }
    paintChips(root);
  }

  function commitTown(input, root) {
    var name = String(input.value || "").replace(/\s+/g, " ").trim();
    if (!/^[\p{L}][\p{L} .'-]{1,40}$/u.test(name)) {
      showError("town-error", "Enter a town name.");
      return;
    }
    var state = load();
    if (state.towns.some(function (town) { return town.toLowerCase() === name.toLowerCase(); })) {
      input.value = "";
      showError("town-error", "");
      return;
    }
    if (state.towns.length >= 12) {
      showError("town-error", "You can choose up to 12 towns.");
      return;
    }
    state.towns.push(name);
    save(state);
    input.value = "";
    showError("town-error", "");
    paintChips(root);
  }

  function moveGarage() {
    var state = load();
    if (state.wishlist.indexOf("Garage") < 0) return;
    state.wishlist = state.wishlist.filter(function (item) { return item !== "Garage"; });
    if (state.mustHaves.indexOf("Garage") < 0) state.mustHaves.push("Garage");
    save(state);
  }

  function readContact(prefix) {
    var state = load();
    state.name = document.getElementById(prefix + "name").value;
    state.email = document.getElementById(prefix + "email").value.trim();
    state.phone = formatPhone(document.getElementById(prefix + "phone").value);
    var sms = document.getElementById(prefix + "sms");
    if (sms) state.sms = sms.checked;
    save(state);
    return state;
  }

  function fillContact(prefix) {
    var state = load();
    var name = document.getElementById(prefix + "name");
    var email = document.getElementById(prefix + "email");
    var phone = document.getElementById(prefix + "phone");
    var sms = document.getElementById(prefix + "sms");
    if (name && !name.value) name.value = state.name || "";
    if (email && !email.value) email.value = state.email || "";
    if (phone && !phone.value) phone.value = state.phone || "";
    if (sms) sms.checked = !!state.sms;
  }

  function contactIssue(state, requireSms) {
    if (!validName(state.name)) return { field: "name", message: "Please enter your name." };
    if (!validEmail(state.email)) return { field: "email", message: "Please enter a valid email." };
    if (digits(state.phone).length < 10) return { field: "phone", message: "Please enter a 10 digit mobile number." };
    if (requireSms && !state.sms) return { field: "sms", message: "Please check the box so we can text you." };
    return null;
  }

  function markField(prefix, issue) {
    ["name", "email", "phone"].forEach(function (key) {
      var field = document.getElementById(prefix + key);
      if (field) field.removeAttribute("aria-invalid");
    });
    if (!issue) return;
    var field = document.getElementById(prefix + issue.field);
    if (field && field.focus) {
      field.setAttribute("aria-invalid", "true");
      field.focus();
    }
  }

  function initSplash() {
    var splash = document.getElementById("splash");
    if (!splash) return;
    var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var seen = false;
    try { seen = sessionStorage.getItem("buyer-hub-splash") === "1"; } catch (e) { seen = false; }
    if (seen || reduce) {
      document.documentElement.classList.add("splash-done");
      return;
    }
    window.setTimeout(function () {
      document.documentElement.classList.add("splash-done");
      try { sessionStorage.setItem("buyer-hub-splash", "1"); } catch (e) { /* ignore */ }
    }, 1700);
  }

  function initLanding() {
    initSplash();
    bindSearch(document);
  }

  function showStep(step) {
    var first = document.getElementById("step-1");
    var second = document.getElementById("step-2");
    var label = document.getElementById("step-label");
    var bar = document.getElementById("prog");
    if (!first || !second) return;
    first.hidden = step !== 1;
    second.hidden = step !== 2;
    if (label) label.textContent = "Step " + step + " of 2";
    if (bar) bar.style.width = step === 1 ? "50%" : "100%";
    try { sessionStorage.setItem("buyer-hub-step", String(step)); } catch (e) { /* ignore */ }
    if (step === 2) {
      moveGarage();
      paintChips(second);
    }
    window.scrollTo(0, 0);
  }

  function initSignup() {
    var step = 1;
    try { if (sessionStorage.getItem("buyer-hub-step") === "2") step = 2; } catch (e) { step = 1; }
    fillContact("");
    bindSearch(document.getElementById("step-2"));
    var phone = document.getElementById("phone");
    if (phone) phone.addEventListener("blur", function () { phone.value = formatPhone(phone.value); });
    document.getElementById("back").addEventListener("click", function (event) {
      if (!document.getElementById("step-2").hidden) {
        event.preventDefault();
        showStep(1);
      }
    });
    document.getElementById("signup").addEventListener("submit", function (event) {
      event.preventDefault();
      if (document.getElementById("step-1").hidden) submitSignup();
      else if (validateStep1()) showStep(2);
    });
    if (step === 2 && validName(load().name)) showStep(2);
    else showStep(1);
  }

  function validateStep1() {
    var state = readContact("");
    var issue = contactIssue(state, true);
    showError("form-error", issue ? issue.message : "");
    markField("", issue);
    return !issue;
  }

  function priceIssue(state) {
    if (state.priceMin && state.priceMax && state.priceMin > state.priceMax) {
      return "The minimum price needs to be lower than the maximum.";
    }
    return "";
  }

  function submitSignup() {
    ["priceMin", "priceMax"].forEach(function (key) {
      var input = document.querySelector('#step-2 [data-money="' + key + '"]');
      if (!input) return;
      var state = load();
      state[key] = parseMoney(input.value);
      save(state);
    });
    var state = load();
    var priceMessage = priceIssue(state);
    if (priceMessage) {
      showError("step2-error", priceMessage);
      return;
    }
    var button = document.getElementById("submit-alerts");
    button.disabled = true;
    button.textContent = "Sending…";
    showError("step2-error", "");
    postLead(buildPayload("signup")).then(function () {
      var next = load();
      next.signed = true;
      save(next);
      if (!next.budgetMonthly || next.budgetPosted || digits(next.phone).length < 10) return null;
      return postLead(buildPayload("budget")).then(function () {
        var posted = load();
        posted.budgetPosted = true;
        save(posted);
      }).catch(function () { /* the signup row already has the budget figures */ });
    }).then(function () {
      try { sessionStorage.removeItem("buyer-hub-step"); } catch (e) { /* ignore */ }
      location.href = "thanks.html";
    }).catch(function () {
      button.disabled = false;
      button.textContent = "Start my alerts";
      showError("step2-error", "We couldn't send that. Please check your connection and try again.");
    });
  }

  function townBand(townPrice, price) {
    var ratio = townPrice / price;
    if (ratio < 0.9) return "more";
    if (ratio <= 1.05) return "in";
    if (ratio <= 1.2) return "stretch";
    return "above";
  }

  function renderBands(result) {
    var host = document.getElementById("bands");
    if (!host) return;
    var groups = [
      { id: "in", label: "In range", range: compact(result.min) + " to " + compact(result.max), dot: "" },
      { id: "stretch", label: "A stretch", range: compact(result.max) + " to " + compact(result.stretch), dot: "gold" },
      { id: "more", label: "More room", range: "Below " + compact(result.min), dot: "slate" },
      { id: "above", label: "Above this range", range: "Over " + compact(result.stretch), dot: "gold" },
    ];
    host.innerHTML = "";
    groups.forEach(function (group) {
      var towns = TOWNS.filter(function (town) { return townBand(town.price, result.price) === group.id; });
      if (!towns.length) return;
      var block = document.createElement("div");
      block.className = "band";
      var head = document.createElement("div");
      head.className = "band-h";
      head.innerHTML = '<i class="dot ' + group.dot + '"></i><b>' + group.label + "</b><span>" + group.range + "</span>";
      block.appendChild(head);
      towns.forEach(function (town) {
        var row = document.createElement("div");
        row.className = "town";
        row.innerHTML = "<b></b><span></span>";
        row.querySelector("b").textContent = town.name;
        row.querySelector("span").textContent = town.home;
        block.appendChild(row);
      });
      host.appendChild(block);
    });
  }

  function initBudget() {
    var params = new URLSearchParams(location.search);
    var from = params.get("from") === "signup.html" ? "signup.html" : "index.html";
    var back = document.getElementById("back");
    if (back) back.setAttribute("href", from);
    var input = document.getElementById("monthly");
    var about = document.getElementById("about");
    var button = document.getElementById("use-range");
    var state = load();
    if (state.budgetMonthly) input.value = money(state.budgetMonthly);

    function paint() {
      var monthly = parseMoney(input.value);
      if (!monthly || monthly < 500 || monthly > 20000) {
        about.hidden = true;
        document.getElementById("bands").innerHTML = "";
        button.disabled = true;
        button.textContent = "Use this range for my alerts";
        showError("budget-error", monthly ? "Enter a monthly payment between $500 and $20,000." : "");
        return null;
      }
      var result = estimate(monthly);
      about.hidden = false;
      about.textContent = "About " + money(result.price);
      renderBands(result);
      button.disabled = false;
      button.textContent = "Use this range for my alerts (" + compact(result.min) + " to " + compact(result.max) + ")";
      showError("budget-error", "");
      return result;
    }

    input.addEventListener("input", paint);
    input.addEventListener("focus", function () {
      var amount = parseMoney(input.value);
      if (amount) input.value = String(amount);
    });
    input.addEventListener("blur", function () {
      var amount = parseMoney(input.value);
      if (amount) input.value = money(amount);
    });
    button.addEventListener("click", function () {
      var result = paint();
      if (!result) return;
      var next = load();
      next.budgetMonthly = parseMoney(input.value);
      next.budgetPrice = result.price;
      next.budgetMin = result.min;
      next.budgetMax = result.max;
      next.priceMin = result.min;
      next.priceMax = result.max;
      save(next);
      var go = function () {
        if (from === "signup.html") {
          try { sessionStorage.setItem("buyer-hub-step", "2"); } catch (e) { /* ignore */ }
        }
        location.href = from;
      };
      if (digits(next.phone).length === 10 && !next.budgetPosted) {
        button.disabled = true;
        postLead(buildPayload("budget")).then(function () {
          var posted = load();
          posted.budgetPosted = true;
          save(posted);
        }).then(go).catch(go);
      } else go();
    });
    paint();
  }

  function upcomingDays() {
    var today = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    var now = {};
    today.forEach(function (part) { now[part.type] = part.value; });
    var days = [];
    var offset = 1;
    while (days.length < 5 && offset < 14) {
      var when = new Date(Date.UTC(Number(now.year), Number(now.month) - 1, Number(now.day) + offset));
      var parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "UTC",
        weekday: "short",
        month: "short",
        day: "numeric",
      }).formatToParts(when);
      var bag = {};
      parts.forEach(function (part) { bag[part.type] = part.value; });
      if (bag.weekday !== "Sun") {
        days.push({ weekday: bag.weekday, day: bag.day, label: bag.weekday + " " + bag.month + " " + bag.day });
      }
      offset += 1;
    }
    return days;
  }

  function initCall() {
    var close = document.getElementById("close");
    if (close && document.referrer && document.referrer.indexOf("/buy/") >= 0) {
      try {
        var back = new URL(document.referrer);
        if (back.origin === location.origin) close.setAttribute("href", document.referrer);
      } catch (e) { /* keep index */ }
    }
    fillContact("call-");
    var phone = document.getElementById("call-phone");
    phone.addEventListener("blur", function () { phone.value = formatPhone(phone.value); });
    var days = upcomingDays();
    var state = load();
    if (!state.callDay) state.callDay = days[0].label;
    if (!state.callTime) state.callTime = "Afternoon";
    save(state);
    var host = document.getElementById("days");
    days.forEach(function (day) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "chip day";
      button.setAttribute("data-day", day.label);
      button.innerHTML = "<small></small><b></b>";
      button.querySelector("small").textContent = day.weekday;
      button.querySelector("b").textContent = day.day;
      host.appendChild(button);
    });
    function paintDays() {
      var current = load();
      host.querySelectorAll("[data-day]").forEach(function (button) {
        button.setAttribute("aria-pressed", button.getAttribute("data-day") === current.callDay ? "true" : "false");
      });
      document.querySelectorAll("[data-time]").forEach(function (button) {
        button.setAttribute("aria-pressed", button.getAttribute("data-time") === current.callTime ? "true" : "false");
      });
    }
    host.addEventListener("click", function (event) {
      var button = event.target.closest("[data-day]");
      if (!button) return;
      var next = load();
      next.callDay = button.getAttribute("data-day");
      save(next);
      paintDays();
    });
    document.getElementById("times").addEventListener("click", function (event) {
      var button = event.target.closest("[data-time]");
      if (!button) return;
      var next = load();
      next.callTime = button.getAttribute("data-time");
      save(next);
      paintDays();
    });
    paintDays();
    document.getElementById("call-form").addEventListener("submit", function (event) {
      event.preventDefault();
      var next = readContact("call-");
      var issue = contactIssue(next, false);
      if (!next.callDay || !next.callTime) issue = issue || { field: "phone", message: "Choose a day and a time." };
      showError("call-error", issue ? issue.message : "");
      markField("call-", issue);
      if (issue) return;
      var button = document.getElementById("request-call");
      button.disabled = true;
      button.textContent = "Sending…";
      postLead(buildPayload("discovery")).then(function () {
        document.getElementById("call-form").hidden = true;
        document.getElementById("booked").hidden = false;
        document.getElementById("booked-when").textContent = next.callDay + " · " + next.callTime;
      }).catch(function () {
        button.disabled = false;
        button.textContent = "Request my call";
        showError("call-error", "We couldn't send that. Please check your connection and try again.");
      });
    });
  }

  function searchPrice(state) {
    if (state.budgetPrice) return state.budgetPrice;
    if (state.priceMin && state.priceMax) return Math.round((Number(state.priceMin) + Number(state.priceMax)) / 2);
    return state.priceMax || state.priceMin || null;
  }

  function initGuide() {
    var state = load();
    var price = searchPrice(state);
    var input = document.getElementById("ws-price");
    var cap = document.getElementById("from-search");
    if (price && input && !input.value) {
      input.value = money(price);
      if (cap) cap.hidden = false;
    }
    function amount(id) { return parseMoney(document.getElementById(id).value) || 0; }
    function paintTotal() {
      var down = amount("ws-down");
      var closing = amount("ws-close");
      var total = document.getElementById("ws-total");
      if (!down && !closing) total.textContent = "$0";
      else total.textContent = money(down + closing);
    }
    ["ws-down", "ws-close", "ws-price"].forEach(function (id) {
      var field = document.getElementById(id);
      field.addEventListener("focus", function () {
        var value = parseMoney(field.value);
        if (value) field.value = String(value);
      });
      field.addEventListener("blur", function () {
        var value = parseMoney(field.value);
        field.value = value ? money(value) : "";
        paintTotal();
      });
      field.addEventListener("input", paintTotal);
    });
    paintTotal();

    var questions = document.querySelectorAll("[data-quiz]");
    function paintQuiz() {
      var answers = load().quiz || {};
      var answered = 0;
      questions.forEach(function (block) {
        var key = block.getAttribute("data-quiz");
        block.querySelectorAll("button").forEach(function (button) {
          var on = answers[key] === button.getAttribute("data-answer");
          button.setAttribute("aria-pressed", on ? "true" : "false");
        });
        if (answers[key]) answered += 1;
      });
      var bar = document.getElementById("quiz-bar");
      if (bar) bar.style.width = (answered / 4 * 100) + "%";
      var result = document.getElementById("quiz-result");
      if (!result) return;
      if (answered < 4) { result.hidden = true; return; }
      var score = 0;
      Object.keys(answers).forEach(function (key) {
        if (answers[key] === "Yes") score += 2;
        else if (answers[key] === "Sort of") score += 1;
      });
      result.hidden = false;
      if (score >= 6) result.textContent = "You're in good shape. The stops above are here whenever you want them.";
      else if (score >= 3) result.textContent = "You're on your way. Take the stops one at a time.";
      else result.textContent = "You're getting started. That's a fine place to begin.";
    }
    questions.forEach(function (block) {
      block.addEventListener("click", function (event) {
        var button = event.target.closest("[data-answer]");
        if (!button) return;
        var next = load();
        next.quiz[block.getAttribute("data-quiz")] = button.getAttribute("data-answer");
        save(next);
        paintQuiz();
      });
    });
    paintQuiz();

    var textButton = document.getElementById("text-link");
    if (textButton) {
      textButton.addEventListener("click", function () {
        var current = load();
        var note = document.getElementById("text-note");
        if (current.signed && current.sms && digits(current.phone).length === 10) {
          note.hidden = false;
          note.textContent = "Your Buyer Guide link is on its way by text to the number you gave us.";
          return;
        }
        location.href = "signup.html";
      });
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    captureUtm();
    var page = document.body.getAttribute("data-page");
    if (page === "landing") initLanding();
    else if (page === "signup") initSignup();
    else if (page === "budget") initBudget();
    else if (page === "call") initCall();
    else if (page === "guide") initGuide();
  });

  window.BuyerHub = {
    load: load,
    save: save,
    buildPayload: buildPayload,
    estimate: estimate,
    postLead: postLead,
    money: money,
    notesFor: notesFor,
    SIGNUP_CONSENT: SIGNUP_CONSENT,
    DISCOVERY_CONSENT: DISCOVERY_CONSENT,
  };
})();
