import { describe, expect, test } from "vitest";
import { avatarSrc, PUDGY_AVATARS } from "@/lib/penguins";

const BUCKET = "https://abc.supabase.co/storage/v1/object/public/pudgy-avatars";

describe("avatarSrc", () => {
  test("rewrites a legacy full-size PNG avatar to its small WebP copy", () => {
    expect(avatarSrc(`${BUCKET}/4455.png`)).toBe(`${BUCKET}/v2/4455.webp`);
  });

  test("leaves an already-optimized avatar unchanged", () => {
    expect(avatarSrc(`${BUCKET}/v2/30.webp`)).toBe(`${BUCKET}/v2/30.webp`);
  });

  test("leaves Google and other non-penguin URLs unchanged", () => {
    const google = "https://lh3.googleusercontent.com/a/abc=s96-c";
    expect(avatarSrc(google)).toBe(google);
  });

  test("passes null and undefined through", () => {
    expect(avatarSrc(null)).toBeNull();
    expect(avatarSrc(undefined)).toBeNull();
  });
});

describe("PUDGY_AVATARS", () => {
  test("picker offers the small WebP copies", () => {
    expect(PUDGY_AVATARS).toHaveLength(300);
    for (const a of PUDGY_AVATARS) expect(a.url).toMatch(new RegExp(`/pudgy-avatars/v2/${a.id}\\.webp$`));
  });
});
