import React from "react";
const illustrations = {
  assignment: (
    <>
      <g transform="rotate(-12 80 70)">
        <rect
          x="25"
          y="25"
          width="89"
          height="109"
          rx="10"
          fill="currentColor"
        />
        <rect
          x="33"
          y="15"
          width="86"
          height="111"
          rx="9"
          fill="white"
          stroke="currentColor"
          strokeWidth="2"
        />
        <path d="M52 16v110" stroke="#abc9fe" strokeWidth="3" />
        <path
          d="M26 40h15m-15 22h15M26 84h15m-15 22h15M66 40h34M66 56h24"
          stroke="currentColor"
          strokeWidth="5"
          strokeLinecap="round"
        />
      </g>
      <g transform="rotate(34 120 80)">
        <rect x="107" y="26" width="19" height="82" rx="4" fill="#ffbc52" />
        <path d="M107 108h19l-10 20z" fill="#f7d8a6" />
        <path d="M113 121h7l-4 8z" fill="#303f63" />
        <path d="M107 42h19" stroke="white" strokeWidth="5" />
      </g>
    </>
  ),
  exam: (
    <>
      <g transform="rotate(12 80 70)">
        <rect
          x="44"
          y="14"
          width="77"
          height="102"
          rx="9"
          fill="white"
          stroke="currentColor"
          strokeWidth="3"
        />
        <path
          d="M57 35h46M57 48h28"
          stroke="#b6a1ef"
          strokeWidth="5"
          strokeLinecap="round"
        />
      </g>
      <circle cx="80" cy="86" r="46" fill="currentColor" />
      <circle cx="80" cy="83" r="38" fill="white" />
      <path
        d="M80 59v24l19 10"
        stroke="currentColor"
        strokeLinecap="round"
        fill="none"
        strokeWidth="6"
      />
      <circle cx="80" cy="83" r="5" fill="#ffab40" />
    </>
  ),
  attendance: (
    <>
      <g transform="rotate(-8 80 70)">
        <rect
          x="26"
          y="30"
          width="108"
          height="95"
          rx="14"
          fill="currentColor"
        />
        <rect x="29" y="53" width="102" height="67" rx="9" fill="white" />
        <path
          d="M49 22v16m59-16v16"
          stroke="#154e5b"
          strokeWidth="9"
          strokeLinecap="round"
        />
        <path
          d="M46 72h1m19 0h1m19 0h1m-41 23h1m19 0h1"
          stroke="#9bd8ce"
          strokeWidth="11"
          strokeLinecap="round"
        />
      </g>
      <circle
        cx="119"
        cy="101"
        r="28"
        fill="#0db898"
        stroke="white"
        strokeWidth="4"
      />
      <path
        d="M107 101l8 8 16-18"
        fill="none"
        stroke="white"
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
  survey: (
    <>
      <path
        d="M42 39q0-15 15-15h76q14 0 14 15v42q0 13-14 13h-5v20l-25-20H57Q42 94 42 81Z"
        fill="#ffb656"
      />
      <path
        d="M18 64q0-13 15-13h66q15 0 15 13v37q0 13-15 13H56l-21 17v-17h-3q-14 0-14-13Z"
        fill="white"
        stroke="#e99651"
        strokeWidth="3"
      />
      <path
        d="M40 79h1m19 0h1m19 0h1"
        stroke="currentColor"
        strokeWidth="9"
        strokeLinecap="round"
      />
      <path
        d="M56 94q10 10 20 0"
        stroke="currentColor"
        strokeWidth="3"
        fill="none"
        strokeLinecap="round"
      />
    </>
  ),
};
export function TaskEntryArt({ kind }: { kind: keyof typeof illustrations }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 165 150" className="st-entry-art">
      <circle cx="84" cy="76" r="65" fill="currentColor" opacity=".07" />
      <path
        d="M10 30h14m-7-7v14m121 74h12m-6-6v12"
        stroke="currentColor"
        opacity=".42"
        strokeWidth="3"
        strokeLinecap="round"
      />
      {illustrations[kind]}
    </svg>
  );
}
