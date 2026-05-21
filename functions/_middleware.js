// Cloudflare Pages middleware: 301-redirect the old shared *.pages.dev
// production URL to the canonical custom domain, so links and search ranking
// consolidate there (and X stops seeing a low-trust shared-subdomain link).
//
// Only the EXACT old production host is redirected — preview deploys live at
// hash.et-phone-home.pages.dev and must keep working, so they pass through.

export const OLD_HOST = "et-phone-home.pages.dev";
export const CANONICAL_HOST = "ufos.withkate.ai";

/**
 * Returns the absolute URL to 301-redirect to, or null to pass the request
 * through unchanged. Pure (no Cloudflare globals) so it's unit-testable.
 */
export function canonicalRedirect(requestUrl) {
  const url = new URL(requestUrl);
  if (url.hostname !== OLD_HOST) return null;
  url.hostname = CANONICAL_HOST;
  url.port = "";
  return url.toString();
}

export const onRequest = (context) => {
  const target = canonicalRedirect(context.request.url);
  return target ? Response.redirect(target, 301) : context.next();
};
