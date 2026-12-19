import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const config = [
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Leading underscores mark values left out on purpose (secrets stripped from views).
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      // React Compiler guidance. The app doesn't use the compiler, and these patterns
      // (reading the clock in a live game, syncing from localStorage) are deliberate. Kept visible as warnings.
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/purity': 'warn',
      // QR codes are generated data: URLs; next/image adds nothing for them.
      '@next/next/no-img-element': 'off',
    },
  },
  { ignores: ['.next/**', 'node_modules/**', 'next-env.d.ts', 'tests/e2e/**'] },
];
export default config;
