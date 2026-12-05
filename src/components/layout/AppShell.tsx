"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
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
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export interface NavItem {
  href: string;
  label: string;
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
    | "settings";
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
} as const;

export const STUDENT_NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: "dashboard" },
  { href: "/subjects", label: "Subjects", icon: "subjects" },
  { href: "/practice", label: "Practice", icon: "practice" },
  { href: "/history", label: "History", icon: "history" },
  { href: "/profile", label: "Profile", icon: "profile" },
];

export const ADMIN_NAV_ITEMS: NavItem[] = [
  { href: "/admin", label: "Overview", icon: "dashboard" },
  { href: "/admin/students", label: "Students", icon: "students" },
  { href: "/admin/curriculum", label: "Curriculum & Questions", icon: "curriculum" },
  { href: "/admin/practice", label: "Practice Bank", icon: "practice" },
  { href: "/admin/analytics", label: "Analytics & Exports", icon: "analytics" },
  { href: "/admin/settings", label: "Settings", icon: "settings" },
];

interface AppShellProps {
  role: "student" | "admin";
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

export function AppShell({ role, userName, userEmail, navItems, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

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
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  const isActive = (href: string) => {
    if (href === "/dashboard" || href === "/admin") {
      return pathname === href;
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const initials = getInitials(userName);

  const navContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-6">
        <div className="flex items-center justify-between px-2 pt-0.5">
          <Link
            href={role === "admin" ? "/admin" : "/dashboard"}
            onClick={() => setMobileOpen(false)}
            className="flex items-center gap-2.5 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground text-sm font-bold shadow-[0_2px_8px_rgb(26_86_219/0.3)] transition-transform group-hover:scale-[1.03]">
              M
            </div>
            <div>
              <p className="text-sm font-semibold tracking-[-0.015em] leading-none text-foreground">
                MasteryGate
              </p>
              <p className="mt-1 text-[11px] font-medium text-muted-foreground">
                {role === "admin" ? "Admin Console" : "Student Portal"}
              </p>
            </div>
          </Link>

          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden h-8 w-8"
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
                  "group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "bg-accent text-accent-foreground shadow-[inset_0_0_0_1px_rgb(26_86_219/0.12)]"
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
        <div className="flex items-center gap-2.5 rounded-xl bg-secondary/60 px-2.5 py-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/12 text-xs font-semibold text-primary">
            {initials}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <p className="truncate text-sm font-semibold text-foreground">{userName}</p>
              <Badge variant={role === "admin" ? "default" : "secondary"} className="text-[10px] px-1.5 py-0">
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
    <div className="min-h-screen bg-background lg:flex">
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

      {/* Mobile Header */}
      <header className="sticky top-0 z-40 flex items-center justify-between border-b border-border/90 bg-card/90 backdrop-blur-md px-4 py-3 lg:hidden">
        <Link href={role === "admin" ? "/admin" : "/dashboard"} className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground text-xs font-bold shadow-[0_2px_6px_rgb(26_86_219/0.28)]">
            M
          </div>
          <span className="text-sm font-semibold tracking-[-0.015em] text-foreground">MasteryGate</span>
        </Link>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Toggle Menu"
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen((prev) => !prev)}
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </Button>
      </header>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div
            className="mg-dialog-overlay fixed inset-0 bg-slate-950/45 backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
          />
          <div className="fixed inset-y-0 left-0 w-72 border-r border-border bg-card shadow-[var(--shadow-floating)]">
            {navContent}
          </div>
        </div>
      )}

      {/* Main Content */}
      <main id="main-content" className="flex-1 lg:pl-64">
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">{children}</div>
      </main>
    </div>
  );
}
