const HumanBehavior = require('./human-behavior');

class SocialHandler {
    constructor(browser, page, logger) {
        this.browser = browser;
        this.page = page;
        this.logger = logger;
        this.human = new HumanBehavior(page);
    }

    // ========== TWITTER ==========

    async twitterFollow(profileUrl) {
        this.logger.social(`Twitter Follow: ${profileUrl}`);
        let newTab = null;
        try {
            newTab = await this.browser.newPage();
            const tabHuman = new HumanBehavior(newTab);
            
            await newTab.goto(profileUrl, { waitUntil: 'networkidle2', timeout: 20000 }).catch(() => {});
            await tabHuman.mediumDelay();

            // Check if already following
            const alreadyFollowing = await newTab.evaluate(() => {
                const btns = [...document.querySelectorAll('[data-testid*="unfollow"], [role="button"]')];
                return btns.some(b => b.textContent.includes('Following') || b.textContent.includes('Unfollow'));
            });

            if (alreadyFollowing) {
                this.logger.success('Already following this account');
                await newTab.close();
                return true;
            }

            // Click Follow button
            const followed = await newTab.evaluate(() => {
                // Try multiple selectors for the follow button
                const selectors = [
                    '[data-testid$="-follow"]',
                    '[data-testid="placementTracking"] [role="button"]',
                    'div[role="button"][style*="background-color"]'
                ];
                for (const sel of selectors) {
                    const btn = document.querySelector(sel);
                    if (btn && (btn.textContent.includes('Follow') && !btn.textContent.includes('Following'))) {
                        btn.click();
                        return true;
                    }
                }
                // Fallback: find any button with "Follow" text
                const allBtns = [...document.querySelectorAll('[role="button"]')];
                const followBtn = allBtns.find(b => b.textContent.trim() === 'Follow');
                if (followBtn) {
                    followBtn.click();
                    return true;
                }
                return false;
            });

            if (followed) {
                this.logger.success('Followed successfully');
                await tabHuman.mediumDelay();
            } else {
                this.logger.warning('Follow button not found (may need login)');
            }

            await newTab.close();
            return followed;
        } catch (e) {
            this.logger.error(`Twitter follow error: ${e.message}`);
            if (newTab) await newTab.close().catch(() => {});
            return false;
        }
    }

    async twitterLike(tweetUrl) {
        this.logger.social(`Twitter Like: ${tweetUrl}`);
        let newTab = null;
        try {
            newTab = await this.browser.newPage();
            const tabHuman = new HumanBehavior(newTab);
            
            await newTab.goto(tweetUrl, { waitUntil: 'networkidle2', timeout: 20000 }).catch(() => {});
            await tabHuman.mediumDelay();

            const liked = await newTab.evaluate(() => {
                const likeBtn = document.querySelector('[data-testid="like"]');
                if (likeBtn) {
                    likeBtn.click();
                    return true;
                }
                // Already liked
                const unlikeBtn = document.querySelector('[data-testid="unlike"]');
                if (unlikeBtn) return true; // already liked
                return false;
            });

            if (liked) this.logger.success('Liked tweet');
            else this.logger.warning('Like button not found');

            await tabHuman.shortDelay();
            await newTab.close();
            return liked;
        } catch (e) {
            this.logger.error(`Twitter like error: ${e.message}`);
            if (newTab) await newTab.close().catch(() => {});
            return false;
        }
    }

