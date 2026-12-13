// T17: the headers CloudFront adds to the app, read from the deployed page.
const EXPECTED = {
  "content-security-policy": /(^|; )frame-ancestors 'none'(;|$)/,
  "strict-transport-security": /max-age=31536000/,
  "x-content-type-options": /^nosniff$/,
  "referrer-policy": /^strict-origin-when-cross-origin$/,
};

export async function checkHeaders(fetch, url) {
  const { status, headers } = await fetch(url);
  const wrong = Object.entries(EXPECTED)
    .filter(([name, value]) => !value.test(headers.get(name) ?? ""))
    .map(([name]) => name);
  return {
    isHealthy: status === 200 && wrong.length === 0,
    summary: `${url}: status ${status}, wrong or missing headers: ${wrong.join(", ") || "none"}`,
  };
}
