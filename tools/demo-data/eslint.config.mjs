import baseConfig from '../../eslint.config.mjs';

/**
 * The demo-data tool, with the same deliberate exception to the module-boundary rule that
 * `tools/bootstrap-admin` and `tools/migration` carry.
 *
 * `@nx/enforce-module-boundaries` forbids importing an app's code from anywhere. This tool
 * writes through the server's **real** schemas and reads the server's facility constant: a
 * hand-written copy of a schema would let a demo record be one the API cannot read, and a copy
 * of the facility list would be a second source of truth for the only data the application
 * cannot invent. The exception is scoped to this project's files rather than added to the root
 * config, so the rule still forbids every other project from reaching into an app.
 */
export default [
  ...baseConfig,
  {
    files: ['**/*.ts'],
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        {
          enforceBuildableLibDependency: true,
          allow: ['@server/**'],
          depConstraints: [
            {
              sourceTag: '*',
              onlyDependOnLibsWithTags: ['*'],
            },
          ],
        },
      ],
    },
  },
];