    async twitterRetweet(tweetUrl) {
        this.logger.social(`Twitter Retweet: ${tweetUrl}`);
        let newTab = null;
        try {
            newTab = await this.browser.newPage();
            const tabHuman = new HumanBehavior(newTab);
            
            await newTab.goto(tweetUrl, { waitUntil: 'networkidle2', timeout: 20000 }).catch(() => {});
            await tabHuman.mediumDelay();

            // Click retweet button
            const retweeted = await newTab.evaluate(() => {
                const rtBtn = document.querySelector('[data-testid="retweet"]');
                if (rtBtn) {
                    rtBtn.click();
                    return 'clicked';
                }
                const unrtBtn = document.querySelector('[data-testid="unretweet"]');
                if (unrtBtn) return 'already'; // already retweeted
                return false;
            });

            if (retweeted === 'clicked') {
                await tabHuman.shortDelay();
                // Confirm retweet in the popup menu
                await newTab.evaluate(() => {
                    const menuItems = document.querySelectorAll('[data-testid="retweetConfirm"], [role="menuitem"]');
                    for (const item of menuItems) {
                        if (item.textContent.includes('Repost') || item.textContent.includes('Retweet')) {
                            item.click();
                            return true;
                        }
                    }
                });
                this.logger.success('Retweeted');
            } else if (retweeted === 'already') {
                this.logger.success('Already retweeted');
            } else {
                this.logger.warning('Retweet button not found');
            }

            await tabHuman.shortDelay();
            await newTab.close();
            return !!retweeted;
        } catch (e) {
            this.logger.error(`Twitter retweet error: ${e.message}`);
            if (newTab) await newTab.close().catch(() => {});
            return false;
        }
    }

    async twitterReply(tweetUrl, replyText) {
        this.logger.social(`Twitter Reply: ${tweetUrl}`);
        let newTab = null;
        try {
            newTab = await this.browser.newPage();
            const tabHuman = new HumanBehavior(newTab);
            
            await newTab.goto(tweetUrl, { waitUntil: 'networkidle2', timeout: 20000 }).catch(() => {});
            await tabHuman.longDelay();

            // Click on reply area
            const replyBox = await newTab.$('[data-testid="tweetTextarea_0"]');
            if (replyBox) {
                await tabHuman.humanClickElement(replyBox);
                await tabHuman.shortDelay();

                // Type reply
                const text = replyText || this._generateReply();
                await newTab.keyboard.type(text, { delay: 80 + Math.random() * 100 });
                await tabHuman.mediumDelay();

                // Click reply/post button
                await newTab.evaluate(() => {
                    const btns = document.querySelectorAll('[data-testid="tweetButtonInline"], [data-testid="tweetButton"]');
                    if (btns.length > 0) btns[btns.length - 1].click();
                });

                this.logger.success('Replied to tweet');
                await tabHuman.mediumDelay();
                await newTab.close();
                return true;
            }

            this.logger.warning('Reply box not found');
            await newTab.close();
            return false;
        } catch (e) {
            this.logger.error(`Twitter reply error: ${e.message}`);
            if (newTab) await newTab.close().catch(() => {});
            return false;
        }
    }

    async twitterQuote(tweetUrl, quoteText) {
        this.logger.social(`Twitter Quote: ${tweetUrl}`);
        let newTab = null;
        try {
            newTab = await this.browser.newPage();
            const tabHuman = new HumanBehavior(newTab);

            // Click retweet to get quote option
            await newTab.goto(tweetUrl, { waitUntil: 'networkidle2', timeout: 20000 }).catch(() => {});
            await tabHuman.mediumDelay();

            await newTab.evaluate(() => {
                const rtBtn = document.querySelector('[data-testid="retweet"]');
                if (rtBtn) rtBtn.click();
            });
            await tabHuman.shortDelay();

            // Click Quote
            await newTab.evaluate(() => {
                const items = document.querySelectorAll('[role="menuitem"]');
                for (const item of items) {
                    if (item.textContent.includes('Quote')) {
                        item.click();
                        return;
                    }
                }
            });
            await tabHuman.mediumDelay();

            // Type quote text
            const text = quoteText || this._generateReply();
            const textArea = await newTab.$('[data-testid="tweetTextarea_0"]');
            if (textArea) {
                await tabHuman.humanClickElement(textArea);
                await newTab.keyboard.type(text, { delay: 80 + Math.random() * 100 });
                await tabHuman.mediumDelay();

                // Post
                await newTab.evaluate(() => {
                    const btn = document.querySelector('[data-testid="tweetButton"]');
                    if (btn) btn.click();
                });
                this.logger.success('Quote tweeted');
                await tabHuman.mediumDelay();
            }

            await newTab.close();
            return true;
        } catch (e) {
            this.logger.error(`Twitter quote error: ${e.message}`);
            if (newTab) await newTab.close().catch(() => {});
            return false;
        }
    }

