const HumanBehavior = require('./human-behavior');
const SocialHandler = require('./social-handler');
const QuizSolver = require('./quiz-solver');

class ZealyBot {
    constructor(browser, page, logger) {
        this.browser = browser;
        this.page = page;
        this.logger = logger;
        this.human = new HumanBehavior(page);
        this.social = new SocialHandler(browser, page, logger);
        this.quiz = new QuizSolver(logger);
        this.completedTasks = new Set();
    }

    // ===== TARGETED MODE: Complete all tasks on a specific quest page =====
    async runTargetedQuest(url) {
        this.logger.quest(`🎯 Targeted Quest: ${url}`);
        
        await this.human.safeGoto(url);
        await this.human.longDelay();

        // Check if we're on a community page or specific quest
        const isQuestPage = url.includes('/questboard') || url.includes('/quests');
        
        if (isQuestPage) {
            // It's a questboard - complete all available quests
            await this._completeAllQuests();
        } else {
            // Specific community URL - navigate to quests
            await this._navigateToQuests();
            await this._completeAllQuests();
        }
    }

    async _navigateToQuests() {
        this.logger.task('Navigating to quests page...');
        
        // Try clicking questboard/quests link
        const clicked = await this.page.evaluate(() => {
            const links = document.querySelectorAll('a');
            for (const link of links) {
                const text = link.textContent.toLowerCase();
                const href = (link.getAttribute('href') || '').toLowerCase();
                if (text.includes('quest') || href.includes('quest')) {
                    link.click();
                    return true;
                }
            }
            return false;
        });

        if (clicked) {
            await this.human.longDelay();
        } else {
            // Try appending /questboard to URL
            const currentUrl = this.page.url();
            const questUrl = currentUrl.replace(/\/$/, '') + '/questboard';
            await this.human.safeGoto(questUrl);
        }
    }

    async _completeAllQuests() {
        this.logger.task('Scanning for available quests...');
        await this.human.mediumDelay();

        // Scroll down to load all quests
        for (let i = 0; i < 5; i++) {
            await this.human.humanScroll(400);
            await this.human.shortDelay();
        }

        // Find all quest cards/items
        const quests = await this.page.evaluate(() => {
            const questElements = [];
            // Look for quest links/cards
            const selectors = [
                'a[href*="/quest/"]',
                'a[href*="/quests/"]', 
                '[class*="quest-card"]',
                '[class*="QuestCard"]',
                '[class*="quest-item"]',
                '[data-testid*="quest"]'
            ];

            for (const sel of selectors) {
                const elements = document.querySelectorAll(sel);
                if (elements.length > 0) {
                    elements.forEach((el, i) => {
                        const href = el.getAttribute('href') || '';
                        const text = el.textContent.trim().substring(0, 100);
                        // Check if quest is already completed
                        const isCompleted = el.innerHTML.toLowerCase().includes('completed') ||
                                          el.innerHTML.toLowerCase().includes('claimed') ||
                                          el.querySelector('[class*="completed"], [class*="done"], [class*="check"]') !== null;
                        
                        if (!isCompleted && href) {
                            questElements.push({ href, text, index: i });
                        }
                    });
                    break;
                }
            }
            return questElements;
        });

        this.logger.info(`Found ${quests.length} uncompleted quests`);

        // Process each quest
        for (let i = 0; i < quests.length; i++) {
            const quest = quests[i];
            if (this.completedTasks.has(quest.href)) continue;

            this.logger.quest(`[${i + 1}/${quests.length}] Opening quest: ${quest.text.substring(0, 60)}`);
            
            // Navigate to quest
            let questUrl = quest.href;
            if (!questUrl.startsWith('http')) {
                questUrl = new URL(quest.href, this.page.url()).href;
            }

            await this.human.safeGoto(questUrl);
            await this.human.longDelay();

            // Complete the quest tasks
            await this._completeQuestTasks();
            
            this.completedTasks.add(quest.href);
            await this.human.mediumDelay();

            // Go back to quest list
            await this.page.goBack().catch(() => {});
            await this.human.mediumDelay();
        }

        this.logger.success(`Finished processing all quests`);
    }

