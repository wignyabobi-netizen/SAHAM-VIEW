// SAHAM-Intelligence Server Launcher
// Starts the dashboard server and opens browser
const { spawn } = require('child_process');
const path = require('path');

const PORT = 31419;
const URL = `http://localhost:${PORT}`;

// Start the dashboard server
const serverPath = path.join(__dirname, 'dashboard-server.js');
const serverProcess = spawn('node', [serverPath], {
    cwd: __dirname,
    detached: true,
    stdio: 'ignore'
});

serverProcess.unref();

// Wait for server to start then open browser
setTimeout(() => {
    // Open URL using default browser
    const startCmd = process.platform === 'win32' 
        ? `start ${URL}`
        : process.platform === 'darwin' 
            ? `open ${URL}`
            : `xdg-open ${URL}`;
    
    spawn(startCmd, { shell: true, stdio: 'ignore' });
    
    console.log(`Dashboard telah dibuka di: ${URL}`);
    console.log(`Status server: RUNNING (PID: ${serverProcess.pid})`);
}, 1000);

module.exports = { serverProcess, PORT };