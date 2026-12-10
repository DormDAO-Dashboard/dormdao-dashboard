"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import { avatarSrc as toAvatarSrc } from "@/lib/penguins";
import { usePathname } from "next/navigation";
import {
  Trophy, GraduationCap, BarChart2, DollarSign, Activity,
  Newspaper, MessagesSquare, BookOpen, Info, Sun, Moon, User,
  ChevronRight, MoreHorizontal, X, Scale, ShieldCheck, Users, Map, Landmark, Mail, Settings, Target,
} from "lucide-react";
import { slugify } from "@/lib/utils";
import { getSchoolColors } from "@/lib/schoolColors";
import { useTheme } from "@/components/ThemeProvider";
import { createClient } from "@/lib/supabase/client";
import { apiFetch } from "@/lib/apiFetch";
import { GlobalSearch } from "@/components/GlobalSearch";
import { BellButton } from "@/components/BellButton";
import { SchoolLogo } from "@/components/SchoolLogo";
import { schoolDisplayName, schoolShortName } from "@/lib/schoolData";
import { MAIN_DAO_VOTER } from "@/lib/main-dao";
import { canUsePredictions } from "@/lib/predictions/eligibility";
import { cn } from "@/lib/utils";
import type { User as SupabaseUser } from "@supabase/supabase-js";

const NAV_LINKS = [
  { href: "/leaderboard", label: "Leaderboard", icon: Trophy },
  { href: "/schools",   label: "Schools",     icon: GraduationCap },
  { href: "/members",   label: "Members",     icon: Users },
  { href: "/analytics", label: "Analytics",   icon: BarChart2 },
  { href: "/tokens",    label: "Tokens",      icon: DollarSign },
  { href: "/activity",  label: "Activity",    icon: Activity },
  { href: "/news",      label: "News",        icon: Newspaper },
  { href: "/forum",     label: "Forum",       icon: MessagesSquare },
  { href: "/research",  label: "DormDocs",    icon: BookOpen },
  { href: "/about",     label: "About",       icon: Info },
  { href: "/map",       label: "Map",         icon: Map },
] as const;

const PAGE_TITLES: Record<string, string> = {
  "/leaderboard": "Leaderboard",
  "/schools":   "Schools",
  "/analytics": "Analytics",
  "/tokens":    "Tokens",
  "/activity":  "Activity",
  "/news":      "DAO Headlines",
  "/forum":     "Forum",
  "/members":   "Members",
  "/research":  "DormDocs",
  "/about":     "About",
  "/map":       "Campus Map",
  "/main-dao":  "Main DAO",
  "/profile":   "Profile",
  "/login":     "Sign In",
  "/admin":     "Admin",
  "/admin/main-dao": "Main DAO",
  "/admin/members":  "Members",
  "/admin/email":    "Email Functions",
  "/admin/settings": "Admin Settings",
  "/predictions":    "Prediction Markets",
};

function deriveTitle(pathname: string): string {
  if (PAGE_TITLES[pathname]) return PAGE_TITLES[pathname];
  if (pathname.startsWith("/schools/")) return "School";
  if (pathname.startsWith("/tokens/"))  return "Token";
  if (pathname.startsWith("/forum/"))   return "Thread";
  if (pathname.startsWith("/users/"))   return "Profile";
  if (pathname.startsWith("/predictions/")) return "Prediction Markets";
  return "Dorm™";
}

function matchesRoute(href: string, pathname: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(href + "/");
}

// Only shown to those who can use it (Oregon members and admins) — see
// lib/predictions/eligibility.ts. Sits right after Forum.
const PREDICTIONS_LINK = { href: "/predictions", label: "Predictions", icon: Target };
function navLinksFor(showPredictions: boolean) {
  if (!showPredictions) return NAV_LINKS;
  const i = NAV_LINKS.findIndex((l) => l.href === "/forum") + 1;
  return [...NAV_LINKS.slice(0, i), PREDICTIONS_LINK, ...NAV_LINKS.slice(i)];
}

