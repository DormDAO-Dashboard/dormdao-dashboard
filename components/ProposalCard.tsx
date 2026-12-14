"use client";
import { useState, useRef, useLayoutEffect } from "react";
import { Check, Clock, ChevronDown, ChevronUp, Lock, Loader2, ExternalLink, Trash2, FileText, Video, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { type Proposal, type ProposalDocument, deadlineLabel, votePercents, isActive } from "@/lib/proposals";
import type { SchoolColors } from "@/lib/schoolColors";
import { schoolDisplayName } from "@/lib/schoolData";
import { MAIN_DAO_SLUG } from "@/lib/main-dao";

interface Props {
  proposal: Proposal;
  colors: SchoolColors;
  isMember: boolean;
  isLoggedIn: boolean;
  isClubLeader: boolean;
  isAdmin?: boolean;
  memberCount: number;
  schoolName: string;
  onVote: (id: string, vote: "yes" | "no") => Promise<void>;
  votingInProgress: boolean;
  onExecuted?: (id: string) => void;
  onDelete?: (id: string) => Promise<void>;
}

const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  passed:   { label: "PASSED",   className: "bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-400 border border-green-200 dark:border-green-800" },
  rejected: { label: "REJECTED", className: "bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-800" },
  expired:  { label: "EXPIRED",  className: "bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-400 border border-gray-200 dark:border-gray-700" },
  active:   { label: "ACTIVE",   className: "bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800" },
  executed: { label: "EXECUTED", className: "bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-400 border border-purple-200 dark:border-purple-800" },
};

