const DEFAULT_TENANT_PORTAL_URL = 'https://siona-nesthub-staging-tenant.web.app';

function resolvePortalUrl(configuredUrl, fallbackUrl) {
  const candidate = String(configuredUrl ?? '').trim();
  if (!candidate) return fallbackUrl;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // Ignore placeholders and relative paths from misconfigured deployment env.
  }

  return fallbackUrl;
}

export const TENANT_PORTAL_URL = resolvePortalUrl(
  import.meta.env.VITE_TENANT_PORTAL_URL,
  DEFAULT_TENANT_PORTAL_URL,
);
