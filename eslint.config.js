// Lint rules that catch bugs, not style (formatting is left to the editor).
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'node_modules'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // FactoryView keeps the live FactoryRun in a ref and reads it while rendering on
      // purpose: the sim mutates it in place and a state tick re-renders. Revisit if
      // that state moves into React.
      'react-hooks/refs': 'off',
    },
  },
  {
    files: ['server/**/*.ts', 'tools/**/*.ts', 'ci/**/*.ts', 'vite.config.ts', 'eslint.config.js'],
    languageOptions: { globals: globals.node },
  },
);
