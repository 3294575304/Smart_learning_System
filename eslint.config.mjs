import { FlatCompat } from "@eslint/eslintrc";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const filename = fileURLToPath(import.meta.url);
const directory = dirname(filename);
const compat = new FlatCompat({ baseDirectory: directory });

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    ignores: [
      ".next/**",
      ".next-verify/**",
      ".next-build/**",
      ".next.bak-*/**",
      "out/**",
      "build/**",
      ".data/**",
      "tmp/**",
      "output/**",
      "outputs/**",
      "artifacts/**",
      "node_modules/**",
      "public/accreditation/pdf.worker.min.mjs",
      "coverage/**",
      "docs/visualizations/**",
      "next-env.d.ts",
    ],
  },
];

export default eslintConfig;
