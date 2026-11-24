"use client";

/**
 * The desktop's navigation (1024px and up): one slim bar across the top with the five pages checked most through the day, a "More"
 * panel for the rest (set out in groups, Settings among them), and the theme and lock buttons at the right. On a phone there is
 * no bar: the top bar and tab bar in MobileChrome.tsx take its place.
 * Both list the pages this device has chosen (lib/navPrefs.ts - edited from "Choose tabs" in More or on the Settings page); until it
 * chooses they are the app's own list (lib/navPages.ts). When the open page is one of More's, the More button takes its name, so the
 * bar always says where you are.
 */

import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { lock } from "@/app/lock/actions";
import { ChevronDownIcon, DotsIcon, LockIcon, PencilIcon } from "@/components/icons";
import MarketSessions from "@/components/MarketSessions";
import NavTabsDialog from "@/components/NavTabsDialog";
import { SETTINGS_LINK, withIcon, type NavLink } from "@/components/navLinks";
import ThemeToggle from "@/components/ThemeToggle";
import { alignForMenu } from "@/lib/alignForMenu";
import { isOnPage } from "@/lib/navPages";
import { groupPages, topBarMorePages, topBarPages } from "@/lib/navPrefs";
import { useNavPrefs } from "@/lib/useNavPrefs";

/** The PIN screen stands alone: nothing to navigate to while locked. */
const LOCK_PATH = "/lock";
/** The More panel's width, for hanging it from whichever edge of its button leaves it on screen. */
const PANEL_WIDTH = 544;

const PILL = { type: "spring", stiffness: 500, damping: 36 } as const;
const ITEM = "relative flex h-9 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors";

function Pill() {
  return <motion.span layoutId="top-nav-pill" className="absolute inset-0 rounded-lg bg-accent/12 ring-1 ring-inset ring-accent/25" transition={PILL} />;
}

function Tab({ link, active }: { link: NavLink; active: boolean }) {
  const Icon = link.icon;
  return (
    <Link
      href={link.href}
      aria-current={active ? "page" : undefined}
      title={link.label}
      className={`${ITEM} ${active ? "text-accent" : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"}`}
    >
      {active && <Pill />}
      <Icon className="relative z-10 size-[18px] shrink-0" />
      {/* Full names from xl; the short ones (Portfolio, Links) where the bar is tight. */}
      <span className="relative z-10 whitespace-nowrap">
        <span className="xl:hidden">{link.short ?? link.label}</span>
        <span className="hidden xl:inline">{link.label}</span>
      </span>
    </Link>
  );
}

function MoreMenu({ pathname, links, onChoose }: { pathname: string; links: readonly NavLink[]; onChoose: () => void }) {
  const [openAt, setOpenAt] = useState<string | null>(null);
  const [align, setAlign] = useState<"left" | "right">("left");
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  // Open only on the page it was opened on, so any move to another page (a link, the back button) folds it without an effect.
  const open = openAt === pathname;

  const entries = useMemo(() => [...links, SETTINGS_LINK], [links]);
  const groups = useMemo(() => groupPages(entries), [entries]);
  const current = entries.find((link) => isOnPage(pathname, link.href));
  const CurrentIcon = current?.icon ?? DotsIcon;

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(e: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpenAt(null);
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setOpenAt(null);
      buttonRef.current?.focus();
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  function toggle() {
    if (!open) setAlign(alignForMenu(buttonRef.current, PANEL_WIDTH));
    setOpenAt(open ? null : pathname);
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        title="More pages"
        className={`${ITEM} ${current || open ? "text-accent" : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"}`}
      >
        {current && <Pill />}
        <CurrentIcon className="relative z-10 size-[18px] shrink-0" />
        <span className="relative z-10 whitespace-nowrap">{current ? (current.short ?? current.label) : "More"}</span>
        <ChevronDownIcon className={`relative z-10 size-3.5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          id={panelId}
          role="group"
          aria-label="More pages"
          className={`absolute top-full z-40 mt-2 max-h-[min(80vh,40rem)] w-[34rem] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border border-border bg-card p-3 shadow-xl ${align === "right" ? "right-0" : "left-0"}`}
        >
          <div className="flex flex-col gap-3">
            {groups.map(({ group, pages }) => (
              <section key={group} aria-label={group}>
                <h3 className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{group}</h3>
                <ul className="grid grid-cols-3 gap-1">
                  {pages.map(({ href, label, icon: Icon }) => {
                    const active = isOnPage(pathname, href);
                    return (
                      <li key={href}>
                        <Link
                          href={href}
                          aria-current={active ? "page" : undefined}
                          className={`flex items-center gap-2.5 rounded-xl px-2 py-2 text-sm font-medium transition-colors ${
                            active ? "bg-accent/12 text-accent" : "text-foreground hover:bg-muted"
                          }`}
                        >
                          <span className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${active ? "bg-accent/15" : "bg-muted"}`}>
                            <Icon className="size-[18px]" />
                          </span>
                          <span className="min-w-0 truncate">{label}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>

          <div className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-2.5">
            <button
              type="button"
              onClick={() => {
                setOpenAt(null);
                onChoose();
              }}
              aria-haspopup="dialog"
              className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <PencilIcon className="size-4" />
              Choose tabs
            </button>
            <span className="pr-1 text-xs text-muted-foreground">Saved on this device</span>
          </div>
        </div>
      )}
    </div>
  );
}

export default function DesktopNav() {
  const pathname = usePathname();
  const [prefs] = useNavPrefs();
  const [choosing, setChoosing] = useState(false);
  const bar = useMemo(() => topBarPages(prefs).map(withIcon), [prefs]);
  const more = useMemo(() => topBarMorePages(prefs).map(withIcon), [prefs]);

  if (pathname === LOCK_PATH) return null;

  return (
    <>
      <header className="sticky top-0 z-30 hidden h-12 shrink-0 border-b border-border bg-background/85 backdrop-blur lg:block print:hidden">
        <div className="mx-auto flex h-full w-full max-w-[120rem] items-center gap-1 px-8">
          <Link href="/dashboard" aria-label="MarketDesk home" className="mr-2 flex shrink-0 items-center gap-2 active:scale-95">
            <span className="flex size-7 items-center justify-center rounded-md bg-accent-solid text-sm font-bold text-accent-foreground">M</span>
            <span className="hidden text-sm font-semibold tracking-tight xl:inline">MarketDesk</span>
          </Link>

          <nav aria-label="Main" className="flex min-w-0 items-center gap-0.5">
            {bar.map((link) => (
              <Tab key={link.href} link={link} active={isOnPage(pathname, link.href)} />
            ))}
            <MoreMenu pathname={pathname} links={more} onChoose={() => setChoosing(true)} />
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-1">
            <MarketSessions className="mr-3 hidden xl:flex" />
            <ThemeToggle />
            <form action={lock}>
              <button
                type="submit"
                aria-label="Lock MarketDesk"
                title="Lock"
                className="flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <LockIcon className="size-[18px]" />
              </button>
            </form>
          </div>
        </div>
      </header>
      {/* Outside the header: its backdrop blur would make it the box a fixed dialog is placed in. */}
      <AnimatePresence>{choosing && <NavTabsDialog key="tabs" onClose={() => setChoosing(false)} />}</AnimatePresence>
    </>
  );
}
