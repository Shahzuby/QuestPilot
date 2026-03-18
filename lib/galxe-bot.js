const HumanBehavior = require('./human-behavior');
const SocialHandler = require('./social-handler');
const QuizSolver = require('./quiz-solver');

class GalxeBot {
    constructor(browser, page, logger) {
        this.browser = browser;
        this.page = page;
        this.logger = logger;
        this.human = new HumanBehavior(page);
        this.social = new SocialHandler(browser, page, logger);
        this.quiz = new QuizSolver(logger);
        this.completedTasks = new Set();
    }

    // ===== TARGETED MODE: Complete all tasks on a specific campaign =====
    async runTargetedQuest(url) {
        this.logger.quest(`🎯 Targeted Galxe Quest: ${url}`);

        await this.human.safeGoto(url);
        await this.human.longDelay();

        // Check if it's a campaign page or space page
        if (url.includes('/quest/')) {
            // Direct campaign/quest page
            await this._completeCampaignTasks();
        } else {
            // Space page - find and complete all campaigns
            await this._processSpaceCampaigns();
        }
    }

    async _processSpaceCampaigns() {
        this.logger.task('Scanning for campaigns in space...');

        // Scroll to load campaigns
        for (let i = 0; i < 5; i++) {
            await this.human.humanScroll(400);
            await this.human.shortDelay();
        }

        // Find campaign links
        const campaigns = await this.page.evaluate(() => {
            const links = [];
            const selectors = [
                'a[href*="/quest/"]',
                'a[href*="/campaign/"]',
                '[class*="campaign"] a',
                '[class*="Campaign"] a',
                '[class*="quest"] a'
            ];

            for (const sel of selectors) {
                const elements = document.querySelectorAll(sel);
                if (elements.length > 0) {
                    elements.forEach(el => {
                        const href = el.getAttribute('href') || '';
                        const text = el.textContent.trim().substring(0, 100);
                        if (href && !links.find(l => l.href === href)) {
                            links.push({ href, text });
                        }
                    });
                }
            }
            return links;
        });

        this.logger.info(`Found ${campaigns.length} campaigns`);

        for (let i = 0; i < campaigns.length; i++) {
            const campaign = campaigns[i];
            this.logger.quest(`[${i + 1}/${campaigns.length}] Campaign: ${campaign.text.substring(0, 60)}`);

            let campaignUrl = campaign.href;
            if (!campaignUrl.startsWith('http')) {
                campaignUrl = new URL(campaign.href, this.page.url()).href;
            }

            await this.human.safeGoto(campaignUrl);
            await this.human.longDelay();
            await this._completeCampaignTasks();

            // Go back
            await this.page.goBack().catch(() => {});
            await this.human.mediumDelay();
        }
    }

    async _completeCampaignTasks() {
        this.logger.task('Scanning campaign for tasks...');
        await this.human.mediumDelay();

        // Scroll to see all tasks
        for (let i = 0; i < 3; i++) {
            await this.human.humanScroll(300);
            await this.human.shortDelay();
        }

        // Find all task items
        const tasks = await this.page.evaluate(() => {
            const taskList = [];
            
            // Galxe task selectors  
            const selectors = [
                '[class*="TaskItem"]',
                '[class*="task-item"]',
                '[class*="CredentialItem"]',
                '[class*="credential-item"]',
                '[class*="TaskCard"]',
                '[class*="quest-task"]',
                // Generic selectors
                '.space-y-3 > div',
                '[class*="Task"] > div'
            ];

            for (const sel of selectors) {
                const elements = document.querySelectorAll(sel);
                if (elements.length > 0) {
                    elements.forEach((el, idx) => {
                        const text = el.textContent.trim().substring(0, 200);
                        const isCompleted = el.innerHTML.includes('✓') || 
                                          el.innerHTML.includes('Completed') ||
                                          el.innerHTML.includes('Verified') ||
                                          el.querySelector('[class*="check"], [class*="done"], [class*="complete"], .text-green') !== null;
                        
                        taskList.push({
                            text,
                            index: idx,
                            isCompleted,
                            selector: sel
                        });
                    });
                    break;
                }
            }
            return taskList;
        });

        const uncompletedTasks = tasks.filter(t => !t.isCompleted);
        this.logger.info(`Found ${tasks.length} tasks (${uncompletedTasks.length} uncompleted)`);

        // Process each uncompleted task
        for (let i = 0; i < uncompletedTasks.length; i++) {
            const task = uncompletedTasks[i];
            this.logger.task(`[${i + 1}/${uncompletedTasks.length}] Task: ${task.text.substring(0, 60)}`);

            // Click on task to expand/open it
            await this._clickTask(task);
            await this.human.mediumDelay();

            // Detect and complete
            await this._handleGalxeTask(task);
            await this.human.mediumDelay();
        }

        // Try to claim rewards after all tasks
        await this._claimRewards();
    }

