const fs = require('fs');
const path = require('path');
const os = require('os');

class ProfileManager {
    constructor() {
        this.dataDir = path.join(__dirname, '..', 'data');
        this.profilesFile = path.join(this.dataDir, 'profiles.json');
        this.profiles = [];
        
        if (!fs.existsSync(this.dataDir)) {
            fs.mkdirSync(this.dataDir, { recursive: true });
        }
    }

    getChromeUserDataDir() {
        const platform = os.platform();
        if (platform === 'win32') {
            return path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'User Data');
        } else if (platform === 'darwin') {
            return path.join(os.homedir(), 'Library', 'Application Support', 'Google', 'Chrome');
        } else {
            return path.join(os.homedir(), '.config', 'google-chrome');
        }
    }

    detectProfiles() {
        const chromeDir = this.getChromeUserDataDir();
        
        if (!fs.existsSync(chromeDir)) {
            console.log('[!] Chrome User Data directory not found:', chromeDir);
            return [];
        }

        const entries = fs.readdirSync(chromeDir, { withFileTypes: true });
        this.profiles = [];

        // "Default" profile
        const defaultPath = path.join(chromeDir, 'Default');
        if (fs.existsSync(defaultPath) && fs.existsSync(path.join(defaultPath, 'Preferences'))) {
            const name = this._getProfileName(defaultPath) || 'Default';
            this.profiles.push({
                id: 'Default',
                name: name,
                path: defaultPath,
                userDataDir: chromeDir,
                profileDir: 'Default',
                hasZealy: this._hasCookiesFor(defaultPath, 'zealy.io'),
                hasGalxe: this._hasCookiesFor(defaultPath, 'galxe.com'),
                enabled: true
            });
        }

        // "Profile N" profiles
        for (const entry of entries) {
            if (entry.isDirectory() && entry.name.startsWith('Profile ')) {
                const profilePath = path.join(chromeDir, entry.name);
                if (fs.existsSync(path.join(profilePath, 'Preferences'))) {
                    const name = this._getProfileName(profilePath) || entry.name;
                    this.profiles.push({
                        id: entry.name,
                        name: name,
                        path: profilePath,
                        userDataDir: chromeDir,
                        profileDir: entry.name,
                        hasZealy: this._hasCookiesFor(profilePath, 'zealy.io'),
                        hasGalxe: this._hasCookiesFor(profilePath, 'galxe.com'),
                        enabled: true
                    });
                }
            }
        }

        this._saveProfiles();
        return this.profiles;
    }

    _getProfileName(profilePath) {
        try {
            const prefsPath = path.join(profilePath, 'Preferences');
            if (fs.existsSync(prefsPath)) {
                const prefs = JSON.parse(fs.readFileSync(prefsPath, 'utf-8'));
                return prefs.profile?.name || null;
            }
        } catch (e) { }
        return null;
    }

    _hasCookiesFor(profilePath, domain) {
        try {
            // Check if cookies database exists (can't read SQLite, but file existence is a hint)
            const cookiesPath = path.join(profilePath, 'Cookies');
            const networkCookies = path.join(profilePath, 'Network', 'Cookies');
            return fs.existsSync(cookiesPath) || fs.existsSync(networkCookies);
        } catch (e) {
            return false;
        }
    }

    _saveProfiles() {
        fs.writeFileSync(this.profilesFile, JSON.stringify(this.profiles, null, 2));
    }

    getProfiles() {
        if (this.profiles.length === 0) {
            if (fs.existsSync(this.profilesFile)) {
                this.profiles = JSON.parse(fs.readFileSync(this.profilesFile, 'utf-8'));
            } else {
                this.detectProfiles();
            }
        }
        return this.profiles;
    }

    getEnabledProfiles() {
        return this.getProfiles().filter(p => p.enabled);
    }

    toggleProfile(profileId, enabled) {
        const profile = this.profiles.find(p => p.id === profileId);
        if (profile) {
            profile.enabled = enabled;
            this._saveProfiles();
        }
    }

    getProfileById(profileId) {
        return this.getProfiles().find(p => p.id === profileId);
    }
}

module.exports = ProfileManager;
