"use client";
import { withHomeReturn } from "@/services/student-experience/home-navigation";
import Link from "next/link";
import React, { type ComponentPropsWithoutRef } from "react";

const CourseOrigin = React.createContext("");
export function CourseOriginProvider({
  suffix,
  children,
}: React.PropsWithChildren<{ suffix: string }>) {
  return (
    <CourseOrigin.Provider value={suffix}>{children}</CourseOrigin.Provider>
  );
}
export function useCourseHref(href: string) {
  const suffix = React.useContext(CourseOrigin);
  if (
    !suffix ||
    !/^\/student\/courses\/[^/?#]+\/(learning-center|knowledge-graph)\?/.test(
      href,
    )
  )
    return href;
  const url = new URL(href, "https://localhost");
  for (const [key, value] of new URLSearchParams(suffix))
    url.searchParams.set(key, value);
  return url.pathname + url.search + url.hash;
}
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
  const courseHref = useCourseHref(href);
  return <Link href={withHomeReturn(courseHref, home)} {...props} />;
}
