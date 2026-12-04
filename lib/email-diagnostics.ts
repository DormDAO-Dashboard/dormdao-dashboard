import { Resend } from "resend";
import { createServiceClient } from "@/lib/supabase/server";
import { getAdminEmails } from "@/lib/admin-config";
import { SCHOOL_NAMES } from "@/lib/schoolData";
import {
  APP_URL,
  NOTIFICATIONS_EMAIL,
  buildTemplate,
  getAdminRecipients,
  listAllAuthUsers,
} from "@/lib/email";

// Server-only. Backs the "Email Delivery Test" panel on /admin/settings:
// explains, for one person, whether the proposal-email recipient resolution
// (getSchoolRecipients/getAdminRecipients in lib/email.ts) would include them
// and why not, what Resend says happened to the emails recently sent to
// them, and sends a one-off test email through the same from-address.

export type ResendEvent =
  | "bounced" | "canceled" | "clicked" | "complained" | "delivered" | "delivery_delayed"
  | "failed" | "opened" | "queued" | "scheduled" | "sent" | "suppressed";

export interface RecentEmail {
  id: string;
  subject: string;
  createdAt: string;
  lastEvent: ResendEvent;
}

export interface RecipientDiagnosis {
  userId: string;
  email: string | null;
  displayName: string | null;
  role: string | null;
  school: string | null;
  voteReminderEmails: boolean | null;
  isEnvAdmin: boolean;
  isDormAdmin: boolean;
  receivesProposalEmails: boolean;
  problems: string[];
  recentEmails: RecentEmail[] | null; // null when Resend couldn't be queried
  lastSignInAt: string | null;
  provider: string | null;
}

export interface DiagnoseResult {
  matches: RecipientDiagnosis[];
  // Admin emails from ADMIN_EMAIL/ADMIN_EMAILS that no auth account uses —
  // those admins are silently skipped by every send.
  envAdminEmailsWithoutAccount: string[];
  domainVerified: boolean;
}

function isWalletEmail(email: string | null | undefined): boolean {
  return !!email && email.endsWith("@wallet.dormdao.io");
}

// The latest sends Resend has a record of, account-wide (up to pages × 100),
// fetched once per diagnosis and filtered per address — Resend rate-limits
// to ~2 req/s, so one scan per match would trip it.
async function listRecentEmails(resend: Resend, pages = 3) {
  const all: { id: string; to: string[]; subject: string; created_at: string; last_event: ResendEvent }[] = [];
  let after: string | undefined;
  for (let i = 0; i < pages; i++) {
    const { data, error } = await resend.emails.list(after ? { limit: 100, after } : { limit: 100 });
    if (error || !data) throw new Error(error?.message ?? "Resend list failed");
    all.push(...data.data);
    if (!data.has_more || data.data.length === 0) break;
    after = data.data[data.data.length - 1].id;
  }
  return all;
}

