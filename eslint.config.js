import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import jsxA11y from 'eslint-plugin-jsx-a11y'

export default tseslint.config(
  {
    ignores: [
      'dist',
      'coverage',
      'playwright-report',
      'test-results',
      'node_modules',
      'src/ui/iconData.ts',
    ],
  },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx,js,mjs}'],
    languageOptions: {
      ecmaVersion: 2023,
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: { 'react-hooks': reactHooks, 'jsx-a11y': jsxA11y },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.flatConfigs.recommended.rules,
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' },
      ],
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      'no-console': ['error', { allow: ['error'] }],
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'react-hooks/set-state-in-effect': 'off',
      'jsx-a11y/no-autofocus': 'off',
      'jsx-a11y/label-has-associated-control': 'off',
      // Scrollable regions (data tables) must be keyboard-focusable (WCAG 2.1.1).
      'jsx-a11y/no-noninteractive-tabindex': ['error', { roles: ['tabpanel', 'region'] }],
    },
  },
  {
    // Layering: pure domain modules may not import UI, data, AI, workers or React.
    files: ['src/domain/**/*.ts'],
    ignores: ['src/domain/**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/data/*',
                '**/data',
                '**/ui/*',
                '**/features/*',
                '**/app/*',
                '**/ai/*',
                '**/workers/*',
              ],
              message: 'domain/ must stay pure (no UI/data/AI imports).',
            },
            {
              group: ['react', 'react-dom', 'dexie', 'dexie-react-hooks'],
              message: 'domain/ must not depend on React or Dexie.',
            },
          ],
        },
      ],
    },
  },
  {
    // No raw HTML injection anywhere in the app.
    files: ['src/**/*.tsx'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: 'Raw HTML is forbidden (XSS boundary).',
        },
      ],
    },
  },
  {
    files: [
      'scripts/**/*.mjs',
      'gateway/**/*.{ts,mjs}',
      'tests/**/*.ts',
      'eval/**/*.ts',
      'vite-plugins/**/*.ts',
      'deploy/**/*.mjs',
    ],
    rules: { 'no-console': 'off' },
  },
)
