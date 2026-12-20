/**
@type {import('xo').FlatXoConfig}
*/
const xoConfig = [
  {
    ignores: ['dist', '**/*.md'],
  },
  {
    // Prettier formats the code (see `yarn lint`), so xo only checks logic.
    prettier: 'compat',
    space: true,
    semicolon: false,
    rules: {
      'unicorn/filename-case': 'off',
      '@stylistic/no-mixed-operators': 'off',
      'unicorn/consistent-boolean-name': 'off',
      'unicorn/consistent-class-member-order': 'off',
      // Tests are written in src/test and run from dist/test.
      'ava/no-ignored-test-files': 'off',
    },
  },
  {
    files: ['src/test/**'],
    rules: {
      // Shared fakes live next to the tests; they hold no tests of their own.
      'node-test/no-import-test-files': 'off',
      // Environments are written as the shell has them: PATH, TERM_PROGRAM.
      '@typescript-eslint/naming-convention': 'off',
    },
  },
]

export default xoConfig
