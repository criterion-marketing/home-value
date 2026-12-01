/**
 * Postcard personalization and the trailing lead columns for the home-value page.
 *
 * The live web app already answers every GET with
 * {"ok":true,"service":"criterion-home-value-leads"} and accepts lead POSTs.
 * This file is the change to deploy on that same script. Do not create a
 * second web app. The /exec URL in site.config.js must stay the same.
 *
 * Deploy
 * 1. Open the Apps Script project bound to the Criterion Home Value Leads
 *    spreadsheet (the project behind the current /exec URL).
 * 2. Add a tab named Homes on that spreadsheet. Row 1 headers, exactly:
 *      id | code | first_name | street | city | state | sketch
 *    id     MLS number used by ?id= on the postcard (mailer-expired, mailer-canceled, /m/ links).
 *    code   per-card code used by /v/{code}.
 *    sketch optional https URL of a pencil sketch. Blank uses the generic sketch.
 *    Do not put agent emails, owner emails, or phone numbers on this tab.
 *    The lookup below never returns any column except the six display fields.
 * 3. Paste lookupHomeResponse_, findHome_, and homeValueExtraCells_ into the project.
 * 4. In doGet(e), before the health-check return, add:
 *      var lookup = lookupHomeResponse_(e);
 *      if (lookup) return lookup;
 *    Leave action=refresh, action=likehit, and the health-check return in place.
 * 5. On the Web Submissions tab, append these headers after the existing zip column,
 *    in this order, and do not insert them earlier:
 *      id | code | submitted_at | form_step
 *    Where the row is written, append homeValueExtraCells_(body) after zip.
 *    Page 1 sends form_step "request" and omits phone and email when blank.
 *    Page 2 sends form_step "contact" with a phone, an email, or both.
 *    An email-only row has no phone property. Do not treat that as phone_invalid.
 *    sms_consent stays the text opt-in: true = yes, false = no.
 * 5b. Replace validate_ with the function at the bottom of this file.
 *    The old check returned phone_invalid whenever phone was missing or "".
 * 6. Deploy > Manage deployments > Edit (pencil) on the existing web app >
 *    Version: New version > Deploy.
 *    Execute as: Me. Who has access: Anyone.
 *
 * Until this is deployed, the page still POSTs leads the same way. Lookup
 * falls back to the generic "Hi there," page. id and code are on the POST
 * already; they show up in the sheet only after step 5.
 */

var HOMES_TAB = "Homes";

/**
 * @return {GoogleAppsScript.Content.TextOutput|null}
 *   null tells doGet to keep its existing response.
 */
function lookupHomeResponse_(e) {
  var params = (e && e.parameter) || {};
  if (String(params.action || "") !== "lookup") return null;
  var id = String(params.id || "").trim();
  var code = String(params.code || "").trim();
  var home = (id || code) ? findHome_(id, code) : null;
  var body = home
    ? {
        ok: true,
        found: true,
        first_name: home.first_name,
        street: home.street,
        city: home.city,
        state: home.state,
        sketch: home.sketch
      }
    : { ok: true, found: false };
  return ContentService
    .createTextOutput(JSON.stringify(body))
    .setMimeType(ContentService.MimeType.JSON);
}

function findHome_(id, code) {
  var sheet = SpreadsheetApp.getActive().getSheetByName(HOMES_TAB);
  if (!sheet) return null;
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return null;
  var header = values[0].map(function (cell) {
    return String(cell || "").trim().toLowerCase();
  });
  function col(name) { return header.indexOf(name); }
  var idCol = col("id");
  var codeCol = col("code");
  var firstCol = col("first_name");
  var streetCol = col("street");
  var cityCol = col("city");
  var stateCol = col("state");
  var sketchCol = col("sketch");
  var wantId = id.toLowerCase();
  var wantCode = code.toLowerCase();
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var rowId = idCol >= 0 ? String(row[idCol] || "").trim().toLowerCase() : "";
    var rowCode = codeCol >= 0 ? String(row[codeCol] || "").trim().toLowerCase() : "";
    if (!(wantId && rowId === wantId) && !(wantCode && rowCode === wantCode)) continue;
    var sketch = sketchCol >= 0 ? String(row[sketchCol] || "").trim() : "";
    if (!/^https:\/\//i.test(sketch)) sketch = "";
    return {
      first_name: firstCol >= 0 ? String(row[firstCol] || "").trim() : "",
      street: streetCol >= 0 ? String(row[streetCol] || "").trim() : "",
      city: cityCol >= 0 ? String(row[cityCol] || "").trim() : "",
      state: stateCol >= 0 ? String(row[stateCol] || "").trim() : "",
      sketch: sketch
    };
  }
  return null;
}

/**
 * Four cells to append after zip. `body` is the parsed POST JSON.
 * @return {Array}
 */
function homeValueExtraCells_(body) {
  body = body || {};
  var when = body.submitted_at ? new Date(body.submitted_at) : new Date();
  if (isNaN(when.getTime())) when = new Date();
  return [
    body.id || "",
    body.code || "",
    when,
    body.form_step || ""
  ];
}

/**
 * Replace the existing validate_. Call it from doPost before appending a row.
 *
 * Old behavior (remove this):
 *   var digits = String(body.phone || "").replace(/\D/g, "");
 *   if (digits.length < 10) return { ok: false, error: "phone_invalid" };
 * That rejects an email-only page-2 row, because the page no longer sends phone: "".
 *
 * New behavior: a present phone must be valid, and a present email must be valid.
 * form_step "contact" needs at least one of them. form_step "request" may have neither.
 * A missing phone is not phone_invalid when the email is valid.
 */
function validate_(body) {
  body = body || {};
  var step = String(body.form_step || "");
  var phoneRaw = body.phone == null ? "" : String(body.phone).trim();
  var emailRaw = body.email == null ? "" : String(body.email).trim();
  var digits = phoneRaw.replace(/\D/g, "");
  var phoneOk = digits.length >= 10 && digits.length <= 15 && phoneRaw.length <= 30;
  var emailOk = emailRaw.length <= 255 && /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(emailRaw);

  if (phoneRaw && !phoneOk) return { ok: false, error: "phone_invalid" };
  if (emailRaw && !emailOk) return { ok: false, error: "email_invalid" };
  if (step === "contact" && !phoneOk && !emailOk) return { ok: false, error: "phone_invalid" };
  return { ok: true };
}

/**
 * Optional. The business card page (/card/) already stores its tag and answers
 * in the existing columns: src is "Business Card QR", and notes is
 * "Intent: … | Area: … | …". These two cells are only for dedicated columns.
 *
 * Append headers after form_step, in this order, and do not insert them earlier:
 *   card_intent | card_answers
 * Where the row is written, append cardExtraCells_(body) after form_step.
 * Home-value and buyer-guide rows leave both blank. Do not reorder earlier columns.
 *
 * @return {Array}
 */
function cardExtraCells_(body) {
  body = body || {};
  return [body.card_intent || "", body.card_answers || ""];
}