    async _completeQuestTasks() {
        // Detect task type and execute
        const taskInfo = await this._detectTaskType();
        this.logger.info(`Detected task type: ${taskInfo.type}`);

        switch (taskInfo.type) {
            case 'twitter-follow':
                await this.social.twitterFollow(taskInfo.url);
                break;
            case 'twitter-like':
                await this.social.twitterLike(taskInfo.url);
                break;
            case 'twitter-retweet':
                await this.social.twitterRetweet(taskInfo.url);
                break;
            case 'twitter-reply':
                await this.social.twitterReply(taskInfo.url);
                break;
            case 'twitter-quote':
                await this.social.twitterQuote(taskInfo.url);
                break;
            case 'discord-join':
                await this.social.discordJoin(taskInfo.url);
                break;
            case 'telegram-join':
                await this.social.telegramJoin(taskInfo.url);
                break;
            case 'visit-url':
                await this.social.visitUrl(taskInfo.url);
                break;
            case 'quiz':
                await this.quiz.solveZealyQuiz(this.page, this.human);
                break;
            case 'text-input':
                await this._handleTextInput();
                break;
            case 'daily':
                await this._handleDailyCheckin();
                break;
            default:
                this.logger.warning(`Unknown task type, attempting generic completion...`);
                await this._attemptGenericCompletion();
        }

        // After task completion, try to claim/verify
        await this.human.mediumDelay();
        await this._clickClaimButton();
    }

    async _detectTaskType() {
        return await this.page.evaluate(() => {
            const pageText = document.body.innerText.toLowerCase();
            const pageHtml = document.body.innerHTML.toLowerCase();
            const links = [...document.querySelectorAll('a')].map(a => ({
                href: a.href,
                text: a.textContent.toLowerCase()
            }));

            // Twitter detection
            const twitterLink = links.find(l => l.href.includes('twitter.com') || l.href.includes('x.com'));
            if (twitterLink) {
                if (pageText.includes('follow') && !pageText.includes('like') && !pageText.includes('retweet')) {
                    return { type: 'twitter-follow', url: twitterLink.href };
                }
                if (pageText.includes('like') && pageText.includes('retweet')) {
                    return { type: 'twitter-like', url: twitterLink.href }; // Will do both
                }
                if (pageText.includes('retweet') || pageText.includes('repost')) {
                    return { type: 'twitter-retweet', url: twitterLink.href };
                }
                if (pageText.includes('like')) {
                    return { type: 'twitter-like', url: twitterLink.href };
                }
                if (pageText.includes('reply') || pageText.includes('comment')) {
                    return { type: 'twitter-reply', url: twitterLink.href };
                }
                if (pageText.includes('quote')) {
                    return { type: 'twitter-quote', url: twitterLink.href };
                }
                // Default twitter action - follow
                return { type: 'twitter-follow', url: twitterLink.href };
            }

            // Discord detection
            const discordLink = links.find(l => l.href.includes('discord.gg') || l.href.includes('discord.com/invite'));
            if (discordLink) {
                return { type: 'discord-join', url: discordLink.href };
            }

            // Telegram detection
            const telegramLink = links.find(l => l.href.includes('t.me/'));
            if (telegramLink) {
                return { type: 'telegram-join', url: telegramLink.href };
            }

            // Quiz detection
            if (pageHtml.includes('quiz') || pageHtml.includes('multiple') || 
                document.querySelectorAll('input[type="radio"]').length > 0 ||
                document.querySelectorAll('[role="radio"]').length > 0 ||
                document.querySelectorAll('[class*="option"]').length >= 2) {
                return { type: 'quiz', url: '' };
            }

            // Text input detection
            if (document.querySelector('textarea') || 
                document.querySelector('input[type="text"][class*="answer"]')) {
                return { type: 'text-input', url: '' };
            }

            // Visit URL detection
            const visitLink = links.find(l => l.text.includes('visit') || l.text.includes('go to') || l.text.includes('check out'));
            if (visitLink) {
                return { type: 'visit-url', url: visitLink.href };
            }

            // Any external link as visit
            const externalLink = links.find(l => l.href.startsWith('http') && !l.href.includes('zealy.io'));
            if (externalLink && (pageText.includes('visit') || pageText.includes('check'))) {
                return { type: 'visit-url', url: externalLink.href };
            }

            // Daily/claim detection
            if (pageText.includes('daily') || pageText.includes('check-in') || pageText.includes('checkin')) {
                return { type: 'daily', url: '' };
            }

            return { type: 'unknown', url: '' };
        });
    }

