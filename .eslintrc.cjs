module.exports = {
  root: true,
  env: {
    es2022: true,
    browser: true,
    node: true,
    worker: true,
  },
  parser: "@typescript-eslint/parser",
  parserOptions: {
    ecmaVersion: 2022,
    sourceType: "module",
    ecmaFeatures: { jsx: true },
  },
  plugins: ["@typescript-eslint"],
  ignorePatterns: [
    "**/dist/**",
    "**/node_modules/**",
    "**/coverage/**",
    "apps/client/.prerender/**",
  ],
  rules: {
    "react/react-in-jsx-scope": "off",
    "react/jsx-no-bind": "off",
    "react/jsx-no-leaked-render": "off",
    "react-perf/jsx-no-new-function-as-prop": "off",
    "fp/no-nil": "off",
    "@typescript-eslint/consistent-type-definitions": "off",
    "@typescript-eslint/strict-boolean-expressions": "off",
    "@typescript-eslint/no-confusing-void-expression": "off",
  },
};
