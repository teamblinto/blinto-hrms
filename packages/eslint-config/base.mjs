import eslint from '@eslint/js';
import eslintConfigPrettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

export const ignores = {
  ignores: [
    '**/dist/**',
    '**/.turbo/**',
    '**/.vite/**',
    '**/*.config.{js,cjs,mjs,ts,cts,mts}',
    // tsup bundles its config to `tsup.config.bundled_<id>.mjs` for a moment while a build
    // runs, and turbo runs a package's lint beside its build. ESLint would list the file and
    // then fail to open it once tsup had deleted it -- a race, not a lint problem.
    '**/*.config.bundled_*.{js,cjs,mjs}',
  ],
};

export default tseslint.config(
  ignores,
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: process.cwd(),
      },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-import-type-side-effects': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },
  eslintConfigPrettier,
);
