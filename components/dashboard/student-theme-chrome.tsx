"use client";

import { useEffect, useState } from "react";
import {
  readStoredStudentTheme,
  STUDENT_THEME_EVENT,
  type StudentThemeId,
} from "@/lib/student-theme";

export function useStudentTheme(enabled: boolean): StudentThemeId {
  const [theme, setTheme] = useState<StudentThemeId>("sky");

  useEffect(() => {
    if (!enabled) return;
    setTheme(readStoredStudentTheme());
    const onThemeChange = (event: Event) => {
      const detail = (event as CustomEvent<StudentThemeId>).detail;
      if (detail) setTheme(detail);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === "zhixue:student-theme") {
        setTheme(readStoredStudentTheme());
      }
    };
    window.addEventListener(STUDENT_THEME_EVENT, onThemeChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(STUDENT_THEME_EVENT, onThemeChange);
      window.removeEventListener("storage", onStorage);
    };
  }, [enabled]);

  return enabled ? theme : "sky";
}

export function StudentTopbarArt({ theme }: { theme: StudentThemeId }) {
  if (theme === "sky") return null;

  if (theme === "cloud") {
    return (
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute top-0 right-24 h-full w-72 opacity-90"
        fill="none"
        viewBox="0 0 280 64"
      >
        <path
          d="M24 56c22-16 54-18 80-6 22-22 60-24 88-6 22-14 54-12 74 8v12H12c0-4 5-6 12-8Z"
          fill="rgba(255,255,255,0.82)"
        />
        <path
          d="M44 22c7-5 15-5 20 0 5-5 13-5 20 0"
          stroke="rgba(2,132,199,0.24)"
          strokeLinecap="round"
          strokeWidth="1.3"
        />
      </svg>
    );
  }

  if (theme === "blossom") {
    return (
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute top-0 right-24 h-full w-72"
        fill="none"
        viewBox="0 0 280 60"
      >
        <path
          d="M12 44C88 16 176 20 264 40"
          stroke="rgba(190,24,93,0.15)"
          strokeDasharray="4 6"
          strokeWidth="1.2"
        />
        <path
          d="M196 14c-10-8-22-4-22 6 10 4 18 0 22-6Z"
          fill="rgba(244,114,182,0.28)"
        />
        <path
          d="M230 28c-8-6-18-2-18 6 8 2 14 0 18-6Z"
          fill="rgba(244,114,182,0.22)"
        />
      </svg>
    );
  }

  if (theme === "celadon") {
    return (
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute top-0 right-24 h-full w-72"
        fill="none"
        viewBox="0 0 300 60"
      >
        <path
          d="M18 46C92 14 188 18 286 44"
          stroke="rgba(15,118,110,0.16)"
          strokeWidth="1.4"
        />
        <path
          d="M218 14c-16-4-32 4-40 14 16 4 32-4 40-14Z"
          fill="rgba(15,118,110,0.16)"
        />
        <path
          d="M248 26c-14-2-28 6-34 18 14 2 28-6 34-18Z"
          fill="rgba(20,184,166,0.16)"
        />
      </svg>
    );
  }

  if (theme === "warm") {
    return (
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute top-0 right-24 h-full w-72"
        fill="none"
        viewBox="0 0 300 60"
      >
        <circle cx="236" cy="28" fill="rgba(245,158,11,0.14)" r="28" />
        <path
          d="M36 44C118 18 196 16 286 38"
          stroke="rgba(180,83,9,0.16)"
          strokeDasharray="5 7"
          strokeWidth="1.2"
        />
        <path
          d="M168 30c-10-12-3-24 10-25 4 13-2 21-10 25Z"
          fill="rgba(217,119,6,0.16)"
        />
      </svg>
    );
  }

  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute top-0 right-24 h-full w-80"
      fill="none"
      viewBox="0 0 320 60"
    >
      <path
        d="M12 46C88 16 176 42 252 16C282 6 304 10 320 16"
        stroke="rgba(79,70,229,0.2)"
        strokeWidth="1.4"
      />
      <path
        d="M242 12l2.5 7 7 2.5-7 2.5-2.5 7-2.5-7-7-2.5 7-2.5 2.5-7Z"
        fill="rgba(99,102,241,0.38)"
      />
      <circle cx="136" cy="30" fill="rgba(124,58,237,0.28)" r="2.5" />
    </svg>
  );
}

