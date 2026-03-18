const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');
const fs = require('fs');

const ProfileManager = require('./lib/profile-manager');
const BrowserEngine = require('./lib/browser-engine');
const ZealyBot = require('./lib/zealy-bot');
const GalxeBot = require('./lib/galxe-bot');
const Logger = require('./lib/logger');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// State
const profileManager = new ProfileManager();
const wsClients = new Set();
let isRunning = false;
let shouldStop = false;
let currentStats = {
    totalTasks: 0,
    completedTasks: 0,
    currentProfile: '',
    currentPlatform: '',
    startTime: null
};

// Completed tasks tracker
const completedFile = path.join(__dirname, 'data', 'completed.json');
function loadCompleted() {
    try {
        if (fs.existsSync(completedFile)) return JSON.parse(fs.readFileSync(completedFile, 'utf-8'));
    } catch (e) { }
    return [];
}
function saveCompleted(data) {
    const dir = path.dirname(completedFile);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(completedFile, JSON.stringify(data, null, 2));
}

// WebSocket connections
wss.on('connection', (ws) => {
    wsClients.add(ws);
    ws.on('close', () => wsClients.delete(ws));
    // Send current status
    ws.send(JSON.stringify({ type: 'status', data: { isRunning, stats: currentStats } }));
});

function broadcast(type, data) {
    const msg = JSON.stringify({ type, data });
    for (const client of wsClients) {
        try { if (client.readyState === 1) client.send(msg); } catch (e) { }
    }
}

// ===== API ROUTES =====

// Detect & list Chrome profiles
app.get('/api/profiles', (req, res) => {
    const profiles = profileManager.detectProfiles();
    res.json({ profiles });
});

// Toggle profile enabled/disabled
app.post('/api/profiles/:id/toggle', (req, res) => {
    profileManager.toggleProfile(req.params.id, req.body.enabled);
    res.json({ success: true });
});

// Get current status
app.get('/api/status', (req, res) => {
    res.json({ isRunning, stats: currentStats });
});

// Get stats
app.get('/api/stats', (req, res) => {
    const completed = loadCompleted();
    res.json({
        totalCompleted: completed.length,
        byPlatform: {
            zealy: completed.filter(c => c.platform === 'zealy').length,
            galxe: completed.filter(c => c.platform === 'galxe').length
        },
        stats: currentStats
    });
});

// ===== START AUTOMATION =====
app.post('/api/start', async (req, res) => {
    if (isRunning) {
        return res.json({ success: false, message: 'Already running' });
    }

    const { platform, targetUrl, profileIds } = req.body;
    // platform: 'zealy', 'galxe', or 'both'
    // targetUrl: specific quest/campaign URL (targeted mode)
    // profileIds: specific profiles to run on, or empty for all enabled

    isRunning = true;
    shouldStop = false;
    currentStats = {
        totalTasks: 0,
        completedTasks: 0,
        currentProfile: '',
        currentPlatform: platform || 'both',
        startTime: Date.now()
    };

    res.json({ success: true, message: 'Automation started' });

    // Run in background
    runAutomation(platform || 'both', targetUrl || '', profileIds || []).catch(err => {
        const logger = new Logger('system');
        logger.setWebSocketClients(wsClients);
        logger.error(`Automation error: ${err.message}`);
    }).finally(() => {
        isRunning = false;
        broadcast('status', { isRunning: false, stats: currentStats });
    });
});

// Stop automation
app.post('/api/stop', (req, res) => {
    shouldStop = true;
    res.json({ success: true, message: 'Stopping...' });
    broadcast('log', { level: 'warning', message: 'Stop requested — finishing current task...', profile: 'system', timestamp: new Date().toLocaleTimeString() });
});

