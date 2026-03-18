const fs = require('fs');
const path = require('path');

class QuizSolver {
    constructor(logger) {
        this.logger = logger;
        this.cacheFile = path.join(__dirname, '..', 'data', 'quiz-cache.json');
        this.cache = this._loadCache();
    }

    _loadCache() {
        try {
            if (fs.existsSync(this.cacheFile)) {
                return JSON.parse(fs.readFileSync(this.cacheFile, 'utf-8'));
            }
        } catch (e) { }
        return {};
    }

    _saveCache() {
        const dir = path.dirname(this.cacheFile);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(this.cacheFile, JSON.stringify(this.cache, null, 2));
    }

    // Generate cache key from question text
    _cacheKey(question) {
        return question.trim().toLowerCase().replace(/\s+/g, ' ').substring(0, 200);
    }

    // Get cached answer for a question
    getCachedAnswer(question) {
        const key = this._cacheKey(question);
        return this.cache[key] || null;
    }

    // Cache a correct answer
    cacheAnswer(question, answer) {
        const key = this._cacheKey(question);
        this.cache[key] = answer;
        this._saveCache();
        this.logger.info(`Cached answer for: "${question.substring(0, 50)}..."`);
    }

    // Try to solve quiz on Zealy
    async solveZealyQuiz(page, human) {
        this.logger.task('Solving Zealy quiz...');
        
        try {
            // Get question text
            const questionText = await page.evaluate(() => {
                // Look for question element
                const selectors = [
                    'h2', 'h3', '.quest-question', '[class*="question"]',
                    '[class*="Quiz"] h2', '[class*="quiz"] h3'
                ];
                for (const sel of selectors) {
                    const el = document.querySelector(sel);
                    if (el && el.textContent.trim().length > 10) {
                        return el.textContent.trim();
                    }
                }
                return '';
            });

            if (!questionText) {
                this.logger.warning('Could not find quiz question');
                return false;
            }

            this.logger.info(`Question: ${questionText.substring(0, 80)}...`);

            // Check cache first
            const cached = this.getCachedAnswer(questionText);
            if (cached) {
                this.logger.info(`Found cached answer: ${cached}`);
                // Select the cached answer
                const selected = await this._selectAnswer(page, human, cached);
                if (selected) return true;
            }

            // Try each answer option
            const options = await page.evaluate(() => {
                const opts = [];
                // Common quiz option selectors
                const selectors = [
                    '[class*="option"]', '[class*="answer"]', '[class*="choice"]',
                    'label', '[role="radio"]', '[role="option"]',
                    'input[type="radio"]', '[class*="Quiz"] button',
                    '[class*="quiz"] button', 'button[class*="option"]'
                ];
                
                for (const sel of selectors) {
                    const elements = document.querySelectorAll(sel);
                    if (elements.length >= 2) {
                        elements.forEach((el, i) => {
                            opts.push({
                                text: el.textContent.trim(),
                                index: i
                            });
                        });
                        break;
                    }
                }
                return opts;
            });

            if (options.length === 0) {
                this.logger.warning('No quiz options found');
                return false;
            }

            this.logger.info(`Found ${options.length} options: ${options.map(o => o.text).join(', ')}`);

            // Try each option
            for (let i = 0; i < options.length; i++) {
                const result = await this._tryOption(page, human, i, questionText, options[i].text);
                if (result === 'correct') {
                    this.cacheAnswer(questionText, options[i].text);
                    return true;
                } else if (result === 'submitted') {
                    // Single try quiz, can't retry
                    return true;
                }
                await human.mediumDelay();
            }

            return false;
        } catch (e) {
            this.logger.error(`Quiz solve error: ${e.message}`);
            return false;
        }
    }

    async _selectAnswer(page, human, answerText) {
        return await page.evaluate((text) => {
            const selectors = [
                '[class*="option"]', '[class*="answer"]', '[class*="choice"]',
                'label', '[role="radio"]', 'button[class*="option"]'
            ];
            for (const sel of selectors) {
                const elements = document.querySelectorAll(sel);
                for (const el of elements) {
                    if (el.textContent.trim().includes(text)) {
                        el.click();
                        return true;
                    }
                }
            }
            return false;
        }, answerText);
    }

    async _tryOption(page, human, index, question, optionText) {
        try {
            // Click option
            await page.evaluate((idx) => {
                const selectors = [
                    '[class*="option"]', '[class*="answer"]', '[class*="choice"]',
                    'label', '[role="radio"]', 'button[class*="option"]'
                ];
                for (const sel of selectors) {
                    const elements = document.querySelectorAll(sel);
                    if (elements.length >= 2 && elements[idx]) {
                        elements[idx].click();
                        return true;
                    }
                }
                return false;
            }, index);

            await human.shortDelay();

            // Click submit/verify button
            await page.evaluate(() => {
                const btns = document.querySelectorAll('button');
                for (const btn of btns) {
                    const txt = btn.textContent.toLowerCase();
                    if (txt.includes('submit') || txt.includes('verify') || txt.includes('check') || txt.includes('answer')) {
                        btn.click();
                        return;
                    }
                }
            });

            await human.mediumDelay();

            // Check result
            const result = await page.evaluate(() => {
                const pageText = document.body.innerText.toLowerCase();
                if (pageText.includes('correct') || pageText.includes('right answer') || pageText.includes('well done')) {
                    return 'correct';
                }
                if (pageText.includes('wrong') || pageText.includes('incorrect') || pageText.includes('try again')) {
                    return 'wrong';
                }
                return 'submitted';
            });

            if (result === 'correct') {
                this.logger.success(`Correct answer: ${optionText}`);
            } else if (result === 'wrong') {
                this.logger.info(`Wrong answer: ${optionText}, trying next...`);
            }

            return result;
        } catch (e) {
            return 'error';
        }
    }

    // Solve Galxe quiz
    async solveGalxeQuiz(page, human) {
        this.logger.task('Solving Galxe quiz...');
        // Similar logic but adapted for Galxe's DOM structure
        return await this.solveZealyQuiz(page, human); // Reuse same logic, DOM selectors are generic
    }

    // Generate text answer for text-input quests
    generateTextAnswer(prompt) {
        const answers = [
            'I love this project and its vision for the future of Web3. The team is building something truly innovative!',
            'This project brings a unique approach to the blockchain space. Excited to be part of the community!',
            'The technology behind this project is impressive. Looking forward to seeing it grow and evolve.',
            'Great initiative by the team! The roadmap looks promising and I\'m excited about the future.',
            'Being part of this community has been an amazing experience. The project has great potential!'
        ];
        return answers[Math.floor(Math.random() * answers.length)];
    }
}

module.exports = QuizSolver;
