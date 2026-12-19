const { spawnSync } = require('node:child_process');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const clientDir = path.join(root, 'client');
const testScript = path.join(clientDir, 'node_modules', 'react-scripts', 'scripts', 'test.js');
const result = spawnSync(process.execPath, [testScript, '--watchAll=false'], {
    cwd: clientDir,
    env: { ...process.env, CI: 'true' },
    stdio: 'inherit',
    windowsHide: true
});
process.exitCode = result.status ?? 1;
