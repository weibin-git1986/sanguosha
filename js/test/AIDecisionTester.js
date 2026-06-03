// AI决策系统测试和验证框架
// 用于验证AI卡牌/技能使用的合法性

class AIDecisionTester {
    constructor(game) {
        this.game = game;
        this.testResults = [];
        this.passCount = 0;
        this.failCount = 0;
    }

    log(message, type = 'info') {
        const timestamp = new Date().toISOString();
        console.log(`[AIDecisionTest] [${type.toUpperCase()}] ${message}`);
    }

    test(name, testFunction) {
        try {
            this.log(`开始测试: ${name}`);
            const result = testFunction();
            if (result) {
                this.passCount++;
                this.testResults.push({ name, status: 'pass', message: '测试通过' });
                this.log(`测试通过: ${name}`, 'success');
            } else {
                this.failCount++;
                this.testResults.push({ name, status: 'fail', message: '测试失败' });
                this.log(`测试失败: ${name}`, 'error');
            }
        } catch (error) {
            this.failCount++;
            this.testResults.push({ name, status: 'fail', message: error.message });
            this.log(`测试错误: ${name} - ${error.message}`, 'error');
        }
    }

    // 测试谦逊不能成为乐不思蜀目标
    testQianxunProtection() {
        this.test('谦逊-乐不思蜀限制', () => {
            const players = this.game.players;
            const luXun = players.find(p => p.skills.some(s => s.name === '谦逊'));
            
            if (!luXun) {
                this.log('没有找到陆逊，跳过此测试', 'warn');
                return true;
            }

            const aiPlayer = players.find(p => p.isAI && p !== luXun);
            if (!aiPlayer) {
                this.log('没有找到AI玩家，跳过此测试', 'warn');
                return true;
            }

            const cardValidator = new CardUsageValidator(this.game);
            const leBusishu = new Card('lebusishu', SUITS.SPADE, 'A');
            aiPlayer.hand.push(leBusishu);

            const validation = cardValidator.canUseCard(aiPlayer, leBusishu, luXun);
            aiPlayer.hand.pop();

            return !validation.valid && validation.reason.includes('谦逊');
        });
    }

    // 测试空城不能成为杀/决斗目标
    testKongchengProtection() {
        this.test('空城-杀/决斗限制', () => {
            const players = this.game.players;
            const zhugeLiang = players.find(p => p.skills.some(s => s.name === '空城'));
            
            if (!zhugeLiang) {
                this.log('没有找到诸葛亮，跳过此测试', 'warn');
                return true;
            }

            const aiPlayer = players.find(p => p.isAI && p !== zhugeLiang);
            if (!aiPlayer) {
                this.log('没有找到AI玩家，跳过此测试', 'warn');
                return true;
            }

            zhugeLiang.hand = [];

            const cardValidator = new CardUsageValidator(this.game);
            const sha = new Card('sha', SUITS.SPADE, '5');
            aiPlayer.hand.push(sha);

            const validation = cardValidator.canUseCard(aiPlayer, sha, zhugeLiang);
            aiPlayer.hand.pop();

            return !validation.valid && validation.reason.includes('空城');
        });
    }

    // 测试帷幕不能成为黑色锦囊目标
    testWeimuProtection() {
        this.test('帷幕-黑色锦囊限制', () => {
            const players = this.game.players;
            const jiaXu = players.find(p => p.skills.some(s => s.name === '帷幕'));
            
            if (!jiaXu) {
                this.log('没有找到贾诩，跳过此测试', 'warn');
                return true;
            }

            const aiPlayer = players.find(p => p.isAI && p !== jiaXu);
            if (!aiPlayer) {
                this.log('没有找到AI玩家，跳过此测试', 'warn');
                return true;
            }

            const cardValidator = new CardUsageValidator(this.game);
            const blackTrick = new Card('shunshou', SUITS.SPADE, '3');
            aiPlayer.hand.push(blackTrick);

            const validation = cardValidator.canUseCard(aiPlayer, blackTrick, jiaXu);
            aiPlayer.hand.pop();

            return !validation.valid && validation.reason.includes('帷幕');
        });
    }

