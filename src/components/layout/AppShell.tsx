"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  LayoutDashboard,
  BookOpen,
  BookMarked,
  GraduationCap,
  History,
  Sparkles,
  User,
  LogOut,
  Menu,
  X,
  Users,
  FolderTree,
  FileQuestion,
  FileText,
  BarChart3,
  Settings,
  Shield,
  Loader2,
  Swords,
  Trophy,
  MoreHorizontal,
  Upload,
  ShieldAlert,
  WifiOff,
  Building2,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { clearSwUserCaches } from "@/lib/pwa/sw-bridge";
import { clearUserOfflineData } from "@/lib/offline/db";
import { OfflineSyncCoordinator } from "@/components/pwa/OfflineSyncCoordinator";
import { AppUserProvider } from "@/components/providers/UserContext";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export type NavIconKey =
  | "dashboard"
  | "study"
  | "notes"
  | "subjects"
  | "history"
  | "practice"
  | "profile"
  | "students"
  | "curriculum"
  | "questions"
  | "analytics"
  | "settings"
  | "arena"
  | "competitive"
  | "upload"
  | "integrity"
  | "departments";

export interface NavItem {
  href: string;
  label: string;
  shortLabel?: string;
  group?: string;
  mobilePrimary?: boolean;
  icon: NavIconKey;
}

const ICONS: Record<NavIconKey, React.ComponentType<{ className?: string }>> = {
  dashboard: LayoutDashboard,
  study: GraduationCap,
  notes: FileText,
  subjects: BookOpen,
  history: History,
  practice: Sparkles,
  profile: User,
  students: Users,
  curriculum: FolderTree,
  questions: FileQuestion,
  analytics: BarChart3,
  settings: Settings,
  arena: Swords,
  competitive: Trophy,
  upload: Upload,
  integrity: ShieldAlert,
  departments: Building2,
};

export const STUDENT_NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", shortLabel: "Home", group: "Overview", mobilePrimary: true, icon: "dashboard" },
  { href: "/study", label: "Study Hub", shortLabel: "Study", group: "Study", mobilePrimary: true, icon: "study" },
  { href: "/notes", label: "Study Notes", shortLabel: "Notes", group: "Study", icon: "notes" },
  { href: "/subjects", label: "Subjects & Assessments", shortLabel: "Subjects", group: "Study", icon: "subjects" },
  { href: "/practice", label: "Practice", shortLabel: "Practice", group: "Study", mobilePrimary: true, icon: "practice" },
  { href: "/quizzes", label: "Quizzes & Exams", shortLabel: "Quizzes", group: "Study", mobilePrimary: true, icon: "questions" },
  { href: "/arena", label: "Academic Arena", shortLabel: "Arena", group: "Compete", icon: "arena" },
  { href: "/rankings", label: "Rankings", shortLabel: "Rankings", group: "Compete", icon: "competitive" },
  { href: "/analytics", label: "Analytics", shortLabel: "Analytics", group: "Insights", icon: "analytics" },
  { href: "/history", label: "History", shortLabel: "History", group: "Insights", icon: "history" },
  { href: "/profile", label: "Profile & Subjects", shortLabel: "Profile", group: "Account", icon: "profile" },
];

export const ADMIN_NAV_ITEMS: NavItem[] = [
  { href: "/admin", label: "Dashboard", shortLabel: "Home", group: "Overview", mobilePrimary: true, icon: "dashboard" },
  { href: "/admin/analytics", label: "Analytics", shortLabel: "Analytics", group: "Overview", icon: "analytics" },
  { href: "/admin/departments", label: "Departments", shortLabel: "Depts", group: "Academic", icon: "departments" },
  { href: "/admin/curriculum/subjects", label: "Subjects & Topics", shortLabel: "Subjects", group: "Academic", icon: "subjects" },
  { href: "/admin/study-notes", label: "Study Notes", shortLabel: "Notes", group: "Learning Content", mobilePrimary: true, icon: "notes" },
  { href: "/admin/curriculum", label: "Question Bank", shortLabel: "Bank", group: "Learning Content", mobilePrimary: true, icon: "questions" },
  { href: "/admin/curriculum/bulk-import", label: "Bulk Import", shortLabel: "Import", group: "Learning Content", icon: "upload" },
  { href: "/admin/curriculum/import-history", label: "Import History", shortLabel: "History", group: "Learning Content", icon: "history" },
  { href: "/admin/practice", label: "Practice Bank", shortLabel: "Practice", group: "Learning Content", icon: "practice" },
  { href: "/admin/quiz-batches", label: "Quiz Batches", shortLabel: "Batches", group: "Assessments", icon: "curriculum" },
  { href: "/admin/students", label: "Student Directory", shortLabel: "Students", group: "Students", icon: "students" },
  { href: "/admin/arena", label: "Arena Control", shortLabel: "Arena", group: "Students", icon: "arena" },
  { href: "/admin/integrity-reviews", label: "Review Queue", shortLabel: "Reviews", group: "Integrity", mobilePrimary: true, icon: "integrity" },
  { href: "/admin/settings", label: "Settings", shortLabel: "Settings", group: "System", icon: "settings" },
];

