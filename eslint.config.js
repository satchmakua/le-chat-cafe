// Lint for the app, relay and eval code: every export is documented (TSDoc) and declares
// its return type. Type checking stays with `tsc --noEmit`; the tests are exempt.
import jsdoc from 'eslint-plugin-jsdoc';
import tseslint from 'typescript-eslint';

const code = ['src/**/*.{ts,tsx}', 'server/**/*.ts', 'eval/**/*.ts'];

export default [
  { ignores: ['dist/**', 'coverage/**', 'node_modules/**'] },
  { files: code, ...jsdoc.configs['flat/recommended-tsdoc-error'] },
  {
    files: code,
    languageOptions: { parser: tseslint.parser },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      'jsdoc/require-jsdoc': [
        'error',
        {
          publicOnly: true,
          require: {
            FunctionDeclaration: true,
            ClassDeclaration: true,
            MethodDefinition: true,
            ArrowFunctionExpression: true,
          },
          contexts: ['TSInterfaceDeclaration', 'TSTypeAliasDeclaration', 'TSEnumDeclaration'],
        },
      ],
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      // One blank line between the description and the first tag, as TSDoc writes it.
      'jsdoc/tag-lines': ['error', 'any', { startLines: 1 }],
      // TSDoc has no syntax for a destructured parameter's members; a component's props
      // are documented on its props interface instead.
      'jsdoc/require-param': ['error', { checkDestructured: false, checkDestructuredRoots: false }],
      'jsdoc/check-param-names': ['error', { checkDestructured: false }],
    },
  },
  // A component's output is its UI.
  { files: ['src/**/*.tsx'], rules: { 'jsdoc/require-returns': 'off' } },
];