    // ========== DISCORD ==========

    async discordJoin(inviteUrl) {
        this.logger.social(`Discord Join: ${inviteUrl}`);
        let newTab = null;
        try {
            newTab = await this.browser.newPage();
            const tabHuman = new HumanBehavior(newTab);

            await newTab.goto(inviteUrl, { waitUntil: 'networkidle2', timeout: 20000 }).catch(() => {});
            await tabHuman.longDelay();

            // Click "Accept Invite" or "Join" button
            const joined = await newTab.evaluate(() => {
                const btns = document.querySelectorAll('button');
                for (const btn of btns) {
                    const txt = btn.textContent.toLowerCase();
                    if (txt.includes('accept invite') || txt.includes('join') || txt.includes('accept')) {
                        btn.click();
                        return true;
                    }
                }
                // Check if already in server
                const alreadyText = document.body.innerText;
                if (alreadyText.includes('Already a member') || alreadyText.includes('already joined')) {
                    return true;
                }
                return false;
            });

            if (joined) this.logger.success('Discord server joined/already member');
            else this.logger.warning('Discord join button not found');

            await tabHuman.mediumDelay();
            await newTab.close();
            return joined;
        } catch (e) {
            this.logger.error(`Discord join error: ${e.message}`);
            if (newTab) await newTab.close().catch(() => {});
            return false;
        }
    }

    // ========== TELEGRAM ==========

    async telegramJoin(inviteUrl) {
        this.logger.social(`Telegram Join: ${inviteUrl}`);
        let newTab = null;
        try {
            newTab = await this.browser.newPage();
            const tabHuman = new HumanBehavior(newTab);

            await newTab.goto(inviteUrl, { waitUntil: 'networkidle2', timeout: 15000 }).catch(() => {});
            await tabHuman.mediumDelay();

            // Click join/open in web
            const joined = await newTab.evaluate(() => {
                const btns = document.querySelectorAll('a, button');
                for (const btn of btns) {
                    const txt = btn.textContent.toLowerCase();
                    if (txt.includes('join group') || txt.includes('join channel') || txt.includes('view in telegram') || txt.includes('open')) {
                        btn.click();
                        return true;
                    }
                }
                return false;
            });

            if (joined) this.logger.success('Telegram link opened');
            else this.logger.info('Telegram page loaded (may need manual join)');

            await tabHuman.mediumDelay();
            await newTab.close();
            return true; // Counts as done since we visited
        } catch (e) {
            this.logger.error(`Telegram join error: ${e.message}`);
            if (newTab) await newTab.close().catch(() => {});
            return false;
        }
    }

    // ========== URL VISIT ==========

    async visitUrl(url, waitTime = 5000) {
        this.logger.task(`Visiting URL: ${url}`);
        let newTab = null;
        try {
            newTab = await this.browser.newPage();
            const tabHuman = new HumanBehavior(newTab);

            await newTab.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {});
            await tabHuman.humanScroll();
            await new Promise(r => setTimeout(r, waitTime));
            await tabHuman.humanScroll();
            
            this.logger.success(`Visited: ${url}`);
            await newTab.close();
            return true;
        } catch (e) {
            this.logger.error(`Visit URL error: ${e.message}`);
            if (newTab) await newTab.close().catch(() => {});
            return false;
        }
    }

    _generateReply() {
        const replies = [
            'Great project! Looking forward to seeing what comes next 🚀',
            'Awesome initiative! Excited to be part of this community 🔥',
            'This is amazing! Keep building! 💪',
            'Super bullish on this project! LFG 🚀',
            'Love what the team is building here! Can\'t wait for more updates 👏',
            'Incredible work by the team! The future looks bright ✨',
            'Excited about this! The potential is huge 🌟',
            'Count me in! This project is going to be massive 💎',
            'The vision behind this project is truly inspiring 🙌',
            'So glad to be early on this! Amazing work team 🎯'
        ];
        return replies[Math.floor(Math.random() * replies.length)];
    }
}

module.exports = SocialHandler;