    async _handleTextInput() {
        this.logger.task('Handling text input task...');
        const answer = this.quiz.generateTextAnswer();
        
        // Find and fill textarea
        const filled = await this.page.evaluate((text) => {
            const textarea = document.querySelector('textarea');
            if (textarea) {
                textarea.focus();
                textarea.value = text;
                textarea.dispatchEvent(new Event('input', { bubbles: true }));
                textarea.dispatchEvent(new Event('change', { bubbles: true }));
                return true;
            }
            const input = document.querySelector('input[type="text"]');
            if (input) {
                input.focus();
                input.value = text;
                input.dispatchEvent(new Event('input', { bubbles: true }));
                input.dispatchEvent(new Event('change', { bubbles: true }));
                return true;
            }
            return false;
        }, answer);

        if (filled) {
            this.logger.success('Text submitted');
            await this.human.mediumDelay();
        }
    }

    async _handleDailyCheckin() {
        this.logger.task('Handling daily check-in...');
        
        await this.page.evaluate(() => {
            const btns = document.querySelectorAll('button');
            for (const btn of btns) {
                const txt = btn.textContent.toLowerCase();
                if (txt.includes('claim') || txt.includes('check') || txt.includes('daily') || txt.includes('collect')) {
                    btn.click();
                    return;
                }
            }
        });

        await this.human.mediumDelay();
        this.logger.success('Daily check-in attempted');
    }

    async _attemptGenericCompletion() {
        // Try clicking any action button on the page
        await this.page.evaluate(() => {
            const btns = document.querySelectorAll('button, [role="button"]');
            for (const btn of btns) {
                const txt = btn.textContent.toLowerCase();
                if (txt.includes('start') || txt.includes('begin') || txt.includes('go') || 
                    txt.includes('claim') || txt.includes('complete') || txt.includes('verify') ||
                    txt.includes('submit')) {
                    btn.click();
                    return;
                }
            }
        });
        await this.human.mediumDelay();
    }

    async _clickClaimButton() {
        this.logger.task('Looking for claim/verify button...');
        
        const claimed = await this.page.evaluate(() => {
            const btns = document.querySelectorAll('button, [role="button"]');
            for (const btn of btns) {
                const txt = btn.textContent.toLowerCase();
                if (txt.includes('claim') || txt.includes('verify') || txt.includes('submit') || 
                    txt.includes('complete') || txt.includes('done') || txt.includes('check')) {
                    if (!btn.disabled) {
                        btn.click();
                        return txt;
                    }
                }
            }
            return false;
        });

        if (claimed) {
            this.logger.success(`Clicked: ${claimed}`);
            await this.human.mediumDelay();
            
            // Try clicking again (sometimes double confirmation)
            await this.page.evaluate(() => {
                const btns = document.querySelectorAll('button, [role="button"]');
                for (const btn of btns) {
                    const txt = btn.textContent.toLowerCase();
                    if ((txt.includes('confirm') || txt.includes('claim') || txt.includes('ok')) && !btn.disabled) {
                        btn.click();
                        return;
                    }
                }
            });
            await this.human.shortDelay();
        }
    }

    // Handle multi-step quests (quests with multiple sub-tasks)
    async _handleMultiStepQuest() {
        this.logger.task('Checking for multi-step quest...');
        
        // Some quests have multiple steps/tasks within them
        let stepCount = 0;
        let hasMoreSteps = true;

        while (hasMoreSteps && stepCount < 10) {
            stepCount++;
            
            // Complete current step
            await this._completeQuestTasks();
            await this.human.mediumDelay();

            // Check if there are more steps
            hasMoreSteps = await this.page.evaluate(() => {
                // Look for uncompleted sub-tasks
                const tasks = document.querySelectorAll('[class*="task"], [class*="step"]');
                let uncompleted = 0;
                tasks.forEach(t => {
                    if (!t.innerHTML.includes('✓') && !t.innerHTML.includes('completed') && !t.innerHTML.includes('done')) {
                        uncompleted++;
                    }
                });
                return uncompleted > 0;
            });
        }
    }
}

module.exports = ZealyBot;