// ===== AUTOMATION ENGINE =====
async function runAutomation(platform, targetUrl, profileIds) {
    const sysLogger = new Logger('system');
    sysLogger.setWebSocketClients(wsClients);

    let profiles = profileManager.getEnabledProfiles();
    
    // Filter to specific profiles if requested
    if (profileIds && profileIds.length > 0) {
        profiles = profiles.filter(p => profileIds.includes(p.id));
    }

    if (profiles.length === 0) {
        sysLogger.error('No profiles found. Make sure Chrome profiles are detected.');
        return;
    }

    sysLogger.info(`Starting automation for ${profiles.length} profiles`);
    sysLogger.info(`Platform: ${platform} | Target URL: ${targetUrl || 'All quests'}`);
    broadcast('status', { isRunning: true, stats: currentStats });

    // Process each profile sequentially
    for (let i = 0; i < profiles.length; i++) {
        if (shouldStop) {
            sysLogger.warning('Automation stopped by user');
            break;
        }

        const profile = profiles[i];
        const profileLogger = new Logger(profile.name);
        profileLogger.setWebSocketClients(wsClients);
        
        currentStats.currentProfile = profile.name;
        broadcast('status', { isRunning: true, stats: currentStats });

        profileLogger.info(`=== Profile ${i + 1}/${profiles.length}: ${profile.name} ===`);

        const engine = new BrowserEngine(profileLogger);

        try {
            const { browser, page } = await engine.launch(profile);

            // Run Zealy
            if ((platform === 'zealy' || platform === 'both') && !shouldStop) {
                currentStats.currentPlatform = 'zealy';
                broadcast('status', { isRunning: true, stats: currentStats });
                
                profileLogger.info('Starting Zealy automation...');
                const zealyBot = new ZealyBot(browser, page, profileLogger);

                if (targetUrl && (targetUrl.includes('zealy.io') || platform === 'zealy')) {
                    await zealyBot.runTargetedQuest(targetUrl);
                } else if (!targetUrl || platform === 'both') {
                    // Go to zealy to complete all quests user is enrolled in
                    await zealyBot.runTargetedQuest('https://zealy.io/earn');
                }

                currentStats.completedTasks++;
                broadcast('status', { isRunning: true, stats: currentStats });
            }

            // Run Galxe  
            if ((platform === 'galxe' || platform === 'both') && !shouldStop) {
                currentStats.currentPlatform = 'galxe';
                broadcast('status', { isRunning: true, stats: currentStats });
                
                profileLogger.info('Starting Galxe automation...');
                const galxeBot = new GalxeBot(browser, page, profileLogger);

                if (targetUrl && (targetUrl.includes('galxe.com') || platform === 'galxe')) {
                    await galxeBot.runTargetedQuest(targetUrl);
                } else if (!targetUrl || platform === 'both') {
                    await galxeBot.runTargetedQuest('https://app.galxe.com/quest');
                }

                currentStats.completedTasks++;
                broadcast('status', { isRunning: true, stats: currentStats });
            }

            // Save completed
            const completed = loadCompleted();
            completed.push({
                profileId: profile.id,
                profileName: profile.name,
                platform,
                targetUrl: targetUrl || 'all',
                timestamp: new Date().toISOString()
            });
            saveCompleted(completed);

            profileLogger.success(`Profile ${profile.name} completed!`);

        } catch (err) {
            profileLogger.error(`Error on profile ${profile.name}: ${err.message}`);
        } finally {
            await engine.close();
            // Wait between profiles
            if (i < profiles.length - 1) {
                profileLogger.info('Waiting 10-20s before next profile...');
                await new Promise(r => setTimeout(r, 10000 + Math.random() * 10000));
            }
        }
    }

    sysLogger.success('=== All profiles processed! ===');
}

// Start server
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log('');
    console.log('  ⚡ Quest Master — Zealy & Galxe Auto-Pilot');
    console.log(`  🌐 Dashboard: http://localhost:${PORT}`);
    console.log('  📁 Logs: ./logs/');
    console.log('');

    // Auto-detect profiles on startup
    const profiles = profileManager.detectProfiles();
    console.log(`  👤 Detected ${profiles.length} Chrome profiles:`);
    profiles.forEach(p => {
        console.log(`     ${p.enabled ? '✅' : '❌'} ${p.name} (${p.id})`);
    });
    console.log('');
});
