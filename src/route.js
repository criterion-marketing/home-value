const CODE_RE = /^[A-Za-z0-9_-]{1,64}$/;

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Read the public URL. Query links (`?src=&id=`) and `/v/{code}` cards both
 * land on this page. GitHub Pages serves unknown paths from 404.html, which
 * is the built index, so the path is still available to the script.
 */
export function parseRoute(href, base = "/home-value/") {
  const url = new URL(href, "https://criterion-marketing.github.io");
  const prefix = base.endsWith("/") ? base : `${base}/`;
  let path = url.pathname;
  if (path === prefix.slice(0, -1)) path = "";
  else if (path.startsWith(prefix)) path = path.slice(prefix.length);
  else path = path.replace(/^\//, "");
  path = path.replace(/\/+$/, "");
  if (path === "index.html") path = "";

  let code = "";
  let screen = "request";
  const card = path.match(/^v\/([^/]+?)(?:\/thanks)?$/);
  if (card) {
    const raw = safeDecode(card[1]);
    if (CODE_RE.test(raw)) code = raw;
    if (path.endsWith("/thanks")) screen = "contact";
  } else if (path === "thanks") {
    screen = "contact";
  }

  const queryCode = (url.searchParams.get("code") ?? "").trim();
  if (!code && CODE_RE.test(queryCode)) code = queryCode;

  const id = (url.searchParams.get("id") ?? "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 80);

  return { screen, id, code, params: url.searchParams };
}

export function contactPath(base, code) {
  const prefix = base.endsWith("/") ? base : `${base}/`;
  if (code && CODE_RE.test(code)) return `${prefix}v/${encodeURIComponent(code)}/thanks`;
  return `${prefix}thanks`;
}
