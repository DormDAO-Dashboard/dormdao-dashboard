import { Globe, X, Link2, Camera, MessageSquare, Send, Code2, BookOpen, BarChart3 } from "lucide-react";
import type { SchoolSocials } from "@/lib/schoolData";

const ICON = "w-3.5 h-3.5";

// Display order and label for each configured link; unset links are omitted.
const LINKS: Array<{ key: keyof SchoolSocials; label: string; icon: React.ReactNode }> = [
  { key: "website",   label: "Website",   icon: <Globe className={ICON} /> },
  { key: "twitter",   label: "Twitter",   icon: <X className={ICON} /> },
  { key: "linkedin",  label: "LinkedIn",  icon: <Link2 className={ICON} /> },
  { key: "instagram", label: "Instagram", icon: <Camera className={ICON} /> },
  { key: "discord",   label: "Discord",   icon: <MessageSquare className={ICON} /> },
  { key: "telegram",  label: "Telegram",  icon: <Send className={ICON} /> },
  { key: "github",    label: "GitHub",    icon: <Code2 className={ICON} /> },
  { key: "medium",    label: "Medium",    icon: <BookOpen className={ICON} /> },
  { key: "artemis",   label: "Artemis",   icon: <BarChart3 className={ICON} /> },
];

// A school's social and publishing links as pill buttons. `only` limits and
// orders which links show (e.g. the Prediction Markets header leads with
// the pitch write-ups).
export function SchoolSocialLinks({ socials, only, className = "mb-6" }: {
  socials: SchoolSocials;
  only?: Array<keyof SchoolSocials>;
  className?: string;
}) {
  const order = only ? only.flatMap((key) => LINKS.filter((l) => l.key === key)) : LINKS;
  const links = order.flatMap((l) => (socials[l.key] ? [{ ...l, href: socials[l.key] as string }] : []));
  if (links.length === 0) return null;

  return (
    <div className={`flex flex-wrap gap-2 ${className}`}>
      {links.map(({ href, icon, label }) => (
        <a
          key={label}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-xs text-gray-700 dark:text-gray-400 border border-gray-300 dark:border-gray-700/60 hover:border-gray-500 hover:text-gray-900 dark:hover:text-gray-200 px-2.5 py-1.5 rounded-lg transition-colors"
        >
          {icon}
          {label}
        </a>
      ))}
    </div>
  );
}
