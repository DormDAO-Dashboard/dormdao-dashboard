// Self-hosted in Supabase Storage (public "pudgy-avatars" bucket) — was
// previously ipfs.io directly, which multiple users hit real failures
// against (Opera's built-in IPFS resolver breaking, Node/browser fetches
// hitting the gateway's rate limiting). See scripts/migrate-pudgy-avatars.mjs.
const BASE = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/pudgy-avatars`;

// The originals ({id}.png, ~300 KB each) are kept in the bucket, but the site
// serves 256px WebP copies under v2/ (~10–15 KB, cached for a year) — see
// scripts/optimize-pudgy-avatars.mjs. Full-size PNGs on every page were
// blowing through Supabase's cached-egress quota.
const OPTIMIZED_DIR = "v2";
const LEGACY_AVATAR = /\/pudgy-avatars\/(\d+)\.png$/;

export function optimizedAvatarUrl(id: number): string {
  return `${BASE}/${OPTIMIZED_DIR}/${id}.webp`;
}

// Profiles chosen before the switch still store the legacy .png URL; map it
// to the small copy at render time. Any other URL (Google, school photos)
// passes through unchanged.
export function avatarSrc(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.replace(LEGACY_AVATAR, `/pudgy-avatars/${OPTIMIZED_DIR}/$1.webp`);
}

// 300 IDs evenly spaced across the full 0–8887 collection
export const PUDGY_AVATARS = [
     0,  30,  59,  89, 119, 149, 178, 208, 238, 267,
   297, 327, 356, 386, 416, 446, 475, 505, 535, 564,
   594, 624, 653, 683, 713, 743, 772, 802, 832, 861,
   891, 921, 950, 980,1010,1040,1069,1099,1129,1158,
  1188,1218,1247,1277,1307,1337,1366,1396,1426,1455,
  1485,1515,1544,1574,1604,1634,1663,1693,1723,1752,
  1782,1812,1841,1871,1901,1931,1960,1990,2020,2049,
  2079,2109,2138,2168,2198,2228,2257,2287,2317,2346,
  2376,2406,2435,2465,2495,2525,2554,2584,2614,2643,
  2673,2703,2732,2762,2792,2822,2851,2881,2911,2940,
  2970,3000,3029,3059,3089,3119,3148,3178,3208,3237,
  3267,3297,3326,3356,3386,3416,3445,3475,3505,3534,
  3564,3594,3623,3653,3683,3713,3742,3772,3802,3831,
  3861,3891,3920,3950,3980,4010,4039,4069,4099,4128,
  4158,4188,4217,4247,4277,4307,4336,4366,4396,4425,
  4455,4485,4514,4544,4574,4604,4633,4663,4693,4722,
  4752,4782,4811,4841,4871,4901,4930,4960,4990,5019,
  5049,5079,5108,5138,5168,5198,5227,5257,5287,5316,
  5346,5376,5405,5435,5465,5495,5524,5554,5584,5613,
  5643,5673,5702,5732,5762,5792,5821,5851,5881,5910,
  5940,5970,5999,6029,6059,6089,6118,6148,6178,6207,
  6237,6267,6296,6326,6356,6386,6415,6445,6475,6504,
  6534,6564,6593,6623,6653,6683,6712,6742,6772,6801,
  6831,6861,6890,6920,6950,6980,7009,7039,7069,7098,
  7128,7158,7187,7217,7247,7277,7306,7336,7366,7395,
  7425,7455,7484,7514,7544,7574,7603,7633,7663,7692,
  7722,7752,7781,7811,7841,7871,7900,7930,7960,7989,
  8019,8049,8078,8108,8138,8168,8197,8227,8257,8286,
  8316,8346,8375,8405,8435,8465,8494,8524,8554,8583,
  8613,8643,8672,8702,8732,8762,8791,8821,8851,8880,
].map((id) => ({
  id,
  url: optimizedAvatarUrl(id),
  label: `Pudgy #${id}`,
}));
