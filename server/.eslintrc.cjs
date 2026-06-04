/**
 * ESLint 配置（项目级最低 lint 规则）
 * 与 .prettierrc 配合使用：先 prettier 再 eslint --fix。
 */
module.exports = {
  root: true,
  env: {
    node: true,
    es2022: true,
  },
  parserOptions: {
    ecmaVersion: 2022,
    sourceType: 'module',
  },
  // 项目使用 ESM（"type": "module"），所以 ignore 风格 .eslintignore
  ignorePatterns: [
    'node_modules/',
    'data/',
    'tests/',
    '*.config.js',
  ],
  rules: {
    // 最低 lint：只打开最容易踩雷的规则，避免一次性大改源码
    'no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    'no-undef': 'error',
    'no-implicit-globals': 'off',
    'no-empty': ['warn', { allowEmptyCatch: true }],
    'no-debugger': 'warn',
    'no-console': 'off',
    'prefer-const': 'warn',
    'no-var': 'error',
    'eqeqeq': ['warn', 'smart'],
    'no-throw-literal': 'warn',
  },
};
