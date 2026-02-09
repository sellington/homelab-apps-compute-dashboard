const express = require('express');
const { exec } = require('child_process');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));

// Configuration for monitored hosts
const MONITORED_HOSTS = [
    { label: 'Ubuntu (Dell)', type: 'linux', mode: 'local' },
    {
        label: 'Cortex (Mac Mini)',
        type: 'macos',
        mode: 'remote',
        remote: { host: '10.1.1.55', user: 'sellington', keyPath: '/root/.ssh/id_rsa' }
    },
    {
        label: 'Sidecar (MacBook)',
        type: 'macos',
        mode: 'remote',
        remote: { host: '10.1.1.180', user: 'sellington', keyPath: '/root/.ssh/id_rsa' }
    }
];

// Helper to run commands
function runCommand(command) {
    return new Promise((resolve) => {
        exec(command, (error, stdout, stderr) => {
            if (error) {
                console.error(`Command error: ${command} -> ${stderr || error.message}`);
                resolve(null);
                return;
            }
            resolve(stdout.trim());
        });
    });
}

// Linux CPU parsing (Local)
// Reads /proc/stat
async function getLinuxCPU() {
    try {
        const data = fs.readFileSync('/proc/stat', 'utf8');
        const lines = data.split('\n');

        const cpus = [];

        for (const line of lines) {
            if (line.startsWith('cpu')) {
                const parts = line.split(/\s+/);
                // cpu0 2235 0 1205 234234 ...
                // parts[0] = name, parts[1]=user, parts[2]=nice, parts[3]=system, parts[4]=idle
                // ...

                const name = parts[0];
                const user = parseInt(parts[1], 10);
                const nice = parseInt(parts[2], 10);
                const system = parseInt(parts[3], 10);
                const idle = parseInt(parts[4], 10);
                const iowait = parseInt(parts[5], 10) || 0;
                const irq = parseInt(parts[6], 10) || 0;
                const softirq = parseInt(parts[7], 10) || 0;
                const steal = parseInt(parts[8], 10) || 0;

                const total = user + nice + system + idle + iowait + irq + softirq + steal;
                const active = total - idle - iowait;

                cpus.push({ name, total, active });
            }
        }

        return cpus;
    } catch (e) {
        console.error('Error reading /proc/stat:', e);
        return null;
    }
}

// Memory for previous CPU states to calculate delta
const cpuHistory = {};

async function getLinuxMetrics() {
    const timestamp = Date.now();
    const currentCPUs = await getLinuxCPU();
    if (!currentCPUs) return null;

    const results = {
        overall: 0,
        cores: []
    };

    // Calculate deltas
    if (cpuHistory['linux']) {
        const prevCPUs = cpuHistory['linux'];

        currentCPUs.forEach((curr, idx) => {
            const prev = prevCPUs.find(p => p.name === curr.name);
            if (prev) {
                const deltaTotal = curr.total - prev.total;
                const deltaActive = curr.active - prev.active;

                let percent = 0;
                if (deltaTotal > 0) {
                    percent = Math.round((deltaActive / deltaTotal) * 100);
                }

                if (curr.name === 'cpu') {
                    results.overall = percent;
                    results.model = "Intel Xeon (Local)"; // Hardcoded for now or fetch from cpuinfo
                } else {
                    results.cores.push({
                        id: parseInt(curr.name.replace('cpu', ''), 10),
                        usage: percent
                    });
                }
            }
        });
    }

    // Update history
    cpuHistory['linux'] = currentCPUs;

    // Sort cores by ID
    results.cores.sort((a, b) => a.id - b.id);

    return results;
}

// MacOS CPU parsing (Remote)
async function getMacOSMetrics(config) {
    // Command to get CPU usage: top -l 1 | grep "CPU usage"
    // Output: CPU usage: 5.59% user, 12.94% sys, 81.47% idle 
    const sshOpts = `-i ${config.remote.keyPath} -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ConnectTimeout=5 -o BatchMode=yes`;
    const command = `ssh ${sshOpts} ${config.remote.user}@${config.remote.host} "top -l 1 | grep 'CPU usage'"`;

    const output = await runCommand(command);
    // Output example: "CPU usage: 3.5% user, 2.1% sys, 94.4% idle"

    if (!output) return null;

    try {
        const userMatch = output.match(/([\d.]+)% user/);
        const sysMatch = output.match(/([\d.]+)% sys/);

        let overall = 0;
        if (userMatch && sysMatch) {
            const user = parseFloat(userMatch[1]);
            const sys = parseFloat(sysMatch[1]);
            overall = Math.round(user + sys);
        }

        return {
            overall: overall,
            cores: [] // No per-core for macos yet
        };

    } catch (e) {
        console.error(`Error parsing macOS metrics for ${config.label}:`, e);
        return null;
    }
}

async function getMetrics(config) {
    let metrics = null;
    if (config.mode === 'local' && config.type === 'linux') {
        metrics = await getLinuxMetrics();
    } else if (config.mode === 'remote' && config.type === 'macos') {
        metrics = await getMacOSMetrics(config);
    }

    if (!metrics) return null;

    return {
        label: config.label,
        type: config.type,
        mode: config.mode,
        metrics
    };
}

app.get('/api/compute', async (req, res) => {
    try {
        // We might want to optimize this by running linux check frequently and caching,
        // but for now fetch-on-request is okay provided the client polls reasonably.
        // Actually, for the delta calculation on Linux, we need consistent state.
        // The server needs to tick or we calculate delta between requests.
        // Calculating between requests is fine if requests are regular.

        const promises = MONITORED_HOSTS.map(config => getMetrics(config));
        const results = await Promise.all(promises);
        const data = results.filter(item => item !== null);
        res.json(data);
    } catch (error) {
        console.error('Global error:', error);
        res.status(500).json({ error: 'Failed' });
    }
});

// Initialize Linux history immediately
getLinuxMetrics();

app.listen(PORT, () => {
    console.log(`Compute Dashboard running on port ${PORT}`);
});