export async function diagnoseRecipient(query: string): Promise<DiagnoseResult> {
  const q = query.trim().toLowerCase();
  const service = createServiceClient();
  const users = await listAllAuthUsers();
  const envAdmins = getAdminEmails();

  const envAdminEmailsWithoutAccount = envAdmins.filter(
    (a) => !users.some((u) => u.email?.toLowerCase() === a),
  );

  // Match on email or display name.
  const { data: nameRows } = await service
    .from("profiles")
    .select("id")
    .ilike("display_name", `%${q}%`)
    .limit(10);
  const nameIds = new Set((nameRows ?? []).map((r) => r.id as string));
  const matched = users
    .filter((u) => nameIds.has(u.id) || (u.email?.toLowerCase().includes(q) ?? false))
    .slice(0, 6);

  const ids = matched.map((u) => u.id);
  const { data: profileRows } = ids.length
    ? await service
        .from("profiles")
        .select("id, display_name, role, school, vote_reminder_emails, is_alumni, alumni_email_optin")
        .in("id", ids)
    : { data: [] };
  const profileById = new Map((profileRows ?? []).map((p) => [p.id as string, p]));

  const adminRecipientIds = new Set((await getAdminRecipients()).map((r) => r.userId));

  const apiKey = process.env.RESEND_API_KEY;
  let recentSends: Awaited<ReturnType<typeof listRecentEmails>> | null = null;
  if (apiKey && matched.length) {
    try {
      recentSends = await listRecentEmails(new Resend(apiKey));
    } catch {
      recentSends = null;
    }
  }

  const matches: RecipientDiagnosis[] = [];
  for (const u of matched) {
    const p = profileById.get(u.id) as
      | { display_name: string | null; role: string | null; school: string | null; vote_reminder_emails: boolean | null; is_alumni: boolean | null; alumni_email_optin: boolean | null }
      | undefined;
    const email = u.email ?? null;
    const isEnvAdmin = !!email && envAdmins.includes(email.toLowerCase());
    const isDormAdmin = p?.role === "dorm_admin";
    const isAdminRecipient = adminRecipientIds.has(u.id);
    const isSchoolMember = !!p?.school && (SCHOOL_NAMES as readonly string[]).includes(p.school);
    const memberOptedIn = p?.is_alumni ? p.alumni_email_optin === true : p?.vote_reminder_emails !== false;
    const receivesProposalEmails = isAdminRecipient || (isSchoolMember && memberOptedIn && !!email && !isWalletEmail(email));

    const problems: string[] = [];
    if (!email) problems.push("This account has no email address, so there's nowhere to send to.");
    else if (isWalletEmail(email)) problems.push(`Signs in with a crypto wallet — the account email (${email}) is a placeholder, and placeholders are always skipped. They need to sign in with Google (and that Google account needs the admin role) to get emails.`);
    if (!p) problems.push("No profile row exists for this account.");
    if (!isEnvAdmin && !isDormAdmin) problems.push("Not an admin on this account (role isn't dorm_admin and the email isn't in ADMIN_EMAIL/ADMIN_EMAILS), so they only get emails for their own school's proposals — not Main DAO or other schools.");
    if (p?.vote_reminder_emails === false) {
      problems.push(isEnvAdmin
        ? "Email notifications are turned off (unsubscribed). Env-configured admins are still sent to anyway."
        : "Email notifications are turned off — they clicked Unsubscribe in an email footer or turned off vote reminders on their profile. Use \"Re-enable emails\" below.");
    }

    let recentEmails: RecentEmail[] | null = null;
    if (recentSends && email && !isWalletEmail(email)) {
      const target = email.toLowerCase();
      recentEmails = recentSends
        .filter((e) => e.to.some((t) => t.toLowerCase() === target))
        .slice(0, 10)
        .map((e) => ({ id: e.id, subject: e.subject, createdAt: e.created_at, lastEvent: e.last_event }));
      const bad = recentEmails.find((e) => e.lastEvent === "suppressed" || e.lastEvent === "bounced" || e.lastEvent === "complained");
      if (bad) {
        problems.push(`Resend marked a recent email to this address as "${bad.lastEvent}". ${
          bad.lastEvent === "complained"
            ? "They (or their mail provider) reported an email as spam, so Resend now blocks this address."
            : "Resend is refusing to deliver to this address."
        } Remove it from the suppression list in the Resend dashboard (Emails → Suppressions).`);
      }
      if (receivesProposalEmails && recentEmails.length > 0 && recentEmails.every((e) => e.lastEvent === "delivered" || e.lastEvent === "opened" || e.lastEvent === "clicked")) {
        problems.push("Resend shows recent emails reached their inbox provider — if they don't see them, check their spam/promotions folders and any filters.");
      }
      if (receivesProposalEmails && recentEmails.length === 0) {
        problems.push("No emails to this address show up in Resend's recent send history, even though they should be included — check that the proposal emails are actually firing.");
      }
    }

    matches.push({
      userId: u.id,
      email,
      displayName: p?.display_name ?? null,
      role: p?.role ?? null,
      school: p?.school ?? null,
      voteReminderEmails: p?.vote_reminder_emails ?? null,
      isEnvAdmin,
      isDormAdmin,
      receivesProposalEmails,
      problems,
      recentEmails,
      lastSignInAt: u.last_sign_in_at ?? null,
      provider: (u.app_metadata?.provider as string | undefined) ?? null,
    });
  }

  return {
    matches,
    envAdminEmailsWithoutAccount,
    domainVerified: process.env.RESEND_DOMAIN_VERIFIED === "true",
  };
}

export async function sendTestEmail(userId: string, sentBy: string): Promise<{ id: string; to: string }> {
  const service = createServiceClient();
  const { data: { user }, error } = await service.auth.admin.getUserById(userId);
  if (error || !user) throw new Error("User not found");
  if (!user.email || isWalletEmail(user.email)) throw new Error("This account has no real email address to send to.");

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error("RESEND_API_KEY is not set");
  const resend = new Resend(apiKey);

  const sentAt = new Date().toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });
  const result = await resend.emails.send({
    from: NOTIFICATIONS_EMAIL,
    to: user.email,
    subject: "Dorm™ test notification",
    html: buildTemplate({
      title: "Test notification",
      bodyHtml: `<p style="font-size:14px;color:#374151;line-height:1.6">This is a test email from the Dorm™ admin panel, sent by ${sentBy} on ${sentAt} ET. It comes from the same address as proposal emails (Proposal posted, 12 hours left, Passed/Failed).</p>
        <p style="font-size:14px;color:#374151;line-height:1.6;margin-top:10px">If you're reading this, email delivery to you works. If proposal emails still land in spam, mark this one as "Not spam" and add ${NOTIFICATIONS_EMAIL} to your contacts.</p>`,
      cta: { label: "Open Dorm™ →", url: APP_URL },
      titleIcon: true,
    }),
  });
  if (result.error || !result.data) throw new Error(`Resend: ${result.error?.message ?? "send failed"}`);
  return { id: result.data.id, to: user.email };
}

export async function getEmailStatus(id: string): Promise<ResendEvent> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error("RESEND_API_KEY is not set");
  const { data, error } = await new Resend(apiKey).emails.get(id);
  if (error || !data) throw new Error(`Resend: ${error?.message ?? "lookup failed"}`);
  return data.last_event;
}

export async function reenableEmails(userId: string): Promise<void> {
  const service = createServiceClient();
  const { error } = await service
    .from("profiles")
    .update({ vote_reminder_emails: true })
    .eq("id", userId);
  if (error) throw new Error(error.message);
}
