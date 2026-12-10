const DEFAULT_TENANT_PORTAL_URL = 'https://nesthub-tenants.vercel.app';
const FIREBASE_TENANT_PORTAL_URL = 'https://nesthub.sionaglobal.com/tenant/login';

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
  typeof window !== 'undefined' && window.location.hostname === 'nesthub.sionaglobal.com'
    ? FIREBASE_TENANT_PORTAL_URL
    : DEFAULT_TENANT_PORTAL_URL,
);
