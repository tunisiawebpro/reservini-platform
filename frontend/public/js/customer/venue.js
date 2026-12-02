// The venue code comes from the short link (/r/<code>) or, for older links, from ?slug=<code>.
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function venueFromLocation(pathname, search = "") {
  let raw = new URLSearchParams(search).get("slug");
  if (!raw) {
    const m = /^\/r\/([^/]+)\/?$/.exec(pathname);
    if (m) {
      try {
        raw = decodeURIComponent(m[1]);
      } catch {
        raw = "";
      }
    }
  }
  const code = String(raw ?? "")
    .trim()
    .toLowerCase();
  return code.length <= 60 && SLUG.test(code) ? code : "";
}