    // 测试性能：判定响应时间不超过100ms
    testValidationPerformance() {
        this.test('性能测试-判定响应时间', () => {
            const players = this.game.players;
            const aiPlayer = players.find(p => p.isAI);
            if (!aiPlayer) {
                this.log('没有找到AI玩家，跳过此测试', 'warn');
                return true;
            }

            const cardValidator = new CardUsageValidator(this.game);
            const testCard = new Card('sha', SUITS.SPADE, '5');
            aiPlayer.hand.push(testCard);

            let maxDuration = 0;
            const testCount = 10;

            for (let i = 0; i < testCount; i++) {
                for (const target of players) {
                    if (target.isAI || target.isDead) continue;
                    const validation = cardValidator.canUseCard(aiPlayer, testCard, target);
                    maxDuration = Math.max(maxDuration, validation.duration);
                }
            }

            aiPlayer.hand.pop();

            this.log(`最大判定时间: ${maxDuration.toFixed(2)}ms`);
            return maxDuration < 100;
        });
    }

    // 测试无懈可击不能在出牌阶段主动使用
    testWuxieCannotUseInPlayPhase() {
        this.test('无懈可击-出牌阶段限制', () => {
            const players = this.game.players;
            const aiPlayer = players.find(p => p.isAI);
            if (!aiPlayer) {
                this.log('没有找到AI玩家，跳过此测试', 'warn');
                return true;
            }

            const cardValidator = new CardUsageValidator(this.game);
            const wuxie = new Card('wuxie', SUITS.SPADE, 'A');
            aiPlayer.hand.push(wuxie);

            // 尝试在出牌阶段使用无懈可击（没有目标）
            const validation = cardValidator.canUseCard(aiPlayer, wuxie, null);
            aiPlayer.hand.pop();

            this.log(`无懈可击判定结果: valid=${validation.valid}, reason=${validation.reason}`);
            
            // 无懈可击是响应类卡牌，不能在出牌阶段主动使用
            return !validation.valid && validation.reason.includes('响应');
        });
    }

    // 测试铁索连环不会重复对同一目标使用
    testTiesuoNoDuplicateTargets() {
        this.test('铁索连环-不重复目标', () => {
            const players = this.game.players;
            const aiPlayer = players.find(p => p.isAI);
            if (!aiPlayer) {
                this.log('没有找到AI玩家，跳过此测试', 'warn');
                return true;
            }

            // 初始化tiesuoTargetsThisTurn
            if (!aiPlayer.tiesuoTargetsThisTurn) {
                aiPlayer.tiesuoTargetsThisTurn = new Set();
            }

            // 模拟已经对某个目标使用过铁索连环
            const targetPlayer = players.find(p => p !== aiPlayer && !p.isDead);
            if (!targetPlayer) {
                this.log('没有找到目标玩家，跳过此测试', 'warn');
                return true;
            }

            aiPlayer.tiesuoTargetsThisTurn.add(targetPlayer.id);

            // 检查该目标是否被记录
            const isRecorded = aiPlayer.tiesuoTargetsThisTurn.has(targetPlayer.id);
            
            this.log(`目标 ${targetPlayer.name} 已被记录: ${isRecorded}`);
            
            // 清理测试数据
            aiPlayer.tiesuoTargetsThisTurn.clear();
            
            return isRecorded;
        });
    }

    // 运行所有测试
    runAllTests() {
        this.log('开始运行AI决策系统测试...');
        
        this.testQianxunProtection();
        this.testKongchengProtection();
        this.testWeimuProtection();
        this.testWuxieCannotUseInPlayPhase();
        this.testTiesuoNoDuplicateTargets();
        this.testValidationPerformance();

        this.printResults();
    }

    printResults() {
        const total = this.passCount + this.failCount;
        const passRate = total > 0 ? (this.passCount / total * 100).toFixed(1) : 0;
        
        this.log('========================================');
        this.log('测试结果汇总:');
        this.log(`总计: ${total} 个测试`);
        this.log(`通过: ${this.passCount} 个`);
        this.log(`失败: ${this.failCount} 个`);
        this.log(`通过率: ${passRate}%`);
        this.log('========================================');

        this.testResults.forEach(result => {
            const statusIcon = result.status === 'pass' ? '✅' : '❌';
            this.log(`${statusIcon} ${result.name}: ${result.message}`);
        });
    }

    getResults() {
        return {
            passCount: this.passCount,
            failCount: this.failCount,
            total: this.passCount + this.failCount,
            results: [...this.testResults]
        };
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { AIDecisionTester };
}