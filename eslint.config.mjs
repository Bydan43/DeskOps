import js from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import hooks from 'eslint-plugin-react-hooks'
import globals from 'globals'
import ts from 'typescript-eslint'

export default defineConfig(
  globalIgnores(['dist/', 'test-results/', 'github-export/', '.npm/', 'gui/opencode.d.ts']),
  {
    files: ['**/*.{js,mjs}'],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node }
  },
  {
    files: ['tests/**/*.mjs'],
    languageOptions: { globals: globals.browser }
  },
  {
    files: ['**/*.{ts,tsx,cts}'],
    extends: [js.configs.recommended, ts.configs.recommended]
  },
  {
    // Desktop exposes host services and local modules through require.
    files: ['gui/init.cts'],
    rules: { '@typescript-eslint/no-require-imports': 'off' }
  },
  {
    files: ['src/web/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': hooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error'
    }
  }
)
