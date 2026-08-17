import nestConfig from '@repo/eslint-config/nest';

export default [
  // The Prisma client is generated TypeScript. It ships its own eslint-disable header,
  // but skipping it entirely keeps type-aware linting fast.
  { ignores: ['src/generated/**'] },
  ...nestConfig,
];