    async _clickTask(task) {
        await this.page.evaluate((idx, sel) => {
            const elements = document.querySelectorAll(sel);
            if (elements[idx]) {
                // Click the task element or a button within it
                const btn = elements[idx].querySelector('button');
                if (btn) btn.click();
                else elements[idx].click();
            }
        }, task.index, task.selector);
    }

    async _handleGalxeTask(task) {
        const taskText = task.text.toLowerCase();

        // Detect task type from text content
        if (taskText.includes('twitter') || taskText.includes('tweet') || taskText.includes('x.com')) {
            await this._handleTwitterTask(taskText);
        } else if (taskText.includes('discord')) {
            await this._handleDiscordTask();
        } else if (taskText.includes('telegram')) {
            await this._handleTelegramTask();
        } else if (taskText.includes('quiz') || taskText.includes('question')) {
            await this.quiz.solveGalxeQuiz(this.page, this.human);
        } else if (taskText.includes('visit') || taskText.includes('check out') || taskText.includes('go to')) {
            await this._handleVisitTask();
        } else if (taskText.includes('daily') || taskText.includes('check-in')) {
            await this._handleDailyTask();
        } else if (taskText.includes('follow') && taskText.includes('space')) {
            await this._handleFollowSpace();
        } else if (taskText.includes('watch') || taskText.includes('video')) {
            await this._handleWatchVideo();
        } else {
            // Try generic - click verify/go button
            await this._handleGenericTask();
        }

        // Click verify after each task
        await this._clickVerifyButton();
    }

    async _handleTwitterTask(taskText) {
        // Find the twitter URL in the task area
        const twitterUrl = await this.page.evaluate(() => {
            const links = document.querySelectorAll('a');
            for (const link of links) {
                if (link.href.includes('twitter.com') || link.href.includes('x.com')) {
                    return link.href;
                }
            }
            // Check in popup/modal
            const modal = document.querySelector('[class*="modal"], [class*="Modal"], [role="dialog"]');
            if (modal) {
                const modalLinks = modal.querySelectorAll('a');
                for (const link of modalLinks) {
                    if (link.href.includes('twitter.com') || link.href.includes('x.com')) {
                        return link.href;
                    }
                }
            }
            return null;
        });

        if (!twitterUrl) {
            this.logger.warning('Twitter URL not found in task');
            // Try clicking the "Go" button to open twitter
            await this._clickGoButton();
            return;
        }

        if (taskText.includes('follow')) {
            await this.social.twitterFollow(twitterUrl);
        } else if (taskText.includes('retweet') || taskText.includes('repost')) {
            await this.social.twitterRetweet(twitterUrl);
            await this.social.twitterLike(twitterUrl); // Usually like + RT together
        } else if (taskText.includes('like')) {
            await this.social.twitterLike(twitterUrl);
        } else if (taskText.includes('reply') || taskText.includes('comment')) {
            await this.social.twitterReply(twitterUrl);
        } else if (taskText.includes('quote')) {
            await this.social.twitterQuote(twitterUrl);
        } else {
            // Default: like + retweet
            await this.social.twitterLike(twitterUrl);
            await this.social.twitterRetweet(twitterUrl);
        }
    }

    async _handleDiscordTask() {
        const discordUrl = await this.page.evaluate(() => {
            const links = document.querySelectorAll('a');
            for (const link of links) {
                if (link.href.includes('discord.gg') || link.href.includes('discord.com/invite')) {
                    return link.href;
                }
            }
            return null;
        });

        if (discordUrl) {
            await this.social.discordJoin(discordUrl);
        } else {
            await this._clickGoButton();
        }
    }

    async _handleTelegramTask() {
        const telegramUrl = await this.page.evaluate(() => {
            const links = document.querySelectorAll('a');
            for (const link of links) {
                if (link.href.includes('t.me/')) {
                    return link.href;
                }
            }
            return null;
        });

        if (telegramUrl) {
            await this.social.telegramJoin(telegramUrl);
        } else {
            await this._clickGoButton();
        }
    }

