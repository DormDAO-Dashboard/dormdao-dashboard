"use client";
import { useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, Mail, Search, XCircle } from "lucide-react";
import type { DiagnoseResult, RecipientDiagnosis, ResendEvent } from "@/lib/email-diagnostics";

const GOOD_EVENTS: ResendEvent[] = ["delivered", "opened", "clicked"];
const BAD_EVENTS: ResendEvent[] = ["bounced", "complained", "failed", "suppressed", "canceled"];

function eventClass(e: ResendEvent): string {
  if (GOOD_EVENTS.includes(e)) return "text-primary";
  if (BAD_EVENTS.includes(e)) return "text-danger";
  return "text-yellow-700 dark:text-yellow-400";
}

function TestSend({ match }: { match: RecipientDiagnosis }) {
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<{ id: string; to: string } | null>(null);
  const [status, setStatus] = useState<ResendEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const polls = useRef(0);

  // Poll Resend for the delivery outcome — "sent" means accepted by Resend,
  // "delivered" means the recipient's mail server took it.
  useEffect(() => {
    if (!sent) return;
    polls.current = 0;
    let cancelled = false;
    async function poll() {
      if (cancelled || !sent) return;
      polls.current += 1;
      try {
        const res = await fetch(`/api/admin/email-test?id=${encodeURIComponent(sent.id)}`);
        const data = await res.json() as { lastEvent?: ResendEvent; error?: string };
        if (data.lastEvent) setStatus(data.lastEvent);
        const settled = data.lastEvent && (GOOD_EVENTS.includes(data.lastEvent) || BAD_EVENTS.includes(data.lastEvent));
        if (!settled && polls.current < 12) setTimeout(poll, 4000);
      } catch {
        if (polls.current < 12) setTimeout(poll, 4000);
      }
    }
    const t = setTimeout(poll, 2500);
    return () => { cancelled = true; clearTimeout(t); };
  }, [sent]);

  async function send() {
    setSending(true);
    setError(null);
    setSent(null);
    setStatus(null);
    try {
      const res = await fetch("/api/admin/email-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: match.userId, action: "send" }),
      });
      const data = await res.json() as { id?: string; to?: string; error?: string };
      if (!res.ok || !data.id || !data.to) throw new Error(data.error ?? "Failed to send");
      setSent({ id: data.id, to: data.to });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={send}
        disabled={sending || !match.email || match.email.endsWith("@wallet.dormdao.io")}
        className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-primary text-white disabled:opacity-50"
      >
        {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />}
        Send test email
      </button>
      {sent && (
        <p className="text-xs text-gray-700 dark:text-gray-400">
          Sent to <strong className="text-gray-900 dark:text-white">{sent.to}</strong> — delivery status:{" "}
          {status ? (
            <strong className={eventClass(status)}>{status}</strong>
          ) : (
            <span className="inline-flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin" />checking…</span>
          )}
          {status && GOOD_EVENTS.includes(status) && " — their mail server accepted it. Ask them to check inbox and spam."}
          {status && BAD_EVENTS.includes(status) && " — Resend couldn't deliver it. Check Emails → Suppressions in the Resend dashboard."}
        </p>
      )}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}

function MatchCard({ match, onReenabled }: { match: RecipientDiagnosis; onReenabled: () => void }) {
  const [reenabling, setReenabling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function reenable() {
    setReenabling(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/email-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: match.userId, action: "reenable" }),
      });
      const data = await res.json() as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Failed to update");
      onReenabled();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setReenabling(false);
    }
  }

  const adminLabel = match.isEnvAdmin && match.isDormAdmin
    ? "Admin (env + dorm_admin)"
    : match.isEnvAdmin ? "Admin (env-configured)" : match.isDormAdmin ? "Admin (dorm_admin)" : (match.role ?? "member");

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-800 p-4 flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">{match.displayName ?? "(no display name)"}</p>
          <p className="text-xs text-gray-700 dark:text-gray-400 break-all">{match.email ?? "(no email)"}</p>
          <p className="text-xs text-gray-700 dark:text-gray-400 mt-0.5">
            {adminLabel}
            {match.school ? ` · ${match.school}` : ""}
            {match.provider ? ` · signs in with ${match.provider}` : ""}
            {match.lastSignInAt ? ` · last sign-in ${new Date(match.lastSignInAt).toLocaleDateString()}` : ""}
          </p>
        </div>
        <span className={`shrink-0 inline-flex items-center gap-1 text-xs font-semibold ${match.receivesProposalEmails ? "text-primary" : "text-danger"}`}>
          {match.receivesProposalEmails ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
          {match.receivesProposalEmails ? "On proposal email list" : "Not on proposal email list"}
        </span>
      </div>

      {match.problems.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {match.problems.map((p) => (
            <li key={p} className="flex items-start gap-2 text-xs text-gray-700 dark:text-gray-300">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-yellow-600 dark:text-yellow-400" />
              {p}
            </li>
          ))}
        </ul>
      )}

      {match.voteReminderEmails === false && (
        <button
          type="button"
          onClick={reenable}
          disabled={reenabling}
          className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-gray-300 dark:border-gray-700 text-gray-900 dark:text-white disabled:opacity-50"
        >
          {reenabling && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          Re-enable emails
        </button>
      )}
      {error && <p className="text-xs text-danger">{error}</p>}

      <div>
        <p className="text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">Recent emails Resend sent to this address</p>
        {match.recentEmails === null ? (
          <p className="text-xs text-gray-700 dark:text-gray-400">Couldn&apos;t read Resend&apos;s send history.</p>
        ) : match.recentEmails.length === 0 ? (
          <p className="text-xs text-gray-700 dark:text-gray-400">None in the last ~300 sends.</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {match.recentEmails.map((e) => (
              <li key={e.id} className="flex items-baseline justify-between gap-3 text-xs">
                <span className="min-w-0 truncate text-gray-900 dark:text-white">{e.subject}</span>
                <span className="shrink-0 text-gray-700 dark:text-gray-400">
                  {new Date(e.createdAt).toLocaleDateString()} · <strong className={eventClass(e.lastEvent)}>{e.lastEvent}</strong>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <TestSend match={match} />
    </div>
  );
}

export function AdminEmailTestSection() {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<DiagnoseResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function search(e?: React.FormEvent) {
    e?.preventDefault();
    if (query.trim().length < 2) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/email-test?q=${encodeURIComponent(query.trim())}`);
      const data = await res.json() as DiagnoseResult & { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Lookup failed");
      setResult(data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-[#111] overflow-hidden">
      <div className="px-5 py-4 border-b border-gray-200 dark:border-gray-800">
        <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-200">Email Delivery Test</h2>
      </div>

      <div className="p-5 flex flex-col gap-4">
        <p className="text-xs text-gray-700 dark:text-gray-400 max-w-xl">
          Look someone up by name or email to see whether they&apos;re on the list for proposal emails
          (Proposal posted, 12 hours left, Passed/Failed), why not if they aren&apos;t, and what happened
          to recent emails sent to them. Then send them a test email and watch whether it&apos;s delivered.
        </p>

        <form onSubmit={search} className="flex gap-2">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. Zack or zack@…"
            className="flex-1 min-w-0 px-3 py-2 rounded-lg text-sm border border-gray-300 dark:border-gray-700 bg-white dark:bg-[#0a0a0a] text-gray-900 dark:text-white"
          />
          <button
            type="submit"
            disabled={loading || query.trim().length < 2}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-semibold bg-primary text-white disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            Check
          </button>
        </form>

        {error && (
          <div className="flex items-start gap-2 text-xs text-danger bg-danger/10 border border-danger/20 rounded-lg px-3 py-2">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            {error}
          </div>
        )}

        {result && (
          <div className="flex flex-col gap-3">
            {!result.domainVerified && (
              <div className="text-xs text-yellow-700 dark:text-yellow-400 bg-yellow-100 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-lg px-3 py-2">
                RESEND_DOMAIN_VERIFIED isn&apos;t &quot;true&quot;, so emails go out from Resend&apos;s sandbox address,
                which only delivers to the Resend account owner&apos;s own email.
              </div>
            )}
            {result.envAdminEmailsWithoutAccount.length > 0 && (
              <div className="text-xs text-yellow-700 dark:text-yellow-400 bg-yellow-100 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-lg px-3 py-2">
                Admin emails in ADMIN_EMAIL/ADMIN_EMAILS with no matching sign-in account (skipped on every send):{" "}
                <strong>{result.envAdminEmailsWithoutAccount.join(", ")}</strong>. If one of these is the person
                you&apos;re checking, they sign in with a different email than the one configured.
              </div>
            )}
            {result.matches.length === 0 ? (
              <p className="text-xs text-gray-700 dark:text-gray-400">No accounts match &quot;{query}&quot;.</p>
            ) : (
              result.matches.map((m) => <MatchCard key={m.userId} match={m} onReenabled={() => search()} />)
            )}
          </div>
        )}
      </div>
    </div>
  );
}
