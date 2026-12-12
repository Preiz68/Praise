"use client";

import React, { createContext, useContext } from "react";

export interface AppUserContextValue {
  userId?: string;
  userName: string;
  userEmail: string;
  role: "student" | "admin";
}

const UserContext = createContext<AppUserContextValue | null>(null);

export function AppUserProvider({
  value,
  children,
}: {
  value: AppUserContextValue;
  children: React.ReactNode;
}) {
  return <UserContext.Provider value={value}>{children}</UserContext.Provider>;
}

export function useAppUser(): AppUserContextValue | null {
  return useContext(UserContext);
}