interface AppShellProps {
  role: "student" | "admin";
  userId?: string;
  userName: string;
  userEmail: string;
  navItems: NavItem[];
  children: React.ReactNode;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0]}${parts[parts.length - 1]![0]}`.toUpperCase();
}

export function AppShell({
  role,
  userId,
  userName,
  userEmail,
  navItems,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { isOffline } = useOnlineStatus();
  const [mobileOpenPath, setMobileOpenPath] = useState<string | null>(null);
  const mobileOpen = mobileOpenPath === pathname;
  const setMobileOpen = React.useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      setMobileOpenPath((prevPath) => {
        const wasOpen = prevPath === pathname;
        const shouldOpen = typeof next === "function" ? next(wasOpen) : next;
        return shouldOpen ? pathname : null;
      });
    },
    [pathname]
  );

  const [collapsed, setCollapsed] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  // Restore sidebar collapse preference on desktop without synchronous setState in effect
  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      try {
        const saved = window.localStorage.getItem("praevail.sidebar.collapsed");
        if (saved === "1") setCollapsed(true);
      } catch {
        // Ignore storage access errors
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("praevail.sidebar.collapsed", next ? "1" : "0");
      } catch {
        // Ignore
      }
      return next;
    });
  }

  // Body scroll lock + Escape key when mobile drawer is open
  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setMobileOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileOpen]);

  async function handleLogout() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/sign-out", { method: "POST", credentials: "include" }).catch(() => {});
      await clearSwUserCaches();
      if (userId) {
        await clearUserOfflineData(userId, { preservePendingSync: true }).catch(() => {});
      }
      queryClient.clear();
      router.replace("/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  // Exact most-specific route matching so parent routes (e.g. /admin/curriculum) never collide with children (/admin/curriculum/subjects)
  const isActive = (href: string) => {
    if (href === "/dashboard" || href === "/admin") {
      return pathname === href;
    }
    if (href === "/arena") {
      return pathname === "/arena" || pathname.startsWith("/arena/battles");
    }
    const matchesSelf = pathname === href || pathname.startsWith(`${href}/`);
    if (!matchesSelf) return false;

    const hasMoreSpecificSibling = navItems.some(
      (other) =>
        other.href !== href &&
        other.href.startsWith(`${href}/`) &&
        (pathname === other.href || pathname.startsWith(`${other.href}/`))
    );
    return !hasMoreSpecificSibling;
  };

  const groupedNav = useMemo(() => {
    const groups: Array<{ title: string; items: NavItem[] }> = [];
    const map = new Map<string, NavItem[]>();
    for (const item of navItems) {
      const key = item.group ?? (role === "admin" ? "Administration" : "Workspace");
      const list = map.get(key);
      if (list) {
        list.push(item);
      } else {
        const next = [item];
        map.set(key, next);
        groups.push({ title: key, items: next });
      }
    }
    return groups;
  }, [navItems, role]);

  const activeNavItem = navItems.find((item) => isActive(item.href));
  const initials = getInitials(userName);

  const primaryMobileItems = useMemo(() => {
    const flagged = navItems.filter((i) => i.mobilePrimary);
    return (flagged.length >= 4 ? flagged : navItems).slice(0, 4);
  }, [navItems]);

  const primaryHrefSet = useMemo(
    () => new Set(primaryMobileItems.map((i) => i.href)),
    [primaryMobileItems]
  );
  const isMoreActive = navItems.some(
    (item) => !primaryHrefSet.has(item.href) && isActive(item.href)
  );

  const renderNavContent = (isCompactDesktop: boolean) => (
    <div className="flex h-full flex-col justify-between">
      {/* Brand Header */}
      <div
        className={cn(
          "flex h-14 shrink-0 items-center border-b border-border/80 px-3",
          isCompactDesktop ? "justify-center" : "justify-between"
        )}
      >
        <Link
          href={role === "admin" ? "/admin" : "/dashboard"}
          onClick={() => setMobileOpen(false)}
          className={cn(
            "flex min-w-0 items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            isCompactDesktop && "justify-center"
          )}
          title="Praevail"
        >
          <img
            src="/icons/icon.svg"
            alt="Praevail"
            className="h-7 w-7 shrink-0 rounded-lg"
          />
          {!isCompactDesktop && (
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold tracking-[-0.02em] leading-none text-foreground">
                Praevail
              </p>
              <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                {role === "admin" ? "Admin Console" : "Student Portal"}
              </p>
            </div>
          )}
        </Link>

        {!isCompactDesktop && (
          <>
            <button
              type="button"
              onClick={toggleCollapsed}
              className="hidden lg:inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground cursor-pointer"
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden h-8 w-8"
              aria-label="Close Navigation Menu"
              onClick={() => setMobileOpen(false)}
            >
              <X className="h-4 w-4" />
            </Button>
          </>
        )}
      </div>

      {/* Grouped Navigation */}
      <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
        {isCompactDesktop && (
          <div className="flex justify-center pb-1">
            <button
              type="button"
              onClick={toggleCollapsed}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground cursor-pointer"
              aria-label="Expand sidebar"
              title="Expand sidebar"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          </div>
        )}

        <nav className="space-y-4" aria-label="Main Navigation">
          {groupedNav.map((group) => (
            <div key={group.title} className="space-y-0.5">
              {!isCompactDesktop && (
                <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.07em] text-muted-foreground/75">
                  {group.title}
                </p>
              )}
              {group.items.map((item) => {
                const Icon = ICONS[item.icon] ?? BookMarked;
                const active = isActive(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setMobileOpen(false)}
                    title={isCompactDesktop ? item.label : undefined}
                    className={cn(
                      "group relative flex items-center rounded-lg text-[13px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isCompactDesktop
                        ? "h-9 w-9 mx-auto justify-center"
                        : "min-h-9 gap-2.5 px-2.5 py-1.5",
                      active
                        ? "bg-accent text-accent-foreground font-semibold"
                        : "text-muted-foreground hover:bg-secondary/80 hover:text-foreground"
                    )}
                  >
                    <Icon
                      className={cn(
                        "h-4 w-4 shrink-0 transition-colors",
                        active
                          ? "text-primary"
                          : "text-muted-foreground/90 group-hover:text-foreground"
                      )}
                    />
                    {!isCompactDesktop && <span className="truncate">{item.label}</span>}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
      </div>

      {/* Footer Account Block */}
      <div className="shrink-0 border-t border-border/80 p-2.5 space-y-1.5">
        {!isCompactDesktop ? (
          <div className="flex items-center gap-2.5 rounded-lg px-2 py-1.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/12 text-xs font-semibold text-primary">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="truncate text-xs font-semibold text-foreground">{userName}</p>
                {role === "admin" && (
                  <Badge variant="default" className="px-1.5 py-0 text-[10px]">
                    <Shield className="h-2.5 w-2.5" /> Admin
                  </Badge>
                )}
              </div>
              <p className="truncate text-[11px] text-muted-foreground">{userEmail}</p>
            </div>
          </div>
        ) : (
          <div
            className="mx-auto flex h-8 w-8 items-center justify-center rounded-full bg-primary/12 text-xs font-semibold text-primary"
            title={`${userName} (${userEmail})`}
          >
            {initials}
          </div>
        )}

        <Button
          variant="ghost"
          size={isCompactDesktop ? "icon" : "sm"}
          className={cn(
            "text-muted-foreground hover:text-foreground",
            isCompactDesktop ? "mx-auto flex h-8 w-8" : "w-full justify-start px-2.5"
          )}
          disabled={signingOut}
          onClick={handleLogout}
          title={isCompactDesktop ? "Sign out" : undefined}
        >
          {signingOut ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <LogOut className="h-3.5 w-3.5" />
          )}
          {!isCompactDesktop && <span>{signingOut ? "Signing out..." : "Sign out"}</span>}
        </Button>
      </div>
    </div>
  );

  return (
    <AppUserProvider value={{ userId, userName, userEmail, role }}>
      <div className="min-h-screen bg-background lg:flex">
        <OfflineSyncCoordinator userId={userId} role={role} />
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground focus:shadow-lg"
        >
          Skip to main content
        </a>

        {/* Desktop Sidebar */}
        <aside
          className={cn(
            "hidden lg:fixed lg:inset-y-0 lg:flex lg:flex-col lg:border-r lg:border-border lg:bg-card transition-[width] duration-150",
            collapsed ? "lg:w-16" : "lg:w-60"
          )}
        >
          {renderNavContent(collapsed)}
        </aside>

        {/* Mobile & Tablet Top Header */}
        <header className="sticky top-0 z-40 flex h-13 items-center justify-between gap-2 border-b border-border bg-card/95 backdrop-blur-md px-3.5 sm:px-5 lg:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link
              href={role === "admin" ? "/admin" : "/dashboard"}
              className="flex shrink-0 items-center gap-2"
            >
              <img src="/icons/icon.svg" alt="Praevail" className="h-7 w-7 rounded-lg" />
            </Link>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold tracking-[-0.015em] text-foreground">
                {activeNavItem?.label ?? "Praevail"}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {isOffline && (
              <Badge variant="warning" className="gap-1 text-[11px]">
                <WifiOff className="h-3 w-3" />
                Offline
              </Badge>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9"
              aria-label="Toggle Menu"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen((prev) => !prev)}
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </Button>
          </div>
        </header>

        {/* Mobile & Tablet Slide-Over Drawer */}
        {mobileOpen && (
          <div
            className="fixed inset-0 z-50 lg:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
          >
            <div
              className="mg-dialog-overlay fixed inset-0 bg-[#0d1614]/45 backdrop-blur-[2px]"
              onClick={() => setMobileOpen(false)}
            />
            <div className="fixed inset-y-0 left-0 w-[min(18.5rem,86vw)] border-r border-border bg-card shadow-[var(--shadow-floating)]">
              {renderNavContent(false)}
            </div>
          </div>
        )}

        {/* Main Content */}
        <main
          id="main-content"
          className={cn(
            "min-w-0 flex-1 transition-[padding] duration-150",
            collapsed ? "lg:pl-16" : "lg:pl-60"
          )}
        >
          {isOffline && (
            <div
              role="status"
              aria-live="polite"
              className="border-b border-amber-200/80 bg-amber-50/90 px-4 py-2 text-xs text-amber-950 sm:px-6 lg:px-8"
            >
              <div className="mx-auto flex max-w-6xl items-center gap-2">
                <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                <span>
                  <strong>Offline Mode</strong> — Downloaded subjects and practice remain available.
                  Reconnect to sync progress or take online-only exams.
                </span>
              </div>
            </div>
          )}
          <div className="mx-auto w-full max-w-6xl px-4 pb-24 pt-5 sm:px-6 sm:pt-6 lg:px-8 lg:pb-10 lg:pt-7">
            {children}
          </div>
        </main>

        {/* Mobile & Tablet Bottom Tab Bar */}
        <nav
          aria-label="Quick Mobile Navigation"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] lg:hidden"
        >
          <div className="mx-auto grid max-w-xl grid-cols-5">
            {primaryMobileItems.map((item) => {
              const Icon = ICONS[item.icon] ?? BookMarked;
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex min-h-[54px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium transition-colors",
                    active ? "text-primary" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute top-0 left-1/2 h-0.5 w-7 -translate-x-1/2 rounded-b-full bg-primary"
                    />
                  )}
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="max-w-full truncate">{item.shortLabel ?? item.label}</span>
                </Link>
              );
            })}

            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="More navigation options"
              aria-expanded={mobileOpen}
              className={cn(
                "relative flex min-h-[54px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium transition-colors cursor-pointer",
                isMoreActive || mobileOpen
                  ? "text-primary"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {(isMoreActive || mobileOpen) && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 h-0.5 w-7 -translate-x-1/2 rounded-b-full bg-primary"
                />
              )}
              <MoreHorizontal className="h-4 w-4 shrink-0" />
              <span>More</span>
            </button>
          </div>
        </nav>
      </div>
    </AppUserProvider>
  );
}
