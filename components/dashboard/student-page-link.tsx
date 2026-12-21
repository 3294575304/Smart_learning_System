"use client";
import { withHomeReturn } from "@/services/student-experience/home-navigation";
import Link from "next/link";
import React, { type ComponentPropsWithoutRef } from "react";

const StudentHomeOrigin = React.createContext<string | undefined>(undefined);

export function StudentHomeLinks({
  home,
  children,
}: React.PropsWithChildren<{ home: string }>) {
  return (
    <StudentHomeOrigin.Provider value={home}>
      {children}
    </StudentHomeOrigin.Provider>
  );
}

/** 保留学生工作区外框，避免站内跳转整页刷新。 */
export function StudentPageLink({
  href,
  ...props
}: ComponentPropsWithoutRef<"a"> & { href: string }) {
  const home = React.useContext(StudentHomeOrigin);
  return <Link href={withHomeReturn(href, home)} {...props} />;
}