const PRIMARY_HREFS = new Set(["/leaderboard", "/schools", "/analytics", "/activity", "/forum"]);
const PRIMARY_LINKS = NAV_LINKS.filter(l => PRIMARY_HREFS.has(l.href));
const MORE_LINKS    = NAV_LINKS.filter(l => !PRIMARY_HREFS.has(l.href));

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname          = usePathname();
  const { theme, toggle } = useTheme();

  // The splash page (/), campus map (/map), and its linked one-page
  // showcase offshoots (Dorm Builders/Summit/Catalyst) are full-screen
  // experiences with their own chrome — skip the sidebar/top bar/mobile nav
  // entirely.
  const SHOWCASE_ROUTES = ["/dorm-builders", "/dorm-summit", "/dorm-catalyst"];
  const noShell =
    pathname === "/" ||
    pathname.startsWith("/map") ||
    SHOWCASE_ROUTES.some((r) => pathname === r || pathname.startsWith(r + "/"));

  const [user, setUser]             = useState<SupabaseUser | null>(null);
  const [avatarSrc, setAvatarSrc]   = useState<string | null>(null);
  const [userSchool, setUserSchool] = useState<string | null>(null);
  const [isAdmin, setIsAdmin]       = useState(false);
  const [isAlumni, setIsAlumni]     = useState(false);
  const [pinned, setPinned]             = useState(false);
  const [hovered, setHovered]           = useState(false);
  const [showMore, setShowMore]         = useState(false);
  const [schoolsHovered, setSchoolsHovered] = useState(false);
  const [adminHovered, setAdminHovered] = useState(false);

  useEffect(() => {
    try { setPinned(localStorage.getItem("sidebar-pinned") === "true"); } catch {}
  }, []);

  useEffect(() => {
    const supabase = createClient();

    // Loads avatar/school/admin for a known-signed-in user — shared by the
    // initial mount AND every subsequent auth-state transition below. This
    // used to only run once on mount; onAuthStateChange's callback set
    // `user` on a sign-in event but never re-ran this, so avatar/school/
    // admin silently kept whatever they were at mount time. Fixed by having
    // onAuthStateChange call this too — but that only fixed the "never
    // re-fetches" half. The fetches themselves had no resilience: a single
    // timed-out `profiles` query or `/api/admin/check` call (either one hits
    // the same 10s-timeout fetch — see lib/fetchWithTimeout.ts) permanently
    // stuck the sidebar/top bar with a blank avatar and no Admin link for
    // the rest of the session, since nothing ever retried — only a full
    // reload (or another sign-in event) would re-run this. A genuinely
    // fresh page load (e.g. /profile's own card) never showed this, since
    // it fetches independently of this shared layout state. One retry here
    // — mirroring load()'s own retry below — lets a one-off blip self-heal
    // instead of sticking for the rest of the session.
    async function loadProfileFieldsOnce(u: SupabaseUser) {
      const { data: p, error } = await supabase
        .from("profiles").select("avatar_url, school, is_alumni").eq("id", u.id).single();
      if (error) throw error;
      setAvatarSrc(
        toAvatarSrc(p?.avatar_url ?? (u.user_metadata?.avatar_url as string | undefined))
      );
      setUserSchool((p?.school as string | null) ?? null);
      setIsAlumni(p?.is_alumni === true);

      const res = await apiFetch("/api/admin/check");
      const json = await res.json() as { isAdmin: boolean };
      setIsAdmin(json.isAdmin ?? false);
    }

    async function loadProfileFields(u: SupabaseUser, isRetry = false): Promise<void> {
      try {
        await loadProfileFieldsOnce(u);
      } catch (err) {
        if (!isRetry) {
          await new Promise((r) => setTimeout(r, 1000));
          return loadProfileFields(u, true);
        }
        console.error("[AppShell] failed to load profile fields:", err);
        setIsAdmin(false);
      }
    }

    // A transient failure here (network blip, a stalled request) must not
    // silently leave the sidebar looking logged-out — retry once before
    // giving up, so only a genuinely broken/logged-out session renders that
    // way rather than every temporary hiccup.
    async function load(isRetry = false) {
      try {
        const { data } = await supabase.auth.getUser();
        const u = data.user ?? null;
        setUser(u);
        if (u) {
          await loadProfileFields(u);
        } else {
          setIsAdmin(false);
        }
      } catch (err) {
        if (!isRetry) {
          await new Promise((r) => setTimeout(r, 1000));
          return load(true);
        }
        console.error("[AppShell] failed to load auth state:", err);
      }
    }
    load();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_, session) => {
      setUser(session?.user ?? null);
      if (session?.user) {
        loadProfileFields(session.user).catch((err) => {
          console.error("[AppShell] failed to refresh profile after auth change:", err);
        });
      } else {
        setAvatarSrc(null);
        setUserSchool(null);
        setIsAlumni(false);
        setIsAdmin(false);
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  function togglePin() {
    const next = !pinned;
    setPinned(next);
    try { localStorage.setItem("sidebar-pinned", String(next)); } catch {}
  }

  const expanded  = pinned || hovered;
  const showPredictions = !!user && canUsePredictions(userSchool, isAlumni, isAdmin);
  const sidebarPx = expanded ? 200 : 64;

  function AvatarImg({ size }: { size: number }) {
    if (avatarSrc) {
      return (
        <Image src={avatarSrc} width={size} height={size} alt="avatar"
          className="rounded-lg border border-gray-300 dark:border-gray-700 object-cover hover:border-primary/60 transition-colors"
          unoptimized />
      );
    }
    return (
      <div style={{ width: size, height: size }}
        className="rounded-lg bg-gray-100 dark:bg-gray-800 border border-gray-300 dark:border-gray-700 flex items-center justify-center hover:border-gray-400 dark:hover:border-gray-600 transition-colors">
        <User className="w-3.5 h-3.5 text-gray-700 dark:text-gray-400" />
      </div>
    );
  }

  const sidebarItem = "flex items-center gap-3 w-full px-2 py-2.5 rounded-lg transition-colors text-gray-700 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100 hover:bg-gray-100 dark:hover:bg-white/[0.06]";
  const labelFade   = cn("text-sm whitespace-nowrap transition-all duration-150", expanded ? "opacity-100" : "opacity-0 pointer-events-none");

  if (noShell) return <>{children}</>;

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-gray-700 dark:text-gray-400">

      {/* ── Left Sidebar (desktop only) ────────────────────────── */}
      <aside
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        style={{ width: sidebarPx }}
        className="hidden md:flex fixed inset-y-0 left-0 z-40 flex-col bg-white dark:bg-[#0f0f0f] border-r border-gray-200 dark:border-white/[0.08] overflow-hidden transition-all duration-200"
      >
        {/* Logo */}
        <div className="flex items-center h-[52px] px-4 shrink-0 border-b border-gray-100 dark:border-white/[0.05] overflow-hidden">
          <Link href="/leaderboard" className="flex items-center gap-3 min-w-0">
            <Image src="/logo.jpg" width={28} height={28} alt="Dormcapital" className="rounded-md shrink-0" />
            <span className={cn(
              "font-bold text-sm whitespace-nowrap transition-all duration-150",
              expanded ? "opacity-100" : "opacity-0 pointer-events-none"
            )}>
              <span className="text-gray-900 dark:text-white">dorm</span><span className="text-[#4C9A71]">capital</span>
            </span>
          </Link>
        </div>

        {/* Nav links */}
        <nav className="flex-1 overflow-y-auto py-2 px-2 space-y-0.5">
          {(() => {
            const userSchoolSlug = userSchool && userSchool !== MAIN_DAO_VOTER ? slugify(userSchool) : null;
            const voteHref   = userSchoolSlug ? `/schools/${userSchoolSlug}/vote` : "/profile";
            const voteLabel  = userSchoolSlug ? `${schoolShortName(userSchool!)} Voting` : "Set School";
            const voteActive = userSchoolSlug ? matchesRoute(`/schools/${userSchoolSlug}/vote`, pathname) : false;
            const voteColor  = userSchoolSlug ? getSchoolColors(userSchoolSlug).primary : undefined;

            const navItems = navLinksFor(showPredictions).filter(({ href }) => href !== "/map").flatMap(({ href, label, icon: Icon }) => {
              const active = matchesRoute(href, pathname);
              const link = (
                <Link key={href} href={href} className={cn(
                  "relative flex items-center gap-3 px-2 py-2.5 rounded-lg transition-colors",
                  active
                    ? "bg-primary/10 text-primary"
                    : "text-gray-700 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100 hover:bg-gray-100 dark:hover:bg-white/[0.06]"
                )}>
                  {active && (
                    <div className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 bg-primary rounded-r-full" />
                  )}
                  <Icon className="w-5 h-5 shrink-0" />
                  <span className={cn(
                    "text-sm font-medium whitespace-nowrap transition-all duration-150",
                    expanded ? "opacity-100" : "opacity-0 pointer-events-none"
                  )}>
                    {label}
                  </span>
                </Link>
              );

              if (href === "/schools" && user) {
                const schoolsActive = matchesRoute("/schools", pathname);
                const showVote = schoolsHovered || schoolsActive;

                const voteLink = (
                  <Link key="vote" href={voteHref}
                    className={cn(
                      "relative flex items-center gap-3 pl-7 pr-2 py-2 rounded-lg transition-colors",
                      voteActive
                        ? "bg-opacity-10"
                        : "text-gray-700 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100 hover:bg-gray-100 dark:hover:bg-white/[0.06]"
                    )}
                    style={voteActive ? { backgroundColor: `${voteColor}18`, color: voteColor } : {}}
                  >
                    {voteActive && voteColor && (
                      <div className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-r-full" style={{ backgroundColor: voteColor }} />
                    )}
                    <Scale className="w-4 h-4 shrink-0" />
                    <span className={cn(
                      "text-xs font-medium whitespace-nowrap transition-all duration-150",
                      expanded ? "opacity-100" : "opacity-0 pointer-events-none"
                    )}>
                      {voteLabel}
                    </span>
                  </Link>
                );
                return [
                  <div key="/schools-group"
                    onMouseEnter={() => setSchoolsHovered(true)}
                    onMouseLeave={() => setSchoolsHovered(false)}
                  >
                    {link}
                    {showVote && voteLink}
                  </div>
                ];
              }

              return [link];
            });

            if (isAdmin) {
              const adminActive = matchesRoute("/admin", pathname);
              const showAdminSub = adminHovered || adminActive;

              const adminLink = (
                <Link key="admin" href="/admin" className={cn(
                  "relative flex items-center gap-3 px-2 py-2.5 rounded-lg transition-colors",
                  adminActive
                    ? "bg-primary/10 text-primary"
                    : "text-gray-700 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100 hover:bg-gray-100 dark:hover:bg-white/[0.06]"
                )}>
                  {adminActive && (
                    <div className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 bg-primary rounded-r-full" />
                  )}
                  <ShieldCheck className="w-5 h-5 shrink-0" />
                  <span className={cn(
                    "text-sm font-medium whitespace-nowrap transition-all duration-150",
                    expanded ? "opacity-100" : "opacity-0 pointer-events-none"
                  )}>
                    Admin
                  </span>
                </Link>
              );

              const adminSubItems = [
                { href: "/admin/main-dao", label: "Main DAO",       icon: Landmark },
                { href: "/admin/members",  label: "Members",        icon: Users },
                { href: "/admin/email",    label: "Email Functions", icon: Mail },
                { href: "/admin/settings", label: "Admin Settings", icon: Settings },
              ].map(({ href, label, icon: SubIcon }) => {
                const subActive = matchesRoute(href, pathname);
                return (
                  <Link key={href} href={href}
                    className={cn(
                      "relative flex items-center gap-3 pl-7 pr-2 py-2 rounded-lg transition-colors",
                      subActive
                        ? "bg-primary/10 text-primary"
                        : "text-gray-700 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100 hover:bg-gray-100 dark:hover:bg-white/[0.06]"
                    )}
                  >
                    {subActive && (
                      <div className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-4 bg-primary rounded-r-full" />
                    )}
                    <SubIcon className="w-4 h-4 shrink-0" />
                    <span className={cn(
                      "text-xs font-medium whitespace-nowrap transition-all duration-150",
                      expanded ? "opacity-100" : "opacity-0 pointer-events-none"
                    )}>
                      {label}
                    </span>
                  </Link>
                );
              });

              navItems.push(
                <div key="admin-group"
                  onMouseEnter={() => setAdminHovered(true)}
                  onMouseLeave={() => setAdminHovered(false)}
                >
                  {adminLink}
                  {showAdminSub && adminSubItems}
                </div>
              );
            } else if (userSchool === MAIN_DAO_VOTER) {
              const mainDaoActive = matchesRoute("/main-dao", pathname);
              navItems.push(
                <Link key="main-dao-voter" href="/main-dao" className={cn(
                  "relative flex items-center gap-3 px-2 py-2.5 rounded-lg transition-colors",
                  mainDaoActive
                    ? "bg-primary/10 text-primary"
                    : "text-gray-700 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100 hover:bg-gray-100 dark:hover:bg-white/[0.06]"
                )}>
                  {mainDaoActive && (
                    <div className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 bg-primary rounded-r-full" />
                  )}
                  <Landmark className="w-5 h-5 shrink-0" />
                  <span className={cn(
                    "text-sm font-medium whitespace-nowrap transition-all duration-150",
                    expanded ? "opacity-100" : "opacity-0 pointer-events-none"
                  )}>
                    Main DAO Voting
                  </span>
                </Link>
              );
            }

            return navItems;
          })()}
        </nav>

        {/* Bottom controls */}
        <div className="shrink-0 border-t border-gray-100 dark:border-white/[0.05] p-2 space-y-0.5">
          <button onClick={toggle} className={sidebarItem}>
            {theme === "dark"
              ? <Sun className="w-5 h-5 shrink-0" />
              : <Moon className="w-5 h-5 shrink-0" />}
            <span className={labelFade}>
              {theme === "dark" ? "Light mode" : "Dark mode"}
            </span>
          </button>

          <button onClick={togglePin} className={sidebarItem}>
            <ChevronRight className={cn(
              "w-5 h-5 shrink-0 transition-transform duration-200",
              pinned ? "rotate-180" : ""
            )} />
            <span className={labelFade}>
              {pinned ? "Collapse" : "Pin open"}
            </span>
          </button>

          <Link href={user ? "/profile" : "/login"} className={cn(sidebarItem, "w-auto")}>
            {avatarSrc
              ? <Image src={avatarSrc} width={20} height={20} alt="avatar"
                  className="rounded-md border border-gray-300 dark:border-gray-700 object-cover shrink-0" unoptimized />
              : <User className="w-5 h-5 shrink-0" />}
            <span className={labelFade}>
              {user ? "Profile" : "Sign in"}
            </span>
          </Link>

          {user && userSchool && userSchool !== MAIN_DAO_VOTER && (
            <Link
              href={`/schools/${slugify(userSchool)}`}
              className={cn(sidebarItem, "w-auto")}
            >
              <SchoolLogo name={userSchool} size={16} />
              <span className={cn(
                "text-xs text-gray-700 dark:text-gray-400 whitespace-nowrap transition-all duration-150",
                expanded ? "opacity-100" : "opacity-0 pointer-events-none"
              )}>
                {schoolDisplayName(userSchool)}
              </span>
            </Link>
          )}

          <Link href="/map" className={sidebarItem}>
            <Map className="w-5 h-5 shrink-0" />
            <span className={labelFade}>
              Return to Map
            </span>
          </Link>
        </div>
      </aside>

      {/* ── Top Bar (desktop only) ──────────────────────────────── */}
      <header
        style={{ left: pinned ? 200 : 64 }}
        className="hidden md:flex fixed top-0 right-0 z-30 h-[52px] items-center gap-4 px-5 border-b border-gray-200 dark:border-white/[0.08] bg-white/95 dark:bg-[#0a0a0a]/95 backdrop-blur transition-all duration-200"
      >
        <span className="text-sm font-semibold text-gray-900 dark:text-gray-200 shrink-0">
          {deriveTitle(pathname)}
        </span>
        <div className="absolute left-1/2 -translate-x-1/2 w-[440px] max-w-[calc(100%-240px)]">
          <GlobalSearch />
        </div>
        <div className="ml-auto flex items-center gap-1 shrink-0">
          <BellButton isLoggedIn={!!user} />
          <button onClick={toggle} aria-label="Toggle theme"
            className="flex items-center justify-center w-8 h-8 rounded-lg border border-gray-300 dark:border-gray-700/60 text-gray-700 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 hover:border-gray-400 dark:hover:border-gray-600 transition-colors">
            {theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
          <Link href={user ? "/profile" : "/login"} className="ml-1">
            <AvatarImg size={28} />
          </Link>
        </div>
      </header>

      {/* ── Content area ───────────────────────────────────────── */}
      <div className={cn(
        "overflow-x-hidden transition-all duration-200 md:pt-[52px] pb-20 md:pb-0",
        pinned ? "md:ml-[200px] md:w-[calc(100%-200px)]" : "md:ml-16 md:w-[calc(100%-4rem)]"
      )}>
        <main className="px-4 sm:px-4 lg:px-6 py-10 overflow-x-hidden">
          {children}
        </main>
      </div>

      {/* ── Mobile Bottom Tab Bar ──────────────────────────────── */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white dark:bg-[#0f0f0f] border-t border-gray-200 dark:border-white/[0.08] flex items-center justify-around h-16">
        {PRIMARY_LINKS.map(({ href, icon: Icon }) => {
          const active = matchesRoute(href, pathname);
          return (
            <Link key={href} href={href} className={cn(
              "flex items-center justify-center min-w-[48px] min-h-[48px] rounded-xl transition-colors",
              active ? "text-primary" : "text-gray-700 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300"
            )}>
              <Icon className="w-5 h-5" />
            </Link>
          );
        })}
        <button onClick={() => setShowMore(true)}
          className="flex items-center justify-center min-w-[48px] min-h-[48px] rounded-xl text-gray-700 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300 transition-colors">
          <MoreHorizontal className="w-5 h-5" />
        </button>
      </nav>

      {/* Mobile "More" bottom sheet */}
      {showMore && (
        <div className="md:hidden">
          <div className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm"
            onClick={() => setShowMore(false)} />
          <div className="fixed bottom-0 left-0 right-0 z-50 bg-white dark:bg-[#111] border-t border-gray-200 dark:border-gray-800 rounded-t-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 dark:border-gray-800">
              <span className="text-sm font-semibold text-gray-700 dark:text-gray-300">More</span>
              <button onClick={() => setShowMore(false)}
                className="text-gray-700 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="px-3 py-3">
              {user && (() => {
                const userSchoolSlug = userSchool && userSchool !== MAIN_DAO_VOTER ? slugify(userSchool) : null;
                const voteHref   = userSchoolSlug ? `/schools/${userSchoolSlug}/vote` : "/profile";
                const voteLabel  = userSchoolSlug ? `${schoolShortName(userSchool!)} Voting` : "Set School";
                const voteActive = userSchoolSlug ? matchesRoute(`/schools/${userSchoolSlug}/vote`, pathname) : false;
                const voteColor  = userSchoolSlug ? getSchoolColors(userSchoolSlug).primary : undefined;
                return (
                  <Link href={voteHref} onClick={() => setShowMore(false)}
                    className={cn(
                      "flex items-center gap-3 px-4 py-3.5 rounded-xl transition-colors",
                      voteActive ? "bg-opacity-10" : "text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800/60"
                    )}
                    style={voteActive ? { backgroundColor: `${voteColor}18`, color: voteColor } : {}}
                  >
                    <Scale className="w-5 h-5 shrink-0" />
                    <span className="text-sm font-medium">{voteLabel}</span>
                  </Link>
                );
              })()}
              {(showPredictions ? [PREDICTIONS_LINK, ...MORE_LINKS] : MORE_LINKS).map(({ href, label, icon: Icon }) => {
                const active = matchesRoute(href, pathname);
                return (
                  <Link key={href} href={href} onClick={() => setShowMore(false)}
                    className={cn(
                      "flex items-center gap-3 px-4 py-3.5 rounded-xl transition-colors",
                      active
                        ? "text-primary bg-primary/10"
                        : "text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800/60"
                    )}>
                    <Icon className="w-5 h-5 shrink-0" />
                    <span className="text-sm font-medium">{label}</span>
                  </Link>
                );
              })}
              {isAdmin && (
                <>
                  <Link href="/admin/main-dao" onClick={() => setShowMore(false)}
                    className={cn(
                      "flex items-center gap-3 px-4 py-3.5 rounded-xl transition-colors",
                      matchesRoute("/admin/main-dao", pathname)
                        ? "text-primary bg-primary/10"
                        : "text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800/60"
                    )}>
                    <Landmark className="w-5 h-5 shrink-0" />
                    <span className="text-sm font-medium">Main DAO</span>
                  </Link>
                  <Link href="/admin/members" onClick={() => setShowMore(false)}
                    className={cn(
                      "flex items-center gap-3 px-4 py-3.5 rounded-xl transition-colors",
                      matchesRoute("/admin/members", pathname)
                        ? "text-primary bg-primary/10"
                        : "text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800/60"
                    )}>
                    <ShieldCheck className="w-5 h-5 shrink-0" />
                    <span className="text-sm font-medium">Members</span>
                  </Link>
                  <Link href="/admin/email" onClick={() => setShowMore(false)}
                    className={cn(
                      "flex items-center gap-3 px-4 py-3.5 rounded-xl transition-colors",
                      matchesRoute("/admin/email", pathname)
                        ? "text-primary bg-primary/10"
                        : "text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800/60"
                    )}>
                    <Mail className="w-5 h-5 shrink-0" />
                    <span className="text-sm font-medium">Email Functions</span>
                  </Link>
                  <Link href="/admin/settings" onClick={() => setShowMore(false)}
                    className={cn(
                      "flex items-center gap-3 px-4 py-3.5 rounded-xl transition-colors",
                      matchesRoute("/admin/settings", pathname)
                        ? "text-primary bg-primary/10"
                        : "text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800/60"
                    )}>
                    <Settings className="w-5 h-5 shrink-0" />
                    <span className="text-sm font-medium">Admin Settings</span>
                  </Link>
                </>
              )}
              {!isAdmin && userSchool === MAIN_DAO_VOTER && (
                <Link href="/main-dao" onClick={() => setShowMore(false)}
                  className={cn(
                    "flex items-center gap-3 px-4 py-3.5 rounded-xl transition-colors",
                    matchesRoute("/main-dao", pathname)
                      ? "text-primary bg-primary/10"
                      : "text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800/60"
                  )}>
                  <Landmark className="w-5 h-5 shrink-0" />
                  <span className="text-sm font-medium">Main DAO Voting</span>
                </Link>
              )}
              <div className="flex items-center justify-between px-4 py-3.5">
                <span className="text-sm text-gray-700 dark:text-gray-300 font-medium">Theme</span>
                <button onClick={toggle}
                  className="flex items-center justify-center w-9 h-9 rounded-lg border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:border-gray-400 dark:hover:border-gray-600 transition-colors">
                  {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
