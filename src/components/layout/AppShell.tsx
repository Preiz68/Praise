"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { onAuthStateChanged, signInWithCustomToken, signOut } from "firebase/auth";
import {
  LayoutDashboard,
  BookOpen,
  History,
  Sparkles,
  User,
  LogOut,
  Menu,
  X,
  Users,
  FolderTree,
  FileQuestion,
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
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { getFirebaseClientAuth } from "@/lib/firebase/client";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { clearSwUserCaches } from "@/lib/pwa/sw-bridge";
import { clearUserOfflineData } from "@/lib/offline/db";
import { OfflineSyncCoordinator } from "@/components/pwa/OfflineSyncCoordinator";
import { AppUserProvider } from "@/components/providers/UserContext";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export interface NavItem {
  href: string;
  label: string;
  shortLabel?: string;
  icon:
    | "dashboard"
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
    | "integrity";
}

const ICONS = {
  dashboard: LayoutDashboard,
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
} as const;

export const STUDENT_NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", shortLabel: "Home", icon: "dashboard" },
  { href: "/quizzes", label: "Quizzes & Challenges", shortLabel: "Quizzes", icon: "questions" },
  { href: "/subjects", label: "Subjects", shortLabel: "Subjects", icon: "subjects" },
  { href: "/arena", label: "Academic Arena", shortLabel: "Arena", icon: "arena" },
  { href: "/practice", label: "Practice", shortLabel: "Practice", icon: "practice" },
  { href: "/rankings", label: "Rankings", shortLabel: "Rankings", icon: "competitive" },
  { href: "/analytics", label: "Analytics", shortLabel: "Analytics", icon: "analytics" },
  { href: "/history", label: "History", shortLabel: "History", icon: "history" },
  { href: "/profile", label: "Profile", shortLabel: "Profile", icon: "profile" },
];