export function StudentSidebarArt({
  theme,
  collapsed,
}: {
  theme: StudentThemeId;
  collapsed: boolean;
}) {
  if (theme === "sky" || collapsed) return null;

  if (theme === "cloud") {
    return (
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-0 h-32 w-full"
        fill="none"
        preserveAspectRatio="none"
        viewBox="0 0 220 120"
      >
        <path
          d="M0 90c26-18 60-22 90-8 22-20 58-22 86-4 18-10 34-8 44 6v36H0V90Z"
          fill="rgba(255,255,255,0.82)"
        />
        <path
          d="M16 74c38-14 82-12 120 6"
          stroke="rgba(2,132,199,0.2)"
          strokeLinecap="round"
          strokeWidth="1.3"
        />
        <path
          d="M136 28c7-5 16-5 22 0 5-5 14-5 20 0"
          stroke="rgba(2,132,199,0.22)"
          strokeLinecap="round"
          strokeWidth="1.2"
        />
      </svg>
    );
  }

  if (theme === "blossom") {
    return (
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-0 h-36 w-full"
        fill="none"
        viewBox="0 0 204 150"
      >
        <path
          d="M196 18C156 38 128 74 108 124"
          stroke="rgba(190,24,93,0.18)"
          strokeLinecap="round"
          strokeWidth="1.5"
        />
        <path
          d="M160 42c-10-10-24-6-26 6 12 4 22 0 26-6Z"
          fill="rgba(244,114,182,0.28)"
        />
        <path
          d="M132 78c-12-8-24-2-24 10 12 2 20-2 24-10Z"
          fill="rgba(244,114,182,0.22)"
        />
        <path
          d="M64 112c-8-10-20-6-20 4 10 4 16 0 20-4Z"
          fill="rgba(244,114,182,0.22)"
        />
        <path
          d="M0 132C56 106 118 114 204 96"
          stroke="rgba(244,114,182,0.18)"
          strokeDasharray="4 7"
          strokeWidth="1.2"
        />
      </svg>
    );
  }

  if (theme === "celadon") {
    return (
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-0 h-36 w-full"
        fill="none"
        viewBox="0 0 204 150"
      >
        <path
          d="M194 22C158 40 132 72 116 118"
          stroke="rgba(15,118,110,0.22)"
          strokeLinecap="round"
          strokeWidth="1.6"
        />
        <path
          d="M158 44c-16-6-32 2-42 14 16 6 32-2 42-14Z"
          fill="rgba(15,118,110,0.14)"
        />
        <path
          d="M140 74c-18-2-32 10-40 24 18 2 32-10 40-24Z"
          fill="rgba(20,184,166,0.14)"
        />
        <path
          d="M0 126C52 100 108 102 162 124C182 132 194 124 204 116V150H0V126Z"
          fill="rgba(15,118,110,0.08)"
        />
      </svg>
    );
  }

  if (theme === "warm") {
    return (
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-0 h-36 w-full"
        fill="none"
        viewBox="0 0 204 150"
      >
        <circle cx="176" cy="118" fill="rgba(245,158,11,0.12)" r="48" />
        <circle
          cx="176"
          cy="118"
          r="80"
          stroke="rgba(180,83,9,0.12)"
          strokeDasharray="5 8"
          strokeWidth="1.1"
        />
        <path
          d="M88 106c-12-16-4-32 14-34 5 18-3 28-14 34Z"
          fill="rgba(217,119,6,0.15)"
        />
        <path
          d="M88 106c-4 10-8 16-14 22"
          stroke="rgba(180,83,9,0.22)"
          strokeLinecap="round"
          strokeWidth="1.2"
        />
      </svg>
    );
  }

  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute bottom-0 left-0 h-36 w-full"
      fill="none"
      viewBox="0 0 204 150"
    >
      <path
        d="M-8 130C48 78 116 104 168 54C186 36 196 32 210 36"
        stroke="rgba(79,70,229,0.2)"
        strokeLinecap="round"
        strokeWidth="1.5"
      />
      <path
        d="M10 144C66 100 130 122 186 76"
        stroke="rgba(124,58,237,0.13)"
        strokeLinecap="round"
        strokeWidth="1.2"
      />
      <path
        d="M156 48l2.5 7.5 7.5 2.5-7.5 2.5-2.5 7.5-2.5-7.5-7.5-2.5 7.5-2.5 2.5-7.5Z"
        fill="rgba(99,102,241,0.36)"
      />
      <circle cx="88" cy="96" fill="rgba(124,58,237,0.26)" r="2.8" />
    </svg>
  );
}
