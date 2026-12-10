// Cache-Control max-age (seconds) for Storage uploads written once to a
// unique path and never overwritten (upsert: false) — school photos, fund
// documents, execution screenshots. Browsers and Supabase's CDN can keep
// them for a year instead of re-pulling them, which counts against the
// project's cached-egress quota.
export const IMMUTABLE_UPLOAD_CACHE_SECONDS = "31536000";