    async _handleVisitTask() {
        // Click the "Go" or "Visit" button
        const url = await this.page.evaluate(() => {
            const links = document.querySelectorAll('a');
            for (const link of links) {
                const text = link.textContent.toLowerCase();
                if ((text.includes('visit') || text.includes('go') || text.includes('check')) && 
                    link.href.startsWith('http')) {
                    return link.href;
                }
            }
            // Any external link
            for (const link of links) {
                if (link.href.startsWith('http') && !link.href.includes('galxe.com')) {
                    return link.href;
                }
            }
            return null;
        });

        if (url) {
            await this.social.visitUrl(url, 5000);
        } else {
            await this._clickGoButton();
        }
    }

    async _handleDailyTask() {
        this.logger.task('Daily check-in task...');
        await this._clickGoButton();
        await this.human.mediumDelay();
    }

    async _handleFollowSpace() {
        this.logger.task('Following Galxe space...');
        
        await this.page.evaluate(() => {
            const btns = document.querySelectorAll('button');
            for (const btn of btns) {
                const txt = btn.textContent.toLowerCase();
                if (txt.includes('follow') && !txt.includes('following')) {
                    btn.click();
                    return;
                }
            }
        });
        
        await this.human.mediumDelay();
        this.logger.success('Space follow attempted');
    }

    async _handleWatchVideo() {
        this.logger.task('Handling video watch task...');
        
        const videoUrl = await this.page.evaluate(() => {
            const links = document.querySelectorAll('a');
            for (const link of links) {
                if (link.href.includes('youtube') || link.href.includes('youtu.be') || link.href.includes('vimeo')) {
                    return link.href;
                }
            }
            return null;
        });

        if (videoUrl) {
            await this.social.visitUrl(videoUrl, 30000); // Wait 30s for video
        } else {
            await this._clickGoButton();
        }
    }

    async _handleGenericTask() {
        this.logger.task('Attempting generic task completion...');
        await this._clickGoButton();
        await this.human.mediumDelay();
    }

    async _clickGoButton() {
        await this.page.evaluate(() => {
            const btns = document.querySelectorAll('button, a[role="button"]');
            for (const btn of btns) {
                const txt = btn.textContent.toLowerCase().trim();
                if (txt === 'go' || txt === 'start' || txt === 'visit' || txt === 'open' || 
                    txt === 'do task' || txt.includes('complete')) {
                    btn.click();
                    return;
                }
            }
        });
        await this.human.mediumDelay();
    }

    async _clickVerifyButton() {
        this.logger.task('Looking for verify button...');
        
        const verified = await this.page.evaluate(() => {
            const btns = document.querySelectorAll('button');
            for (const btn of btns) {
                const txt = btn.textContent.toLowerCase();
                if ((txt.includes('verify') || txt.includes('check') || txt.includes('confirm') || 
                     txt.includes('claim') || txt.includes('submit')) && !btn.disabled) {
                    btn.click();
                    return txt;
                }
            }
            return false;
        });

        if (verified) {
            this.logger.success(`Clicked: ${verified}`);
            await this.human.longDelay();

            // Sometimes needs a second click for confirmation
            await this.page.evaluate(() => {
                const btns = document.querySelectorAll('button');
                for (const btn of btns) {
                    const txt = btn.textContent.toLowerCase();
                    if ((txt.includes('confirm') || txt.includes('ok') || txt.includes('yes')) && !btn.disabled) {
                        btn.click();
                        return;
                    }
                }
            });
            await this.human.shortDelay();
        }
    }

    async _claimRewards() {
        this.logger.task('Attempting to claim campaign rewards...');
        
        const claimed = await this.page.evaluate(() => {
            const btns = document.querySelectorAll('button');
            for (const btn of btns) {
                const txt = btn.textContent.toLowerCase();
                if ((txt.includes('claim') || txt.includes('mint') || txt.includes('reward') || 
                     txt.includes('collect')) && !btn.disabled) {
                    btn.click();
                    return txt;
                }
            }
            return false;
        });

        if (claimed) {
            this.logger.reward(`Reward claimed: ${claimed}`);
            await this.human.longDelay();
        }
    }
}

module.exports = GalxeBot;
