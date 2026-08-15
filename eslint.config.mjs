import eslint from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import eslintPluginUnicorn from 'eslint-plugin-unicorn';
import eslintConfigPrettier from 'eslint-config-prettier';

export default tseslint.config(
    /**
     * Excluded files
     */
    {
        ignores: [
            'dist',
            'node_modules',
            'coverage',
            'eslint.config.mjs',
            // Not tracked: the parity harness against a sibling checkout, which is not part of
            // this package and cannot be linted without that checkout's types.
            'local',
            // Stryker's sandbox is a copy of the tree; linting it doubles every finding and fails
            // outright when a run is interrupted and the directory survives.
            '.stryker-tmp',
            'reports'
        ]
    },

    /**
     * Base eslint
     */
    eslint.configs.recommended,

    /**
     * Typescript presets
     */
    ...tseslint.configs.recommended,
    ...tseslint.configs.recommendedTypeChecked,
    ...tseslint.configs.strictTypeChecked,
    ...tseslint.configs.stylisticTypeChecked,

    /**
     * Unicorn plugin
     */
    eslintPluginUnicorn.configs.recommended,

    /**
     * Global parser + dedicated eslint tsconfig
     */
    {
        languageOptions: {
            parserOptions: {
                // projectService: true, this would create problems with tests, better to use a
                // specific tsconfig
                project: ['./tsconfig.eslint.json'],
                tsconfigRootDir: import.meta.dirname
            }
        }
    },

    /**
     * All global rules
     */
    {
        languageOptions: {
            globals: {
                ...globals.node
            },
            ecmaVersion: 'latest',
            sourceType: 'module'
        },

        rules: {
            /**
             * Some generic rules that don't require explanations or guides
             */
            'no-console': 'warn',
            'no-debugger': 'warn',
            '@typescript-eslint/no-non-null-assertion': 'off',
            'no-nested-ternary': 'off',
            'unicorn/no-nested-ternary': 'off',
            'unicorn/prefer-top-level-await': 'off',

            /**
             * A type-only import is a different thing from a value import: it disappears at
             * runtime. Saying so is what lets `isolatedModules` and the CommonJS build agree.
             */
            '@typescript-eslint/consistent-type-imports': 'error',

            /**
             *
             */
            '@typescript-eslint/restrict-plus-operands': [
                'error',
                {
                    allowNumberAndString: true
                }
            ],

            /**
             * A status code, a port and a sort key are numbers, and they are interpolated into the
             * documents this package writes on nearly every line. Requiring String() around each
             * one would bury the text being built.
             */
            '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],

            /**
             * Naming conventions for everything and
             * then some specifications based on type of the element
             *
             * No `I`/`E` prefix rule, unlike the sibling toolkit: the type names here are the
             * package's published vocabulary — `Section`, `Probe`, `GenerateOptions` — and a
             * Hungarian prefix on a public API reads as noise to everyone outside this repo.
             */
            '@typescript-eslint/naming-convention': [
                'error',
                {
                    selector: 'default',
                    format: ['camelCase', 'PascalCase'],
                    leadingUnderscore: 'allow',
                    trailingUnderscore: 'allow'
                },
                {
                    selector: 'variable',
                    format: ['camelCase', 'UPPER_CASE', 'PascalCase'],
                    leadingUnderscore: 'allow',
                    trailingUnderscore: 'allow'
                },
                {
                    selector: ['class', 'typeLike', 'typeParameter', 'enum'],
                    format: ['PascalCase']
                },
                {
                    selector: ['function'],
                    format: ['camelCase'],
                    leadingUnderscore: 'allow'
                },
                {
                    // A key in this codebase is frequently a wire-format field name someone else
                    // chose — `_postman_id`, `schema_version`, `application/json` — so the rule
                    // cannot speak for them.
                    selector: ['memberLike', 'enumMember', 'objectLiteralProperty'],
                    format: null
                }
            ],

            // https://github.com/sindresorhus/eslint-plugin-unicorn/blob/HEAD/docs/rules/better-regex.md
            'unicorn/better-regex': 'warn',

            // https://github.com/sindresorhus/eslint-plugin-unicorn/blob/HEAD/docs/rules/consistent-destructuring.md
            'unicorn/consistent-destructuring': 'warn',

            // https://github.com/sindresorhus/eslint-plugin-unicorn/blob/HEAD/docs/rules/filename-case.md
            'unicorn/filename-case': [
                'error',
                {
                    case: 'camelCase'
                }
            ],

            // https://github.com/sindresorhus/eslint-plugin-unicorn/blob/HEAD/docs/rules/catch-error-name.md
            'unicorn/catch-error-name': [
                'error',
                {
                    name: 'error'
                }
            ],

            // https://github.com/sindresorhus/eslint-plugin-unicorn/blob/main/docs/rules/prevent-abbreviations.md
            'unicorn/prevent-abbreviations': [
                'error',
                {
                    replacements: {
                        i: false,
                        e: false,
                        len: false,
                        prop: false,
                        props: false,
                        opts: {
                            options: true
                        },
                        ref: {
                            reference: false
                        }
                    }
                }
            ],

            // https://github.com/sindresorhus/eslint-plugin-unicorn/blob/main/docs/rules/no-anonymous-default-export.md
            // Understandable but a pain to follow
            'unicorn/no-anonymous-default-export': 'off',

            // A generated document is JSON, and JSON has null. Rewriting it as undefined would
            // change what the tools read.
            'unicorn/no-null': 'off',

            // This package never touches a DOM. The rule fires on `children[0]` of a parsed
            // Insomnia folder, which is an array of requests and not a NodeList.
            'unicorn/better-dom-traversing': 'off'
        }
    },

    /**
     * "Special" files names are better to be left untouched
     */
    {
        files: ['tests/**/*', 'scripts/**/*', '**/*.spec.ts', '**/*.test.ts'],
        rules: {
            'unicorn/filename-case': 'off',
            'unicorn/prevent-abbreviations': 'off'
        }
    },

    /**
     * Tests specific eslint config
     */
    {
        files: ['tests/**/*', '**/*.spec.ts', '**/*.test.ts'],

        languageOptions: {
            globals: {
                ...globals.jest
            }
        },

        rules: {
            // A test reads parsed YAML and JSON, which is `any` by construction. Asserting a type
            // onto it would be asserting the thing under test.
            '@typescript-eslint/no-explicit-any': 'off',
            '@typescript-eslint/no-unsafe-argument': 'off',
            '@typescript-eslint/no-unsafe-assignment': 'off',
            '@typescript-eslint/no-unsafe-member-access': 'off',
            '@typescript-eslint/no-unsafe-call': 'off',
            '@typescript-eslint/no-unsafe-return': 'off',
            // Passing `undefined` explicitly is frequently the case under test — "what does this
            // do when the caller omits the argument". Autofixing it away deletes the assertion.
            'unicorn/no-useless-undefined': 'off',
            // ts-jest transpiles the suite to CommonJS, where `import.meta` does not exist.
            'unicorn/prefer-module': 'off',
            // A helper that closes over the fixture under test belongs beside it, not hoisted to
            // the top of the file away from the cases that explain it.
            'unicorn/consistent-function-scoping': 'off'
        }
    },

    /**
     * Build and test tooling: plain node scripts, not part of the published package, so they are
     * linted without the type-aware program.
     */
    {
        files: ['scripts/**/*.mjs'],

        // The type-aware rules need a TypeScript program, and these plain node scripts are not in
        // one — they are tooling, not published source.
        extends: [tseslint.configs.disableTypeChecked],

        rules: {
            // A CLI script talks to the terminal and exits with a status; both are the interface,
            // not a smell.
            'no-console': 'off',
            'unicorn/no-process-exit': 'off',
            '@typescript-eslint/no-dynamic-delete': 'off'
        }
    },

    /**
     * Scripts written in TypeScript, run through tsx. Same terminal-facing interface as above.
     */
    {
        files: ['scripts/**/*.ts'],
        rules: {
            'no-console': 'off',
            'unicorn/no-process-exit': 'off'
        }
    },

    /**
     * CommonJS tooling config. Not TypeScript, so it is not in the type-aware program.
     */
    {
        files: ['**/*.cjs'],
        extends: [tseslint.configs.disableTypeChecked],
        languageOptions: {
            sourceType: 'commonjs',
            globals: { ...globals.node }
        }
    },

    /**
     * Prettier owns formatting. This turns off every rule the two would fight over, and has to
     * stay last so it wins.
     */
    eslintConfigPrettier
);
