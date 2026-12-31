import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', 'script.js', 'server.js', 'sw.js', 'firebase-auth.js'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
