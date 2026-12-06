module.exports = {
  spec: ['test/**/*.e2e.mjs'],
  require: ['test/hooks.mjs'],
  timeout: 120000,
  slow: 8000,
  bail: false,
  color: true,
};
