import nestConfig from '@repo/eslint-config/nest';

export default [
  // Migrations are raw SQL written once and never edited afterwards (SPEC §2.1).
  { ignores: ['src/database/migrations/**'] },
  ...nestConfig,
  {
    // supertest response bodies are untyped JSON; asserting on them is the point of these tests.
    files: ['test/**/*.ts'],
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
    },
  },
];
