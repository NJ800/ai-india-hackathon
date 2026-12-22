import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const config = [
  {
    ignores: [
      ".next/**",
      "node_modules/**",
      "data/**",
      "next-env.d.ts",
      "coverage/**",
      ".claude/**",
    ],
  },
  ...nextCoreWebVitals,
  ...nextTypescript,
];

export default config;
