const fs = require('fs');
const path = require('path');

class Logger {
    constructor(profileName = 'system') {
        this.profileName = profileName;
        this.logsDir = path.join(__dirname, '..', 'logs');
        this.wsClients = new Set();
        
        if (!fs.existsSync(this.logsDir)) {
            fs.mkdirSync(this.logsDir, { recursive: true });
        }
    }

    setWebSocketClients(clients) {
        this.wsClients = clients;
    }

    _timestamp() {
        return new Date().toLocaleTimeString('en-US', { hour12: false });
    }

    _log(level, icon, message) {
        const ts = this._timestamp();
        const formatted = `[${ts}] [${this.profileName}] ${icon} ${message}`;
        console.log(formatted);
        
        // Write to file
        const logFile = path.join(this.logsDir, `${this.profileName.replace(/[^a-zA-Z0-9]/g, '_')}.log`);
        fs.appendFileSync(logFile, formatted + '\n');

        // Send to WebSocket clients
        const wsMessage = JSON.stringify({
            type: 'log',
            level,
            profile: this.profileName,
            message,
            timestamp: ts
        });

        for (const client of this.wsClients) {
            try {
                if (client.readyState === 1) { // WebSocket.OPEN
                    client.send(wsMessage);
                }
            } catch (e) { }
        }
    }

    info(message) {
        this._log('info', 'ℹ️', message);
    }

    success(message) {
        this._log('success', '✅', message);
    }

    warning(message) {
        this._log('warning', '⚠️', message);
    }

    error(message) {
        this._log('error', '❌', message);
    }

    task(message) {
        this._log('task', '🔄', message);
    }

    quest(message) {
        this._log('quest', '🎯', message);
    }

    social(message) {
        this._log('social', '🐦', message);
    }

    reward(message) {
        this._log('reward', '💰', message);
    }
}

module.exports = Logger;
