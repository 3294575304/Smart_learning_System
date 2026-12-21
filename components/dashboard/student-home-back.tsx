import React from "react";
import { readHomeReturn } from "@/services/student-experience/home-navigation";
import { StudentBackLink } from "./student-back-link";

export function StudentHomeBack({ returnTo }: { returnTo?: unknown }) {
  const href = readHomeReturn(returnTo);
  if (!href) return null;
  return <StudentBackLink href={href}>返回学习主页</StudentBackLink>;
}