export const ADMIN_NAV_ITEMS: NavItem[] = [
  { href: "/admin", label: "Overview", shortLabel: "Home", icon: "dashboard" },
  { href: "/admin/quiz-batches", label: "Quiz Batches", shortLabel: "Batches", icon: "curriculum" },
  { href: "/admin/integrity-reviews", label: "Integrity Reviews", shortLabel: "Reviews", icon: "integrity" },
  { href: "/admin/curriculum", label: "Question Bank", shortLabel: "Bank", icon: "questions" },
  { href: "/admin/curriculum/bulk-import", label: "Bulk Import", shortLabel: "Import", icon: "upload" },
  { href: "/admin/curriculum/subjects", label: "Subjects & Topics", shortLabel: "Subjects", icon: "subjects" },
  { href: "/admin/curriculum/import-history", label: "Import History", shortLabel: "History", icon: "history" },
  { href: "/admin/students", label: "Students", shortLabel: "Students", icon: "students" },
  { href: "/admin/arena", label: "Arena Control", shortLabel: "Arena", icon: "arena" },
  { href: "/admin/practice", label: "Practice Bank", shortLabel: "Practice", icon: "practice" },
  { href: "/admin/analytics", label: "Analytics & Exports", shortLabel: "Analytics", icon: "analytics" },
  { href: "/admin/settings", label: "Settings", shortLabel: "Settings", icon: "settings" },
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
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  // Keep Firebase Client Auth synchronized with the server-verified `__session` identity
  // so Firestore real-time listeners (e.g., Arena live battles) never use stale or missing client auth.
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    let syncing = false;
    let unsubscribe: (() => void) | undefined;

    try {
      const clientAuth = getFirebaseClientAuth();
      unsubscribe = onAuthStateChanged(clientAuth, async (fbUser) => {
        if (cancelled || syncing) return;
        if (fbUser && fbUser.uid === userId) return;

        syncing = true;
        try {
          const res = await fetch("/api/auth/session", {
            method: "GET",
            cache: "no-store",
          });
          if (!res.ok) {
            if ((res.status === 401 || res.status === 403) && !cancelled) {
              await signOut(clientAuth).catch(() => {});
              queryClient.clear();
              router.replace("/login?error=session_expired");
              router.refresh();
            }
            return;
          }
          const data = (await res.json()) as { customToken?: string };
          if (data.customToken && !cancelled) {
            await signInWithCustomToken(clientAuth, data.customToken);
          }
        } catch {
          // Non-fatal: REST endpoints still rely on HttpOnly __session cookie
        } finally {
          syncing = false;
        }
      });
    } catch {
      // Ignore if client Firebase config is unavailable in test harness
    }

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [userId, queryClient, router]);

  useEffect(() => {
    if (!mobileOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setMobileOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  async function handleLogout() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
      try {
        await signOut(getFirebaseClientAuth());
      } catch {
        // Ignore client SDK sign-out errors
      }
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

  const isActive = (href: string) => {
    if (href === "/dashboard" || href === "/admin" || href === "/arena") {
      if (href === "/arena") {
        return pathname === "/arena" || pathname.startsWith("/arena/battles");
      }
      return pathname === href;
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const initials = getInitials(userName);
  const primaryMobileItems = navItems.slice(0, 4);
  const moreMobileItems = navItems.slice(4);
  const isMoreActive = moreMobileItems.some((item) => isActive(item.href));

  const navContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-6 overflow-y-auto">
        <div className="flex items-center justify-between px-2 pt-0.5">
          <Link
            href={role === "admin" ? "/admin" : "/dashboard"}
            onClick={() => setMobileOpen(false)}
            className="flex items-center gap-2.5 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
          >
            <img
              src="/icons/icon.svg"
              alt="Praevail"
              className="h-9 w-9 shrink-0 rounded-xl shadow-[0_2px_8px_rgb(12_110_92/0.25)] transition-transform group-hover:scale-[1.03]"
            />
            <div>
              <p className="text-sm font-bold tracking-[-0.02em] leading-none text-foreground">
                Praevail
              </p>
              <p className="mt-1 text-[11px] font-medium text-muted-foreground">
                {role === "admin" ? "Admin Console" : "Student Portal"}
              </p>
            </div>
          </Link>

          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden h-9 w-9"
            aria-label="Close Navigation Menu"
            onClick={() => setMobileOpen(false)}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <nav className="space-y-1" aria-label="Main Navigation">
          <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground/80">
            {role === "admin" ? "Administration" : "Workspace"}
          </p>
          {navItems.map((item) => {
            const Icon = ICONS[item.icon];
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                onClick={() => setMobileOpen(false)}
                className={cn(
                  "group relative flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "bg-accent text-accent-foreground shadow-[inset_0_0_0_1px_rgb(12_110_92/0.16)]"
                    : "text-muted-foreground hover:bg-secondary/90 hover:text-foreground"
                )}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-primary"
                  />
                )}
                <Icon
                  className={cn(
                    "h-4 w-4 shrink-0 transition-colors",
                    active ? "text-primary" : "text-muted-foreground group-hover:text-foreground"
                  )}
                />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="space-y-3 border-t border-border/80 pt-4">
        <div className="flex items-center gap-2.5 rounded-xl bg-secondary/70 px-2.5 py-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/14 text-xs font-bold text-primary">
            {initials}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <p className="truncate text-sm font-semibold text-foreground">{userName}</p>
              <Badge
                variant={role === "admin" ? "default" : "secondary"}
                className="text-[10px] px-1.5 py-0"
              >
                {role === "admin" ? (
                  <>
                    <Shield className="h-2.5 w-2.5" /> Admin
                  </>
                ) : (
                  "Student"
                )}
              </Badge>
            </div>
            <p className="truncate text-xs text-muted-foreground">{userEmail}</p>
          </div>
        </div>

        <Button
          variant="ghost"
          className="w-full justify-start text-muted-foreground hover:text-foreground"
          disabled={signingOut}
          onClick={handleLogout}
        >
          {signingOut ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
          {signingOut ? "Signing out..." : "Sign out"}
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
      <aside className="hidden lg:fixed lg:inset-y-0 lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-border/90 lg:bg-card">
        {navContent}
      </aside>

      {/* Mobile & Tablet Top Header */}
      <header className="sticky top-0 z-40 flex items-center justify-between border-b border-border/90 bg-card/90 backdrop-blur-md px-4 py-2.5 lg:hidden">
        <Link
          href={role === "admin" ? "/admin" : "/dashboard"}
          className="flex items-center gap-2.5 min-w-0"
        >
          <img
            src="/icons/icon.svg"
            alt="Praevail"
            className="h-8 w-8 shrink-0 rounded-lg shadow-[0_2px_6px_rgb(12_110_92/0.25)]"
          />
          <div className="min-w-0">
            <span className="block truncate text-sm font-bold tracking-[-0.02em] text-foreground">
              Praevail
            </span>
          </div>
        </Link>

        <div className="flex items-center gap-2">
          {isOffline && (
            <Badge variant="warning" className="gap-1 text-[11px]">
              <WifiOff className="h-3 w-3" />
              Offline
            </Badge>
          )}
          <div className="hidden sm:flex items-center gap-2 rounded-full bg-secondary/70 px-2.5 py-1 text-xs font-medium text-foreground">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary/15 text-[10px] font-bold text-primary">
              {initials}
            </span>
            <span className="max-w-[140px] truncate">{userName}</span>
          </div>
          <Button
            variant="ghost"
            size="icon"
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
            className="mg-dialog-overlay fixed inset-0 bg-[#0b1613]/50 backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
          />
          <div className="fixed inset-y-0 left-0 w-[min(20rem,86vw)] border-r border-border bg-card shadow-[var(--shadow-floating)]">
            {navContent}
          </div>
        </div>
      )}

      {/* Main Content */}
      <main id="main-content" className="flex-1 lg:pl-64">
        {isOffline && (
          <div
            role="status"
            aria-live="polite"
            className="border-b border-warning/25 bg-warning/10 px-4 py-2 text-xs text-foreground sm:px-6 lg:px-8"
          >
            <div className="mx-auto flex max-w-6xl items-center gap-2">
              <WifiOff className="h-3.5 w-3.5 shrink-0 text-warning" />
              <span>
                <strong>Offline Mode</strong> — You can access downloaded subjects and practice
                offline. Connect to sync updates or take online-only exams.
              </span>
            </div>
          </div>
        )}
        <div className="mx-auto max-w-6xl px-4 pb-24 pt-5 sm:px-6 sm:pt-7 lg:px-8 lg:pb-10 lg:pt-8">
          {children}
        </div>
      </main>

      {/* Mobile & Tablet Bottom Tab Bar */}
      <nav
        aria-label="Quick Mobile Navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border/90 bg-card/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <div className="mx-auto grid max-w-xl grid-cols-5">
          {primaryMobileItems.map((item) => {
            const Icon = ICONS[item.icon];
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex min-h-[58px] flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors",
                  active ? "text-primary" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 left-1/2 h-0.5 w-8 -translate-x-1/2 rounded-b-full bg-primary"
                  />
                )}
                <Icon className="h-4.5 w-4.5 shrink-0" />
                <span className="truncate max-w-full">{item.shortLabel ?? item.label}</span>
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="More navigation options"
            aria-expanded={mobileOpen}
            className={cn(
              "relative flex min-h-[58px] flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors cursor-pointer",
              isMoreActive || mobileOpen
                ? "text-primary"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {(isMoreActive || mobileOpen) && (
              <span
                aria-hidden="true"
                className="absolute top-0 left-1/2 h-0.5 w-8 -translate-x-1/2 rounded-b-full bg-primary"
              />
            )}
            <MoreHorizontal className="h-4.5 w-4.5 shrink-0" />
            <span>More</span>
          </button>
        </div>
      </nav>
      </div>
    </AppUserProvider>
  );
}
