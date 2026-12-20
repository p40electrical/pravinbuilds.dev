import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "i18n-concat-linter",
  name: "React i18n Concatenation Linter",
  category: "frontend",
  tagline:
    "Lint React and TSX files for concatenated i18n translation strings, template literal fragments, JSX sibling splits, and dynamic keys with exact line numbers.",
  description:
    "Lint React and TSX code for concatenated i18n translation strings, template literal fragments, JSX sibling splits, and dynamic keys with line numbers.",
  keywords: [
    "eslint check concatenated i18n translation strings react",
    "i18n concatenation linter",
    "react i18n string concatenation",
    "i18next concatenated strings",
    "tsx translation string linter",
    "dynamic translation key check",
    "jsx text fragments i18n",
    "react intl message concatenation",
  ],
  relatedSlugs: ["graphql-query-inspector", "curl-to-javascript-fetch", "json-formatter"],
  execution: "local",
  privacyNote:
    "Your source code is scanned inside this tab; the code you paste and the findings it produces are never uploaded, logged, or saved.",
  howItWorks: [
    "Paste a React, JSX, or TSX file, or click Load Example to see flagged and safe patterns side by side.",
    "The scanner masks comments and string literals, then finds t(), i18n.t(), translate(), and $t() calls, template literals, and <Trans> blocks with line and column positions.",
    "Copy the readable findings report, the JSON diagnostics array, or an ESLint flat config with no-restricted-syntax rules that catches call-level concatenation in CI.",
  ],
  faqs: [
    {
      question: "Why is concatenating translated strings a bug in React apps?",
      answer:
        "String fragments lock the English word order and punctuation into code. Languages such as Japanese, Korean, and German reorder subject, object, and verb or change articles and case endings around an inserted value, so a translator cannot make 'Hello, ' + name + '!' read correctly in every language. One key with a placeholder, such as t('greeting', { name }) with \"Hello, {{name}}!\", lets each locale reorder the sentence.",
    },
    {
      question: "Which React i18n patterns does this linter detect?",
      answer:
        "It flags translated calls joined with +, template literals that mix t() with static text or other fragments, adjacent JSX fragments such as <Trans>Hello</Trans> and <Trans>World</Trans>, <Trans> children that use + or nested t(), and translation keys built with + or dynamic template literals. It supports t(), i18n.t(), translate(), $t(), and <Trans> from react-i18next.",
    },
    {
      question: "Is this a full JavaScript parser, and how does it compare with i18next-cli lint?",
      answer:
        "This tool is a browser-based pattern scanner that masks comments and strings before matching translation calls and JSX siblings, so it is fast and needs no install but is not a full TypeScript AST. i18next-cli lint also reports string concatenation (lint.checkConcatenation) and checks interpolation parameters and hardcoded strings across a whole project, so use both: this tool for instant checks and shareable line-level reports, and i18next-cli lint or ESLint in CI.",
    },
    {
      question: "How do I add a concatenation check to ESLint in CI?",
      answer:
        "Open the ESLint config tab and copy the flat-config block with no-restricted-syntax selectors for BinaryExpression, TemplateLiteral, and dynamic key patterns. It catches call-level concatenation without a custom plugin. Pair it with i18next-cli lint or your own AST rule if you also want JSX sibling fragments enforced in CI.",
    },
  ],
  datePublished: "2026-12-18",
  supportsEmbed: true,
};