export function ProposalCard({
  proposal, colors, isMember, isLoggedIn, isClubLeader, isAdmin, memberCount, schoolName, onVote, votingInProgress, onExecuted, onDelete,
}: Props) {
  const [expanded, setExpanded] = useState(false);
  // Whether the clamped description is actually being visually cut off —
  // a character-count threshold doesn't track this (a short description
  // full of long words can still wrap to more than 3 lines in a narrow
  // card, showing the CSS ellipsis with no way to expand it, which is
  // exactly the "clicking the ... does nothing" bug).
  const [isTruncated, setIsTruncated] = useState(false);
  const descRef = useRef<HTMLParagraphElement>(null);

  useLayoutEffect(() => {
    const el = descRef.current;
    if (!el) return;
    const check = () => setIsTruncated(el.scrollHeight > el.clientHeight + 1);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    return () => observer.disconnect();
  }, [proposal.description]);
  const [showExecuteModal, setShowExecuteModal] = useState(false);
  const [executeTx, setExecuteTx] = useState("");
  const [tradeOutput, setTradeOutput] = useState("");
  const [executeNotes, setExecuteNotes] = useState("");
  const [executing, setExecuting] = useState(false);
  const [executeError, setExecuteError] = useState<string | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [viewingDoc, setViewingDoc] = useState<ProposalDocument | null>(null);

  const [showVoters, setShowVoters] = useState(false);
  const [voters, setVoters] = useState<{ id: string; display_name: string }[] | null>(null);
  const [votersLoading, setVotersLoading] = useState(false);
  const [votersError, setVotersError] = useState<string | null>(null);

  const [showOriginVote, setShowOriginVote] = useState(false);
  const hasOriginVote = proposal.origin_yes_votes != null && proposal.origin_no_votes != null;

  async function toggleVoters() {
    const next = !showVoters;
    setShowVoters(next);
    if (next && voters === null && !votersLoading) {
      setVotersLoading(true);
      setVotersError(null);
      try {
        const res = await fetch(`/api/proposals/${proposal.id}/voters`);
        const data = await res.json() as { voters?: { id: string; display_name: string }[]; error?: string };
        if (!res.ok) {
          setVotersError(data.error ?? "Failed to load voters");
        } else {
          setVoters(data.voters ?? []);
        }
      } catch {
        setVotersError("Network error — please try again");
      } finally {
        setVotersLoading(false);
      }
    }
  }

  const active = isActive(proposal);
  const { yesPct, noPct } = votePercents(proposal.yes_votes, proposal.no_votes);
  const totalVotes = proposal.yes_votes + proposal.no_votes;
  const origin = hasOriginVote
    ? votePercents(proposal.origin_yes_votes!, proposal.origin_no_votes!)
    : null;
  const originTotalVotes = (proposal.origin_yes_votes ?? 0) + (proposal.origin_no_votes ?? 0);
  const hasVoted = proposal.user_vote != null;
  const badge = STATUS_BADGE[proposal.status] ?? STATUS_BADGE.active;

  async function handleExecute(e: React.FormEvent) {
    e.preventDefault();
    setExecuteError(null);
    setExecuting(true);
    try {
      // FormData, not JSON — the endpoint now also accepts an optional
      // screenshot file (see the admin "Mark Filled" panel); this modal has
      // no file field, so it's just the text fields, but must speak the
      // same request shape either way.
      const fd = new FormData();
      fd.set("execution_tx", executeTx.trim());
      fd.set("trade_output", tradeOutput.trim());
      if (executeNotes.trim()) fd.set("execution_notes", executeNotes.trim());
      const res = await fetch(`/api/proposals/${proposal.id}/execute`, {
        method: "PATCH",
        body: fd,
      });
      const data = await res.json() as { error?: string };
      if (!res.ok) {
        setExecuteError(data.error ?? "Failed to mark as executed");
        return;
      }
      setShowExecuteModal(false);
      onExecuted?.(proposal.id);
    } catch {
      setExecuteError("Network error — please try again");
    } finally {
      setExecuting(false);
    }
  }

  async function handleDeleteConfirm() {
    if (!onDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await onDelete(proposal.id);
      setShowDeleteModal(false);
    } catch (err) {
      setDeleteError((err as Error).message);
    } finally {
      setDeleting(false);
    }
  }

  const inputClass =
    "w-full px-3 py-2 text-sm rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-primary/40";

  return (
    <>
      {/* h-full so every card fills its grid cell — VotingClient's grid
          gives all rows the same height, so all cards match in size. */}
      <div className="h-full rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/30 overflow-hidden flex flex-col">
        <div className="h-1 w-full shrink-0" style={{ backgroundColor: colors.primary }} />

        <div className="p-5 flex-1 flex flex-col">
          {/* Content wrapped as one block so its own spacing is unchanged by the flex column — the column only exists to push the footer to the card bottom. */}
          <div>
          {/* Header */}
          <div className="flex items-start justify-between gap-3 mb-3">
            <div className="min-w-0 flex-1">
              {/* Title is the headline — wraps (up to 3 lines, full title on
                  hover past that) rather than truncating to one line. */}
              <h3 title={proposal.title} className="font-bold text-lg leading-snug text-gray-900 dark:text-white break-words line-clamp-3 mb-1.5">
                {proposal.title}
              </h3>
              <div className="flex items-center gap-2 mb-1 flex-wrap">
                <span className="text-sm text-gray-700 dark:text-gray-400">{proposal.token_name}</span>
                <span className={cn(
                  "text-xs px-2 py-0.5 rounded font-medium",
                  proposal.proposal_type === "sell"
                    ? "bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-800"
                    : "bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-400 border border-green-200 dark:border-green-800"
                )}>
                  {proposal.proposal_type === "sell" ? "SELL" : "BUY"}
                </span>
                {!active && (
                  <span className={cn("text-xs px-2 py-0.5 rounded font-medium", badge.className)}>
                    {badge.label}
                  </span>
                )}
              </div>
              {proposal.recommended_size_eth != null && (
                <p className="text-sm font-medium text-gray-800 dark:text-gray-200 whitespace-nowrap">
                  {proposal.proposal_type === "sell" ? "Sell" : "Buy"} {proposal.recommended_size_eth} ETH
                </p>
              )}
            </div>
            {/* Capped at half the header and truncated, so a long ticker or
                target can never squeeze the title column. */}
            <div className="min-w-0 max-w-[50%] flex flex-col items-end gap-1 text-right">
              <span title={`$${proposal.token_ticker}`} className="block max-w-full truncate text-xs text-gray-700 dark:text-gray-400 font-mono">
                ${proposal.token_ticker}
              </span>
              {proposal.price_target != null && (
                <span className="block max-w-full truncate text-xs text-gray-700 dark:text-gray-400 font-mono">
                  Target ${proposal.price_target.toLocaleString()}
                </span>
              )}
            </div>
          </div>

          {/* Description */}
          {proposal.description && (
            <div className="mb-4">
              <p
                ref={descRef}
                onClick={() => { if (isTruncated) setExpanded(true); }}
                className={cn(
                  "text-sm text-gray-700 dark:text-gray-400 leading-relaxed",
                  !expanded && "line-clamp-3",
                  isTruncated && !expanded && "cursor-pointer"
                )}
              >
                {proposal.description}
              </p>
              {(isTruncated || expanded) && (
                <button
                  onClick={() => setExpanded((v) => !v)}
                  className="mt-1 text-xs text-gray-700 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300 flex items-center gap-1 transition-colors"
                >
                  {expanded
                    ? <><ChevronUp className="w-3 h-3" /> Show less</>
                    : <><ChevronDown className="w-3 h-3" /> Show more</>}
                </button>
              )}
            </div>
          )}

          {/* Execution details */}
          {proposal.status === "executed" && proposal.execution_tx && (
            <div className="mb-4 rounded-lg bg-purple-50 dark:bg-purple-900/10 border border-purple-200 dark:border-purple-800/30 px-4 py-3 space-y-1">
              <a
                href={proposal.execution_tx}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 text-xs text-purple-600 dark:text-purple-400 hover:text-purple-700 dark:hover:text-purple-300 transition-colors"
              >
                <ExternalLink className="w-3 h-3 shrink-0" />
                View on Etherscan
              </a>
              {proposal.execution_notes && (
                <p className="text-xs text-gray-700 dark:text-gray-400">{proposal.execution_notes}</p>
              )}
              {proposal.executed_at && (
                <p className="text-xs text-gray-700 dark:text-gray-400">
                  Executed {new Date(proposal.executed_at).toLocaleDateString()}
                </p>
              )}
            </div>
          )}

          {/* Vote tally bar */}
          <div className="mb-4">
            <div className="flex justify-between text-xs mb-1.5">
              <span className="font-medium text-green-600 dark:text-green-400">
                YES {yesPct}% ({proposal.yes_votes})
              </span>
              <span className="font-medium text-red-500">
                NO {noPct}% ({proposal.no_votes})
              </span>
            </div>
            <div className="h-2.5 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden flex">
              <div
                className="h-full transition-all duration-500"
                style={{ width: `${yesPct}%`, backgroundColor: totalVotes === 0 ? "#4b5563" : colors.primary }}
              />
              <div
                className="h-full transition-all duration-500"
                style={{ width: `${noPct}%`, backgroundColor: totalVotes === 0 ? "#4b5563" : "#ef4444" }}
              />
            </div>
            <div className="flex justify-between items-center mt-1.5">
              <button
                type="button"
                onClick={toggleVoters}
                aria-expanded={showVoters}
                className="flex items-center gap-1 text-xs text-gray-700 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-300 transition-colors"
              >
                {totalVotes} of {memberCount > 0 ? memberCount : "?"} {schoolDisplayName(schoolName)} members voted
                {showVoters ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </button>
              {active && (
                <span className="text-xs text-gray-700 dark:text-gray-400 flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {deadlineLabel(proposal.voting_deadline)}
                </span>
              )}
            </div>

            {showVoters && (
              <div className="mt-2 rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-900/40 px-3 py-2">
                {votersLoading && (
                  <p className="text-xs text-gray-700 dark:text-gray-400">Loading…</p>
                )}
                {!votersLoading && votersError && (
                  <p className="text-xs text-red-500">{votersError}</p>
                )}
                {!votersLoading && !votersError && voters?.length === 0 && (
                  <p className="text-xs text-gray-700 dark:text-gray-400">No votes yet.</p>
                )}
                {!votersLoading && !votersError && voters && voters.length > 0 && (
                  <ul className="flex flex-col gap-1">
                    {voters.map((v) => (
                      <li key={v.id} className="text-xs text-gray-700 dark:text-gray-300">
                        {v.display_name}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          {/* Vote buttons */}
          {active && (
            <div className="mt-2">
              {hasVoted ? (
                <div className={cn(
                  "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium",
                  proposal.user_vote === "yes"
                    ? "bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 border border-green-200 dark:border-green-800"
                    : "bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-800"
                )}>
                  <Check className="w-3.5 h-3.5" />
                  You voted {proposal.user_vote?.toUpperCase()}
                </div>
              ) : isMember ? (
                <div className="flex gap-3">
                  <button
                    onClick={() => onVote(proposal.id, "yes")}
                    disabled={votingInProgress}
                    style={{ backgroundColor: colors.primary, color: colors.text }}
                    className="flex-1 py-2.5 rounded-lg text-sm font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity"
                  >
                    ✓ Vote Yes
                  </button>
                  <button
                    onClick={() => onVote(proposal.id, "no")}
                    disabled={votingInProgress}
                    className="flex-1 py-2.5 rounded-lg text-sm font-semibold border border-red-600 text-red-500 hover:bg-red-500/10 disabled:opacity-50 transition-colors"
                  >
                    ✗ Vote No
                  </button>
                </div>
              ) : (
                <div className="relative">
                  <div className="flex gap-3 pointer-events-none opacity-40 select-none">
                    <div className="flex-1 py-2.5 rounded-lg text-sm font-semibold text-center border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-400">
                      ✓ Vote Yes
                    </div>
                    <div className="flex-1 py-2.5 rounded-lg text-sm font-semibold text-center border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-400">
                      ✗ Vote No
                    </div>
                  </div>
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className="flex items-center gap-1.5 text-xs text-gray-700 dark:text-gray-400 bg-white/95 dark:bg-gray-900/95 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm">
                      <Lock className="w-3 h-3" />
                      {isLoggedIn
                        ? `Sign in as a ${schoolDisplayName(schoolName)} member to vote`
                        : "Sign in to vote"}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Mark as Executed — Main DAO proposals never get a "Trade
              Executed" email (only real schools do), so this button doesn't
              even render for them; app/api/proposals/[id]/execute enforces
              the same rule server-side regardless of what triggers it. */}
          {proposal.status === "passed" && isClubLeader && proposal.school !== MAIN_DAO_SLUG && (
            <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-800">
              <button
                onClick={() => { setShowExecuteModal(true); setExecuteError(null); }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-purple-50 dark:bg-purple-900/20 border border-purple-200 dark:border-purple-800/40 text-purple-700 dark:text-purple-400 hover:bg-purple-100 dark:hover:bg-purple-900/30 transition-colors"
              >
                ✓ Mark as Executed
              </button>
            </div>
          )}

          {/* Attached documents */}
          {proposal.documents && proposal.documents.length > 0 && (
            <div className="mt-3 flex flex-col gap-2">
              {proposal.documents.map((doc) => (
                <button
                  key={doc.id}
                  onClick={() => setViewingDoc(doc)}
                  title={doc.title}
                  className="flex items-center gap-2 w-full px-2.5 py-2 rounded-md border border-gray-400 dark:border-gray-600 bg-gray-100 dark:bg-gray-800/60 shadow-sm dark:shadow-none hover:border-primary hover:bg-primary/5 dark:hover:bg-primary/10 transition-colors text-left"
                >
                  <div className="shrink-0 w-7 h-7 rounded-md bg-gray-800 dark:bg-gray-700 flex items-center justify-center">
                    <FileText className="w-3.5 h-3.5 text-white dark:text-gray-200" />
                  </div>
                  <span className="text-xs font-bold text-gray-900 dark:text-white truncate">{doc.title}</span>
                </button>
              ))}
            </div>
          )}

          {proposal.pitch_recording_url && (
            <a
              href={proposal.pitch_recording_url}
              target="_blank"
              rel="noopener noreferrer"
              title={proposal.pitch_recording_url}
              className="mt-2 flex items-center gap-2 w-full px-2.5 py-2 rounded-md border border-gray-400 dark:border-gray-600 bg-gray-100 dark:bg-gray-800/60 shadow-sm dark:shadow-none hover:border-primary hover:bg-primary/5 dark:hover:bg-primary/10 transition-colors text-left"
            >
              <div className="shrink-0 w-7 h-7 rounded-md bg-gray-800 dark:bg-gray-700 flex items-center justify-center">
                <Video className="w-3.5 h-3.5 text-white dark:text-gray-200" />
              </div>
              <span className="text-xs font-bold text-gray-900 dark:text-white truncate">Pitch Recording</span>
            </a>
          )}

          {(proposal.proposed_by_name || hasOriginVote) && (
            <div className="mt-3">
              <div className="flex items-center justify-between gap-2">
                {proposal.proposed_by_name && (
                  <p className="text-xs text-gray-700 dark:text-gray-400">
                    Proposed by {proposal.proposed_by_name}
                  </p>
                )}
                {hasOriginVote && (
                  <button
                    type="button"
                    onClick={() => setShowOriginVote((v) => !v)}
                    aria-expanded={showOriginVote}
                    className="flex items-center gap-1 text-xs text-gray-700 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-300 transition-colors shrink-0"
                  >
                    School Vote Results
                    {showOriginVote ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  </button>
                )}
              </div>

              {showOriginVote && origin && (
                <div className="mt-2 rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-900/40 px-3 py-2">
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="font-medium text-green-600 dark:text-green-400">
                      YES {origin.yesPct}% ({proposal.origin_yes_votes})
                    </span>
                    <span className="font-medium text-red-500">
                      NO {origin.noPct}% ({proposal.origin_no_votes})
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-gray-200 dark:bg-gray-800 overflow-hidden flex">
                    <div
                      className="h-full"
                      style={{ width: `${origin.yesPct}%`, backgroundColor: originTotalVotes === 0 ? "#4b5563" : colors.primary }}
                    />
                    <div
                      className="h-full"
                      style={{ width: `${origin.noPct}%`, backgroundColor: originTotalVotes === 0 ? "#4b5563" : "#ef4444" }}
                    />
                  </div>
                  <p className="text-xs text-gray-700 dark:text-gray-400 mt-1.5">
                    Vote at the school level before this pitch was reposted to Main DAO.
                  </p>
                </div>
              )}
            </div>
          )}

          </div>

          <div className="mt-auto pt-3">
            <div className="pt-3 border-t border-gray-100 dark:border-gray-800 flex items-center justify-between gap-3 min-h-[30px]">
              <span className="text-xs text-gray-700 dark:text-gray-400">
                Posted {new Date(proposal.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
              </span>
              {isAdmin && onDelete && (
                <button
                  onClick={() => { setShowDeleteModal(true); setDeleteError(null); }}
                  title="Delete proposal"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-gray-700 dark:text-gray-400 hover:text-red-500 hover:bg-red-500/10 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {showExecuteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setShowExecuteModal(false)} />
          <div className="relative w-full max-w-md bg-white dark:bg-[#111] rounded-xl border border-gray-200 dark:border-gray-800 shadow-2xl overflow-hidden">
            <div className="h-1 w-full bg-purple-500" />
            <form onSubmit={handleExecute} className="p-6 space-y-4">
              <div>
                <h3 className="text-base font-semibold text-gray-900 dark:text-white">Mark as Executed</h3>
                <p className="text-sm text-gray-700 dark:text-gray-400 mt-1">
                  <span className="font-medium text-gray-700 dark:text-gray-300">${proposal.token_ticker}</span>
                  {" — "}{proposal.title}
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-400 mb-1.5">
                  Transaction Link <span className="text-red-500">*</span>
                </label>
                <input
                  type="url"
                  value={executeTx}
                  onChange={(e) => setExecuteTx(e.target.value)}
                  placeholder="https://etherscan.io/tx/0x…"
                  required
                  className={inputClass + " font-mono text-xs"}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-400 mb-1.5">
                  Trade Output <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={tradeOutput}
                  onChange={(e) => setTradeOutput(e.target.value)}
                  placeholder="e.g. Bought 500 HYPE at $4.20 avg"
                  required
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-400 mb-1.5">
                  Notes <span className="text-gray-700 dark:text-gray-400 font-normal">(optional)</span>
                </label>
                <textarea
                  value={executeNotes}
                  onChange={(e) => setExecuteNotes(e.target.value)}
                  rows={3}
                  maxLength={1000}
                  placeholder="Any additional context…"
                  className={inputClass + " resize-none"}
                />
              </div>

              {executeError && (
                <p className="text-sm text-red-500 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
                  {executeError}
                </p>
              )}

              <div className="flex gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setShowExecuteModal(false)}
                  className="flex-1 py-2.5 rounded-lg text-sm font-medium border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={executing}
                  className="flex-1 py-2.5 rounded-lg text-sm font-semibold bg-purple-600 dark:bg-purple-900/30 border border-purple-600 dark:border-purple-800/50 text-[#fff] dark:text-purple-300 hover:bg-purple-700 dark:hover:bg-purple-900/50 disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
                >
                  {executing && <Loader2 className="w-4 h-4 animate-spin" />}
                  Confirm Execution
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showDeleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => !deleting && setShowDeleteModal(false)} />
          <div className="relative w-full max-w-md bg-white dark:bg-[#111] rounded-xl border border-gray-200 dark:border-gray-800 shadow-2xl overflow-hidden">
            <div className="h-1 w-full bg-red-500" />
            <div className="p-6 space-y-4">
              <div>
                <h3 className="text-base font-semibold text-gray-900 dark:text-white">Delete Proposal</h3>
                <p className="text-sm text-gray-700 dark:text-gray-400 mt-1">
                  <span className="font-medium text-gray-700 dark:text-gray-300">${proposal.token_ticker}</span>
                  {" — "}{proposal.title}
                </p>
              </div>

              <p className="text-sm text-gray-700 dark:text-gray-400">
                This permanently deletes the proposal and all its votes. This can&apos;t be undone.
              </p>

              {deleteError && (
                <p className="text-sm text-red-500 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
                  {deleteError}
                </p>
              )}

              <div className="flex gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setShowDeleteModal(false)}
                  disabled={deleting}
                  className="flex-1 py-2.5 rounded-lg text-sm font-medium border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleDeleteConfirm}
                  disabled={deleting}
                  className="flex-1 py-2.5 rounded-lg text-sm font-semibold bg-red-600 text-[#fff] hover:bg-red-700 disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
                >
                  {deleting && <Loader2 className="w-4 h-4 animate-spin" />}
                  Delete Proposal
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {viewingDoc && (
        <div className="fixed inset-0 z-50 flex flex-col bg-[#0a0a0a]">
          <div className="flex items-center justify-between px-6 py-3 border-b border-gray-800 shrink-0">
            <h2 className="text-sm font-semibold text-white truncate">{viewingDoc.title}</h2>
            <div className="flex items-center gap-4 shrink-0">
              <a
                href={viewingDoc.file_url ?? ""}
                target="_blank"
                rel="noopener noreferrer"
                className="text-gray-700 dark:text-gray-400 hover:text-white transition-colors"
                title="Open in new tab"
              >
                <ExternalLink className="w-4 h-4" />
              </a>
              <button onClick={() => setViewingDoc(null)} className="text-gray-700 dark:text-gray-400 hover:text-white transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
          <iframe src={viewingDoc.file_url ?? ""} className="flex-1 w-full border-0" title={viewingDoc.title} />
        </div>
      )}
    </>
  );
}
