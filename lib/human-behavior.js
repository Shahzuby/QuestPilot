class HumanBehavior {
    constructor(page) {
        this.page = page;
    }

    setPage(page) {
        this.page = page;
    }

    async randomDelay(min = 1000, max = 3000) {
        const delay = Math.floor(Math.random() * (max - min + 1)) + min;
        await new Promise(r => setTimeout(r, delay));
    }

    async shortDelay() {
        await this.randomDelay(500, 1500);
    }

    async mediumDelay() {
        await this.randomDelay(2000, 5000);
    }

    async longDelay() {
        await this.randomDelay(4000, 8000);
    }

    // Bezier curve mouse movement
    async humanMouseMove(x, y) {
        const steps = 15 + Math.floor(Math.random() * 10);
        const start = await this.page.evaluate(() => ({
            x: Math.random() * window.innerWidth * 0.5,
            y: Math.random() * window.innerHeight * 0.5
        }));

        // Control points for bezier curve
        const cp1x = start.x + (x - start.x) * 0.25 + (Math.random() - 0.5) * 100;
        const cp1y = start.y + (y - start.y) * 0.25 + (Math.random() - 0.5) * 100;
        const cp2x = start.x + (x - start.x) * 0.75 + (Math.random() - 0.5) * 50;
        const cp2y = start.y + (y - start.y) * 0.75 + (Math.random() - 0.5) * 50;

        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const px = this._bezier(t, start.x, cp1x, cp2x, x);
            const py = this._bezier(t, start.y, cp1y, cp2y, y);
            await this.page.mouse.move(px, py);
            await new Promise(r => setTimeout(r, 5 + Math.random() * 15));
        }
    }

    _bezier(t, p0, p1, p2, p3) {
        const t2 = t * t;
        const t3 = t2 * t;
        const mt = 1 - t;
        const mt2 = mt * mt;
        const mt3 = mt2 * mt;
        return mt3 * p0 + 3 * mt2 * t * p1 + 3 * mt * t2 * p2 + t3 * p3;
    }

    // Human-like click with mouse movement
    async humanClick(selector, options = {}) {
        try {
            await this.page.waitForSelector(selector, { visible: true, timeout: options.timeout || 10000 });
            const element = await this.page.$(selector);
            if (!element) return false;

            const box = await element.boundingBox();
            if (!box) return false;

            // Move to element with some randomness
            const targetX = box.x + box.width * (0.3 + Math.random() * 0.4);
            const targetY = box.y + box.height * (0.3 + Math.random() * 0.4);

            await this.humanMouseMove(targetX, targetY);
            await this.randomDelay(100, 300);
            await this.page.mouse.click(targetX, targetY);
            await this.shortDelay();
            return true;
        } catch (e) {
            return false;
        }
    }

    // Click element handle directly
    async humanClickElement(element) {
        try {
            const box = await element.boundingBox();
            if (!box) return false;

            const targetX = box.x + box.width * (0.3 + Math.random() * 0.4);
            const targetY = box.y + box.height * (0.3 + Math.random() * 0.4);

            await this.humanMouseMove(targetX, targetY);
            await this.randomDelay(100, 300);
            await this.page.mouse.click(targetX, targetY);
            await this.shortDelay();
            return true;
        } catch (e) {
            return false;
        }
    }

    // Human typing with variable speed
    async humanType(selector, text) {
        try {
            await this.page.waitForSelector(selector, { visible: true, timeout: 10000 });
            await this.humanClick(selector);
            await this.randomDelay(200, 500);

            for (const char of text) {
                await this.page.keyboard.type(char, {
                    delay: 50 + Math.random() * 150
                });
                // Occasional longer pause (like thinking)
                if (Math.random() < 0.1) {
                    await this.randomDelay(200, 800);
                }
            }
            return true;
        } catch (e) {
            return false;
        }
    }

    // Type on currently focused element
    async humanTypeText(text) {
        for (const char of text) {
            await this.page.keyboard.type(char, {
                delay: 50 + Math.random() * 150
            });
            if (Math.random() < 0.1) {
                await this.randomDelay(200, 600);
            }
        }
    }

    // Natural scroll down
    async humanScroll(distance = null) {
        const scrollDist = distance || (200 + Math.random() * 400);
        const steps = 5 + Math.floor(Math.random() * 5);
        const perStep = scrollDist / steps;

        for (let i = 0; i < steps; i++) {
            await this.page.evaluate((d) => {
                window.scrollBy(0, d);
            }, perStep + (Math.random() - 0.5) * 20);
            await new Promise(r => setTimeout(r, 50 + Math.random() * 100));
        }
        await this.shortDelay();
    }

    // Scroll to element
    async scrollToElement(selector) {
        try {
            await this.page.evaluate((sel) => {
                const el = document.querySelector(sel);
                if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, selector);
            await this.mediumDelay();
            return true;
        } catch (e) {
            return false;
        }
    }

    // Wait for navigation safely
    async safeGoto(url, options = {}) {
        try {
            await this.page.goto(url, {
                waitUntil: options.waitUntil || 'networkidle2',
                timeout: options.timeout || 30000
            });
            await this.mediumDelay();
            return true;
        } catch (e) {
            // Page might have loaded partially
            await this.randomDelay(2000, 4000);
            return false;
        }
    }

    // Wait for selector safely
    async safeWaitFor(selector, timeout = 10000) {
        try {
            await this.page.waitForSelector(selector, { visible: true, timeout });
            return true;
        } catch (e) {
            return false;
        }
    }
}

module.exports = HumanBehavior;
