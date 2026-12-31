"use client";

import { useId, useState } from "react";
import map from "@/data/maps/china-provinces.json";
import { provinceFill } from "@/services/super-admin/showcase-metrics";
import styles from "./showcase.module.css";

interface ChinaMapProps {
  counts: Record<string, number>;
  maxCount: number;
  selected: string;
  hovered: string | null;
  onSelect: (code: string) => void;
  onHover: (code: string | null) => void;
}

export function ChinaMap({
  counts,
  maxCount,
  selected,
  hovered,
  onSelect,
  onHover,
}: ChinaMapProps) {
  const uid = useId().replace(/:/g, "");
  const [focused, setFocused] = useState<string | null>(null);
  const active = map.provinces.find((province) => province.code === selected);
  const outlines = [selected, focused, hovered].filter(
    (code, index, codes): code is string =>
      code !== null && codes.lastIndexOf(code) === index,
  );
  return (
    <svg
      viewBox="0 0 1000 730"
      className={styles.map}
      role="group"
      aria-label="中国各省级地区系统使用高校分布，点击省份查看高校列表"
      onPointerLeave={() => onHover(null)}
    >
      <defs>
        <clipPath id={`${uid}-main`}>
          <rect x="0" y="0" width="1000" height="710" />
        </clipPath>
        <clipPath id={`${uid}-inset`}>
          <rect x="810" y="515" width="155" height="175" rx="4" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${uid}-main)`}>
        <g>
          {map.provinces.map((province) => (
            <path
              key={province.code}
              d={province.path}
              fill={provinceFill(counts[province.code] ?? 0, maxCount)}
              fillRule="evenodd"
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              className={styles.province}
              tabIndex={0}
              role="button"
              aria-label={`${province.name}，${counts[province.code] ?? 0} 所高校`}
              aria-pressed={selected === province.code}
              onClick={() => onSelect(province.code)}
              onPointerEnter={() => onHover(province.code)}
              onPointerLeave={() => onHover(null)}
              onFocus={() => {
                setFocused(province.code);
                onHover(province.code);
              }}
              onBlur={() => {
                setFocused(null);
                onHover(null);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect(province.code);
                }
              }}
            >
              <title>{`${province.name} · ${counts[province.code] ?? 0} 所高校`}</title>
            </path>
          ))}
          <path
            d={map.maritimePath}
            className={styles.sea}
            pointerEvents="none"
          />
        </g>
        <g aria-hidden="true">
          {map.provinces.map((province) => {
            const external =
              province.label[0] !== province.center[0] ||
              province.label[1] !== province.center[1];
            const count = counts[province.code] ?? 0;
            return (
              <g
                key={province.code}
                className={styles.label}
                onClick={() => onSelect(province.code)}
                onPointerEnter={() => onHover(province.code)}
                onPointerLeave={() => onHover(null)}
              >
                {external ? (
                  <path
                    d={`M${province.center.join(",")}L${province.label.join(",")}`}
                    className={styles.leader}
                  />
                ) : null}
                <text
                  x={province.label[0]}
                  y={province.label[1]}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize="12"
                  fontWeight={selected === province.code ? 700 : 500}
                  fill={
                    !external && count / maxCount > 0.4 ? "#fff" : "#3d5e77"
                  }
                  stroke={external ? "#fff" : provinceFill(count, maxCount)}
                  strokeWidth="2"
                  paintOrder="stroke"
                >
                  {province.shortName}
                </text>
              </g>
            );
          })}
        </g>
        {/* Draw interaction outlines last so neighboring fills cannot cover half the stroke.
            Hover keeps the default border color and only thickens; selection and keyboard
            focus use one step darker in the same blue family. */}
        <g aria-hidden="true" pointerEvents="none">
          {outlines.map((code) => {
            const province = map.provinces.find((item) => item.code === code);
            if (!province) return null;
            const emphasized = code === selected || code === focused;
            return (
              <path
                key={code}
                d={province.path}
                className={styles.outline}
                stroke={emphasized ? "#a3c6dd" : "#cddfec"}
                strokeWidth={code === focused ? 1.5 : emphasized ? 1.35 : 1.15}
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
        </g>
        {active ? (
          <g pointerEvents="none" aria-hidden="true">
            <circle
              cx={active.capital[0]}
              cy={active.capital[1]}
              r="7"
              className={styles.capitalRing}
            />
            <circle
              cx={active.capital[0]}
              cy={active.capital[1]}
              r="3"
              className={styles.capitalDot}
            />
          </g>
        ) : null}
      </g>
      <rect
        x="804"
        y="508"
        width="168"
        height="190"
        rx="4"
        className={styles.insetFrame}
      />
      <g clipPath={`url(#${uid}-inset)`} aria-hidden="true">
        {map.provinces.map((province) => (
          <path
            key={province.code}
            d={province.insetPath}
            fill={provinceFill(counts[province.code] ?? 0, maxCount)}
            fillRule="evenodd"
            className={styles.insetProvince}
          />
        ))}
        <path d={map.maritimeInsetPath} className={styles.sea} />
      </g>
      <text x="888" y="719" textAnchor="middle" className={styles.insetLabel}>
        南海诸岛
      </text>
    </svg>
  );
}
