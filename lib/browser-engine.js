const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');

puppeteer.use(StealthPlugin());

class BrowserEngine {
    constructor(logger) {
        this.logger = logger;
        this.browser = null;
        this.page = null;
    }

    async launch(profile) {
        const args = [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-blink-features=AutomationControlled',
            '--disable-infobars',
            '--start-maximized',
            `--profile-directory=${profile.profileDir}`,
            '--disable-extensions-except=',
            '--disable-default-apps',
            '--disable-component-extensions-with-background-pages'
        ];

        this.logger.info(`Launching browser for profile: ${profile.name} (${profile.id})`);

        try {
            // Find Chrome executable
            const chromePath = this._findChromePath();
            
            this.browser = await puppeteer.launch({
                headless: false,
                executablePath: chromePath,
                userDataDir: profile.userDataDir,
                args: args,
                defaultViewport: null,
                ignoreDefaultArgs: ['--enable-automation'],
                timeout: 30000
            });

            const pages = await this.browser.pages();
            this.page = pages[0] || await this.browser.newPage();

            // Extra stealth - override webdriver
            await this.page.evaluateOnNewDocument(() => {
                Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
                // Override chrome detection
                window.chrome = { runtime: {}, loadTimes: function() {}, csi: function() {} };
                // Override permissions
                const originalQuery = window.navigator.permissions.query;
                window.navigator.permissions.query = (parameters) =>
                    parameters.name === 'notifications'
                        ? Promise.resolve({ state: Notification.permission })
                        : originalQuery(parameters);
            });

            this.logger.success(`Browser launched for: ${profile.name}`);
            return { browser: this.browser, page: this.page };

        } catch (err) {
            this.logger.error(`Failed to launch browser for ${profile.name}: ${err.message}`);
            throw err;
        }
    }

    _findChromePath() {
        const os = require('os');
        const fs = require('fs');
        const platform = os.platform();

        const paths = {
            win32: [
                'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
                'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
                `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`
            ],
            darwin: [
                '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
            ],
            linux: [
                '/usr/bin/google-chrome',
                '/usr/bin/google-chrome-stable',
                '/usr/bin/chromium-browser',
                '/usr/bin/chromium'
            ]
        };

        const candidates = paths[platform] || [];
        for (const p of candidates) {
            if (fs.existsSync(p)) return p;
        }

        throw new Error('Chrome executable not found. Please install Google Chrome.');
    }

    async newTab(url) {
        if (!this.browser) throw new Error('Browser not launched');
        const page = await this.browser.newPage();
        await page.evaluateOnNewDocument(() => {
            Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
        });
        if (url) {
            await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 }).catch(() => {});
        }
        return page;
    }

    async close() {
        if (this.browser) {
            try {
                await this.browser.close();
                this.logger.info('Browser closed');
            } catch (e) { }
            this.browser = null;
            this.page = null;
        }
    }

    getPage() {
        return this.page;
    }

    getBrowser() {
        return this.browser;
    }
}

module.exports = BrowserEngine;
