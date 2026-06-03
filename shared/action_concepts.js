(function() {
const ACTION_CONCEPTS = {
    'drawCards': {
        id: 'drawCards',
        name: '摸牌',
        description: '从牌堆顶摸取指定数量的牌加入手牌',
        relatedCards: ['wuzhong', 'wugu'],
        relatedSkills: ['yingzi', 'jizhi', 'biyue', 'guanxing'],
        implemented: true,
        clientHandler: 'Player.drawCards()',
        serverHandler: 'GameEngine.drawCardsAsync()',
        parameters: ['target', 'count'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'checkDeck', description: '检查牌堆是否有足够的牌', timing: null },
                { order: 2, action: 'shuffleIfEmpty', description: '若牌堆不足，将弃牌堆洗混形成新牌堆', timing: null },
                { order: 3, action: 'takeFromDeck', description: '从牌堆顶取指定数量的牌', timing: 'drawCards_before' },
                { order: 4, action: 'addToHand', description: '将取得的牌加入目标角色手牌', timing: 'drawCards_on' },
                { order: 5, action: 'updateUI', description: '更新UI显示', timing: 'drawCards_after' }
            ],
            timings: ['drawCards_before', 'drawCards_on', 'drawCards_after']
        }
    },
    'discardCards': {
        id: 'discardCards',
        name: '弃牌',
        description: '将手牌弃入弃牌堆',
        relatedCards: ['guohe'],
        relatedSkills: ['zhiheng', 'kurou', 'huangtian'],
        implemented: true,
        clientHandler: 'Player.discardCardFromHand()',
        serverHandler: 'GameEngine.discardAsync()',
        parameters: ['target', 'cards', 'reason'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'removeFromHand', description: '从目标角色手牌中移除指定牌', timing: null },
                { order: 2, action: 'addToDiscardPile', description: '将牌置入弃牌堆', timing: 'discard_before' },
                { order: 3, action: 'checkLianying', description: '检查是否触发连营（最后手牌弃置）', timing: 'discard_on' },
                { order: 4, action: 'updateUI', description: '更新UI显示', timing: 'discard_after' }
            ],
            timings: ['discard_before', 'discard_on', 'discard_after']
        }
    },
    'useCard': {
        id: 'useCard',
        name: '使用牌',
        description: '从手牌中使用一张牌，执行其效果',
        relatedCards: [],
        relatedSkills: [],
        implemented: true,
        clientHandler: 'Player.useCardFromHand()',
        serverHandler: 'GameEngine.useCardAsync()',
        parameters: ['player', 'card', 'target', 'options'],
        subFlows: ['discardCards'],
        flow: {
            steps: [
                { order: 1, action: 'validateUse', description: '验证是否可以使用该牌（距离、次数限制等）', timing: 'cardUse_validate' },
                { order: 2, action: 'removeFromHand', description: '从手牌中移除该牌', timing: null },
                { order: 3, action: 'askForWuxie', description: '若为锦囊牌，询问无懈可击', timing: 'cardUse_wuxie' },
                { order: 4, action: 'executeCardEffect', description: '执行卡牌效果（调用对应handler）', timing: 'cardUse_on' },
                { order: 5, action: 'addToDiscardPile', description: '将使用的牌置入弃牌堆（延时锦囊除外）', timing: null },
                { order: 6, action: 'triggerAfterUse', description: '触发使用后技能（如集智）', timing: 'cardUse_after' }
            ],
            timings: ['cardUse_validate', 'cardUse_wuxie', 'cardUse_on', 'cardUse_after']
        }
    },
    'recastCard': {
        id: 'recastCard',
        name: '重铸',
        description: '出牌阶段，将手牌中的特定牌弃置并摸一张牌。重铸不视为使用或打出该牌',
        relatedCards: ['tiesuo'],
        relatedSkills: ['lianhuan'],
        implemented: true,
        clientHandler: 'Player.recastCard()',
        serverHandler: 'GameEngine.recastCardAsync()',
        parameters: ['player', 'card'],
        subFlows: ['discardCards', 'drawCards'],
        flow: {
            steps: [
                { order: 1, action: 'validateRecast', description: '验证该牌是否可以重铸（出牌阶段、牌面canRecast标记）', timing: null },
                { order: 2, action: 'confirmRecast', description: '玩家确认是否重铸（"可以"=可选）', timing: null },
                { order: 3, action: 'triggerRecastBefore', description: '触发重铸前时点', timing: 'recast_before' },
                { order: 4, action: 'removeFromHand', description: '从手牌中移除该牌', timing: null },
                { order: 5, action: 'addToDiscardPile', description: '将该牌置入弃牌堆（不视为使用）', timing: null },
                { order: 6, action: 'drawOneCard', description: '从牌堆顶摸一张牌', timing: 'recast_on', subFlowRef: 'drawCards' },
                { order: 7, action: 'triggerRecastAfter', description: '触发重铸后时点', timing: 'recast_after' },
                { order: 8, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: ['recast_before', 'recast_on', 'recast_after']
        }
    },
    'damage': {
        id: 'damage',
        name: '受到伤害',
        description: '目标角色受到指定数量和属性的伤害，执行完整的伤害结算流程',
        relatedCards: ['sha', 'huosha', 'leisha', 'bing_sha', 'juedou', 'nanman', 'wanjian', 'huogong'],
        relatedSkills: ['jianxiong', 'fankui', 'yiji', 'ganglie', 'fangzhu', 'leiji', 'luanji', 'tieji'],
        implemented: true,
        clientHandler: 'Player.takeDamage()',
        serverHandler: 'GameEngine.dealDamageAsync()',
        parameters: ['target', 'amount', 'source', 'element', 'card'],
        subFlows: ['dyingCheck', 'chainDamage', 'heal'],
        flow: {
            steps: [
                { order: 1, action: 'calculateDamageType', description: '确定伤害属性（普通/火焰/雷电/冰霜）', timing: null },
                { order: 2, action: 'applyArmorBonus', description: '防具增伤（藤甲+1火焰伤害）', timing: 'damage_before_1' },
                { order: 3, action: 'applyArmorReduction', description: '防具减伤（白银狮子限制伤害≤1）', timing: 'damage_before_2' },
                { order: 4, action: 'triggerBeforeDamage', description: '触发伤害结算开始前技能（如潜袭防止伤害）', timing: 'damage_before' },
                { order: 5, action: 'checkCancelled', description: '检查伤害是否被防止', timing: null },
                { order: 6, action: 'checkTransfer', description: '检查伤害是否被转移（如天香）', timing: null },
                { order: 7, action: 'applyDamage', description: '扣减目标体力值', timing: null },
                { order: 8, action: 'triggerOnDamage', description: '触发造成伤害时/受到伤害时技能', timing: 'damage_on' },
                { order: 9, action: 'showDamageEffect', description: '显示伤害动画和日志', timing: null },
                { order: 10, action: 'checkDying', description: '若体力≤0，进入濒死流程', timing: null, subFlowRef: 'dyingCheck' },
                { order: 11, action: 'triggerAfterDamage', description: '触发受到伤害后技能（奸雄、反馈、遗计等）', timing: 'damage_after' },
                { order: 12, action: 'propagateChain', description: '若目标处于连环状态且为属性伤害，传导伤害', timing: null, subFlowRef: 'chainDamage' }
            ],
            timings: ['damage_before_1', 'damage_before_2', 'damage_before', 'damage_on', 'damage_after']
        }
    },
    'heal': {
        id: 'heal',
        name: '回复体力',
        description: '使目标角色回复指定数量的体力',
        relatedCards: ['tao', 'taoyuan'],
        relatedSkills: ['qingnang', 'jijiu', 'jiuyuan', 'jieyin', 'niepan'],
        implemented: true,
        clientHandler: 'Player.heal()',
        serverHandler: 'GameEngine.healAsync()',
        parameters: ['target', 'amount', 'source'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'triggerBeforeHeal', description: '触发回复前技能（如救援加成）', timing: 'heal_before' },
                { order: 2, action: 'modifyAmount', description: '修正回复量（不超过体力上限）', timing: null },
                { order: 3, action: 'applyHeal', description: '增加目标体力值', timing: 'heal_on' },
                { order: 4, action: 'triggerAfterHeal', description: '触发回复后技能', timing: 'heal_after' },
                { order: 5, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: ['heal_before', 'heal_on', 'heal_after']
        }
    },
    'loseHp': {
        id: 'loseHp',
        name: '失去体力',
        description: '直接减少体力值，无伤害来源，不触发伤害相关技能',
        relatedCards: [],
        relatedSkills: ['kurou'],
        implemented: true,
        clientHandler: 'Player.loseHp()',
        serverHandler: 'GameEngine.loseHpAsync()',
        parameters: ['target', 'amount'],
        subFlows: ['dyingCheck'],
        flow: {
            steps: [
                { order: 1, action: 'reduceHp', description: '直接扣减体力值（无来源）', timing: null },
                { order: 2, action: 'showEffect', description: '显示失去体力效果', timing: 'loseHp_on' },
                { order: 3, action: 'checkDying', description: '若体力≤0，进入濒死流程', timing: null, subFlowRef: 'dyingCheck' },
                { order: 4, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: ['loseHp_on']
        }
    },
    'dyingCheck': {
        id: 'dyingCheck',
        name: '濒死判定',
        description: '角色体力降至0或以下时进入濒死状态，按座次询问求桃',
        relatedCards: ['tao', 'jiu'],
        relatedSkills: ['wansha', 'niepan', 'jijiu', 'jiushi'],
        implemented: true,
        clientHandler: 'Player.dying()',
        serverHandler: 'GameEngine.checkDyingAsync()',
        parameters: ['target', 'source'],
        subFlows: ['heal', 'death'],
        flow: {
            steps: [
                { order: 1, action: 'enterDying', description: '设置游戏状态为濒死', timing: 'dying_enter' },
                { order: 2, action: 'checkNiepan', description: '检查涅槃技能是否可发动', timing: null },
                { order: 3, action: 'checkWansha', description: '检查完杀技能是否激活（限制求桃范围）', timing: null },
                { order: 4, action: 'askForPeach', description: '按座次逆时针询问每名角色是否使用桃/酒', timing: 'dying_askPeach' },
                { order: 5, action: 'applyPeach', description: '使用桃回复1点体力', timing: null, subFlowRef: 'heal' },
                { order: 6, action: 'checkAlive', description: '检查体力是否恢复到1以上', timing: null },
                { order: 7, action: 'deathIfFailed', description: '若无人救活，角色死亡', timing: null, subFlowRef: 'death' }
            ],
            timings: ['dying_enter', 'dying_askPeach']
        }
    },
    'death': {
        id: 'death',
        name: '死亡',
        description: '角色死亡，执行死亡结算流程',
        relatedCards: [],
        relatedSkills: ['duanchang', 'hangshang'],
        implemented: true,
        clientHandler: 'Player.die()',
        serverHandler: 'GameEngine.playerDieAsync()',
        parameters: ['target', 'killer'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'markDead', description: '标记角色为死亡状态', timing: null },
                { order: 2, action: 'triggerDeathSkill', description: '触发死亡时技能（断肠、行殇）', timing: 'death_on' },
                { order: 3, action: 'discardAllCards', description: '弃置该角色所有牌（手牌、装备、判定区）', timing: null },
                { order: 4, action: 'revealIdentity', description: '亮出该角色的身份牌', timing: 'death_after' },
                { order: 5, action: 'checkGameEnd', description: '检查游戏是否结束', timing: null },
                { order: 6, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: ['death_on', 'death_after']
        }
    },
    'judge': {
        id: 'judge',
        name: '判定',
        description: '展示牌堆顶一张牌作为判定牌，根据花色点数决定结果',
        relatedCards: ['lebusishu', 'bingliang', 'shandian'],
        relatedSkills: ['guicai', 'guidao', 'tiandu'],
        implemented: true,
        clientHandler: 'Game.judgeCard()',
        serverHandler: 'GameEngine.judgeAsync()',
        parameters: ['target', 'reason'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'drawJudgeCard', description: '从牌堆顶翻出一张牌作为判定牌', timing: 'judge_before' },
                { order: 2, action: 'allowModify', description: '允许改判技能发动（鬼才、鬼道）', timing: 'judge_modify' },
                { order: 3, action: 'resolveResult', description: '根据最终判定牌花色点数确定判定结果', timing: 'judge_on' },
                { order: 4, action: 'triggerAfterJudge', description: '触发判定后技能（天妒获得判定牌）', timing: 'judge_after' },
                { order: 5, action: 'discardJudgeCard', description: '将判定牌置入弃牌堆', timing: null }
            ],
            timings: ['judge_before', 'judge_modify', 'judge_on', 'judge_after']
        }
    },
    'delayedTrick': {
        id: 'delayedTrick',
        name: '延时锦囊结算',
        description: '判定阶段对延时锦囊牌进行判定并执行效果',
        relatedCards: ['lebusishu', 'bingliang', 'shandian'],
        relatedSkills: [],
        implemented: true,
        clientHandler: 'Game.resolveDelayedTrick()',
        serverHandler: 'GameEngine.resolveDelayedTrickAsync()',
        parameters: ['target', 'card'],
        subFlows: ['judge'],
        flow: {
            steps: [
                { order: 1, action: 'checkJudgingArea', description: '检查判定区是否有延时锦囊', timing: null },
                { order: 2, action: 'processLIFO', description: '按后置入先判定顺序处理', timing: null },
                { order: 3, action: 'performJudge', description: '对该延时锦囊进行判定', timing: null, subFlowRef: 'judge' },
                { order: 4, action: 'resolveEffect', description: '根据判定结果执行效果（乐不思蜀/兵粮寸断/闪电）', timing: 'delayedTrick_resolve' },
                { order: 5, action: 'transferOrDiscard', description: '闪电未生效则转移下家；其他牌置入弃牌堆', timing: 'delayedTrick_after' }
            ],
            timings: ['delayedTrick_resolve', 'delayedTrick_after']
        }
    },
    'shaAttack': {
        id: 'shaAttack',
        name: '杀的攻击流程',
        description: '使用杀攻击目标的完整流程，包含闪避响应和武器特效',
        relatedCards: ['sha', 'huosha', 'leisha', 'bing_sha'],
        relatedSkills: ['wusheng', 'longdan', 'paoxiao', 'wushuang', 'tieji'],
        implemented: true,
        clientHandler: 'Player.handleShaResponse()',
        serverHandler: 'GameEngine.handleShaResponseAsync()',
        parameters: ['attacker', 'target', 'shaCard'],
        subFlows: ['damage', 'discardCards'],
        flow: {
            steps: [
                { order: 1, action: 'checkShaLimit', description: '检查出杀次数限制', timing: null },
                { order: 2, action: 'useCardFromHand', description: '从手牌使用杀', timing: null, subFlowRef: 'useCard' },
                { order: 3, action: 'triggerLiuli', description: '检查目标是否发动流离转移', timing: 'sha_liuli' },
                { order: 4, action: 'checkArmorIgnore', description: '检查青釭剑无视防具', timing: 'sha_beforeArmor' },
                { order: 5, action: 'askForShan', description: '询问目标是否出闪抵消', timing: 'sha_askShan' },
                { order: 6, action: 'checkExtraShan', description: '检查无双技能（需两张闪）', timing: null },
                { order: 7, action: 'checkCantDodge', description: '检查铁骑是否令闪无效', timing: null },
                { order: 8, action: 'resolveHitOrMiss', description: '判定命中或未命中', timing: 'sha_resolve' },
                { order: 9, action: 'triggerWeaponOnHit', description: '命中时触发武器特效（雌雄、麒麟弓等）', timing: 'sha_weaponHit' },
                { order: 10, action: 'triggerWeaponOnMiss', description: '未命中时触发武器特效（青龙偃月刀追杀、贯石斧强命）', timing: 'sha_weaponMiss' },
                { order: 11, action: 'dealDamage', description: '命中则造成伤害', timing: null, subFlowRef: 'damage' }
            ],
            timings: ['sha_liuli', 'sha_beforeArmor', 'sha_askShan', 'sha_resolve', 'sha_weaponHit', 'sha_weaponMiss']
        }
    },
    'juedou': {
        id: 'juedou',
        name: '决斗流程',
        description: '决斗的完整流程，双方轮流出杀直到一方不出',
        relatedCards: ['juedou'],
        relatedSkills: ['wushuang'],
        implemented: true,
        clientHandler: 'Player.handleJuedou()',
        serverHandler: 'GameEngine.handleJuedouAsync()',
        parameters: ['initiator', 'target', 'juedouCard'],
        subFlows: ['damage'],
        flow: {
            steps: [
                { order: 1, action: 'useCardFromHand', description: '从手牌使用决斗', timing: null, subFlowRef: 'useCard' },
                { order: 2, action: 'askTargetSha', description: '询问目标是否出杀', timing: 'juedou_askSha' },
                { order: 3, action: 'checkWushuang', description: '检查无双（目标需出两张杀）', timing: null },
                { order: 4, action: 'askInitiatorSha', description: '询问发起者是否出杀', timing: 'juedou_askShaBack' },
                { order: 5, action: 'loopOrResolve', description: '若双方都出杀则继续循环，否则决斗失败者受到伤害', timing: 'juedou_resolve' },
                { order: 6, action: 'dealDamage', description: '决斗失败者受到1点伤害', timing: null, subFlowRef: 'damage' }
            ],
            timings: ['juedou_askSha', 'juedou_askShaBack', 'juedou_resolve']
        }
    },
    'aoeEffect': {
        id: 'aoeEffect',
        name: '群体效果',
        description: '对多个角色依次执行效果（南蛮入侵、万箭齐发等）',
        relatedCards: ['nanman', 'wanjian', 'taoyuan', 'wugu'],
        relatedSkills: ['luanji', 'luanwu', 'fencheng'],
        implemented: true,
        clientHandler: 'Player.handleAOEResponse()',
        serverHandler: 'GameEngine.handleAOEAsync()',
        parameters: ['source', 'card', 'responseType'],
        subFlows: ['damage'],
        flow: {
            steps: [
                { order: 1, action: 'useCardFromHand', description: '从手牌使用AOE锦囊', timing: null, subFlowRef: 'useCard' },
                { order: 2, action: 'getTargets', description: '获取逆时针顺序的所有目标', timing: null },
                { order: 3, action: 'askForWuxie', description: '对每个目标询问无懈可击', timing: 'aoe_wuxie' },
                { order: 4, action: 'iterateTargets', description: '按逆时针顺序依次结算每个目标', timing: 'aoe_iterate' },
                { order: 5, action: 'askForResponse', description: '询问当前目标是否出对应牌响应（杀/闪）', timing: 'aoe_askResponse' },
                { order: 6, action: 'resolveNoResponse', description: '未响应则受到效果（伤害等）', timing: null, subFlowRef: 'damage' },
                { order: 7, action: 'nextTarget', description: '继续下一个目标', timing: null }
            ],
            timings: ['aoe_wuxie', 'aoe_iterate', 'aoe_askResponse']
        }
    },
    'chainDamage': {
        id: 'chainDamage',
        name: '连环伤害传导',
        description: '属性伤害通过铁索连环传导给其他连环角色',
        relatedCards: ['tiesuo'],
        relatedSkills: ['lianhuan'],
        implemented: true,
        clientHandler: 'Player.propagateChainDamage()',
        serverHandler: 'GameEngine.propagateChainDamageAsync()',
        parameters: ['initialTarget', 'damage', 'source', 'card', 'element'],
        subFlows: ['damage'],
        flow: {
            steps: [
                { order: 1, action: 'checkAttribute', description: '确认伤害为属性伤害（火焰/雷电）', timing: null },
                { order: 2, action: 'checkChained', description: '确认目标处于连环状态', timing: null },
                { order: 3, action: 'unchainOriginal', description: '解除原始目标的连环状态', timing: 'chain_unchain' },
                { order: 4, action: 'getOrderedChained', description: '获取逆时针顺序的其他连环角色', timing: null },
                { order: 5, action: 'iterateChained', description: '依次对每个连环角色执行传导', timing: 'chain_iterate' },
                { order: 6, action: 'dealChainDamage', description: '对连环角色造成同源同值属性伤害', timing: null, subFlowRef: 'damage' },
                { order: 7, action: 'unchainAfterDamage', description: '传导后自动重置连环状态', timing: null }
            ],
            timings: ['chain_unchain', 'chain_iterate']
        }
    },
    'equip': {
        id: 'equip',
        name: '装备',
        description: '将装备牌放入装备区，替换同槽位旧装备',
        relatedCards: ['zhuge', 'qinggang', 'qinglong', 'zhangba', 'guanshi', 'qilin', 'bagua', 'renwang', 'tengjia', 'hanbing', 'fangtian', 'gudingdao', 'cixiong', 'zhuque', 'baiyin', 'chitu', 'dawan', 'zixing', 'dilu', 'zhuahuang', 'jueying', 'hualiu'],
        relatedSkills: ['xiaoji'],
        implemented: true,
        clientHandler: 'Player.equip()',
        serverHandler: 'GameEngine.equipAsync()',
        parameters: ['player', 'card'],
        subFlows: ['loseEquip', 'heal'],
        flow: {
            steps: [
                { order: 1, action: 'determineSlot', description: '确定装备槽位（武器/防具/进攻马/防御马）', timing: null },
                { order: 2, action: 'checkOldEquip', description: '检查该槽位是否有旧装备', timing: null },
                { order: 3, action: 'replaceOldEquip', description: '替换旧装备（触发白银狮子回复、枭姬等）', timing: 'equip_replace', subFlowRef: 'loseEquip' },
                { order: 4, action: 'placeNewEquip', description: '将新装备放入装备区', timing: 'equip_on' },
                { order: 5, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: ['equip_replace', 'equip_on']
        }
    },
    'loseEquip': {
        id: 'loseEquip',
        name: '失去装备',
        description: '从装备区移除装备，触发相关技能',
        relatedCards: [],
        relatedSkills: ['xiaoji'],
        implemented: true,
        clientHandler: 'Player.loseEquip()',
        serverHandler: 'GameEngine.loseEquipAsync()',
        parameters: ['player', 'slot', 'reason'],
        subFlows: ['heal'],
        flow: {
            steps: [
                { order: 1, action: 'checkSlot', description: '检查该槽位是否有装备', timing: null },
                { order: 2, action: 'triggerBaiyinHeal', description: '白银狮子失去时回复1点体力', timing: 'loseEquip_baiyin', subFlowRef: 'heal' },
                { order: 3, action: 'triggerXiaoji', description: '触发枭姬技能（失去装备时摸2牌）', timing: 'loseEquip_xiaoji' },
                { order: 4, action: 'removeEquip', description: '从装备区移除该装备', timing: 'loseEquip_on' },
                { order: 5, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: ['loseEquip_baiyin', 'loseEquip_xiaoji', 'loseEquip_on']
        }
    },
    'flipHero': {
        id: 'flipHero',
        name: '翻面',
        description: '将武将牌翻面，背面朝上的角色跳过下一回合',
        relatedCards: [],
        relatedSkills: ['fangzhu', 'jiushi', 'beige'],
        implemented: true,
        clientHandler: 'Player.flip()',
        serverHandler: 'GameEngine.flipHeroAsync()',
        parameters: ['target', 'direction'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'toggleFlip', description: '切换翻面状态', timing: 'flip_on' },
                { order: 2, action: 'triggerFaen', description: '触发法恩技能（角色翻面时）', timing: 'flip_faen' },
                { order: 3, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: ['flip_on', 'flip_faen']
        }
    },
    'chainCharacters': {
        id: 'chainCharacters',
        name: '连环/重置',
        description: '将角色横置进入连环状态或重置脱离连环状态',
        relatedCards: ['tiesuo'],
        relatedSkills: ['lianhuan'],
        implemented: true,
        clientHandler: 'CardEffectHandler.handleTiesuo()',
        serverHandler: 'GameEngine.chainCharactersAsync()',
        parameters: ['targets', 'state'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'toggleChain', description: '切换连环状态（横置/重置）', timing: 'chain_toggle' },
                { order: 2, action: 'triggerFaen', description: '横置时触发法恩技能', timing: 'chain_faen' },
                { order: 3, action: 'showAnimation', description: '显示连环/解绑动画', timing: null },
                { order: 4, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: ['chain_toggle', 'chain_faen']
        }
    },
    'convertCard': {
        id: 'convertCard',
        name: '牌转换',
        description: '将一张牌当作另一张牌使用或打出',
        relatedCards: [],
        relatedSkills: ['wusheng', 'longdan', 'qixi', 'guose', 'jijiu', 'lianhuan'],
        implemented: true,
        clientHandler: 'Player.convertCard()',
        serverHandler: 'SkillExecutor.convertCardAsync()',
        parameters: ['player', 'card', 'asCard', 'context'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'checkConvertSkill', description: '检查是否有转换技能可用', timing: null },
                { order: 2, action: 'confirmConvert', description: '玩家确认是否发动转换', timing: 'convert_before' },
                { order: 3, action: 'applyConvert', description: '将牌视为目标牌（不改变实际牌面）', timing: 'convert_on' },
                { order: 4, action: 'useConvertedCard', description: '使用转换后的牌执行效果', timing: 'convert_after' }
            ],
            timings: ['convert_before', 'convert_on', 'convert_after']
        }
    },
    'skipPhase': {
        id: 'skipPhase',
        name: '跳过阶段',
        description: '使目标角色跳过某个回合阶段',
        relatedCards: ['lebusishu', 'bingliang'],
        relatedSkills: [],
        implemented: true,
        clientHandler: 'Player.skipPhase()',
        serverHandler: 'GameEngine.skipPhaseAsync()',
        parameters: ['target', 'phase'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'markSkip', description: '标记跳过指定阶段', timing: 'skipPhase_on' },
                { order: 2, action: 'skipOnEnter', description: '进入该阶段时直接跳过', timing: null }
            ],
            timings: ['skipPhase_on']
        }
    },
    'getCards': {
        id: 'getCards',
        name: '获取牌',
        description: '从其他角色或区域获得牌加入手牌',
        relatedCards: ['shunshou'],
        relatedSkills: ['jianxiong', 'fankui', 'tuxi', 'yiji', 'hangshang'],
        implemented: true,
        clientHandler: 'Game.transferCard()',
        serverHandler: 'GameEngine.transferCardAsync()',
        parameters: ['from', 'to', 'card', 'zone'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'selectCard', description: '选择要获取的牌', timing: null },
                { order: 2, action: 'removeFromSource', description: '从来源处移除该牌', timing: 'getCards_before' },
                { order: 3, action: 'addToTargetHand', description: '将牌加入获取者手牌', timing: 'getCards_on' },
                { order: 4, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: ['getCards_before', 'getCards_on']
        }
    },
    'giveCards': {
        id: 'giveCards',
        name: '给予牌',
        description: '将手牌交给其他角色',
        relatedCards: [],
        relatedSkills: ['rende', 'yiji', 'huangtian'],
        implemented: true,
        clientHandler: 'Player.giveCards()',
        serverHandler: 'GameEngine.giveCardsAsync()',
        parameters: ['from', 'to', 'cards'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'selectCards', description: '选择要给予的牌', timing: null },
                { order: 2, action: 'removeFromHand', description: '从给予者手牌中移除', timing: 'giveCards_before' },
                { order: 3, action: 'addToReceiverHand', description: '将牌加入接收者手牌', timing: 'giveCards_on' },
                { order: 4, action: 'triggerAfterGive', description: '触发给予后效果（仁德回复等）', timing: 'giveCards_after' },
                { order: 5, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: ['giveCards_before', 'giveCards_on', 'giveCards_after']
        }
    },
    'discardToDraw': {
        id: 'discardToDraw',
        name: '弃牌摸牌',
        description: '弃置指定数量的牌，然后摸等量的牌',
        relatedCards: [],
        relatedSkills: ['zhiheng'],
        implemented: true,
        clientHandler: 'Player.discardToDraw()',
        serverHandler: 'SkillExecutor.zhihengAsync()',
        parameters: ['player', 'count'],
        subFlows: ['discardCards', 'drawCards'],
        flow: {
            steps: [
                { order: 1, action: 'selectCardsToDiscard', description: '选择要弃置的牌', timing: null },
                { order: 2, action: 'discardSelected', description: '弃置选中的牌', timing: null, subFlowRef: 'discardCards' },
                { order: 3, action: 'drawEqualCards', description: '摸等量的牌', timing: 'discardToDraw_on', subFlowRef: 'drawCards' },
                { order: 4, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: ['discardToDraw_on']
        }
    },
    'changeDistance': {
        id: 'changeDistance',
        name: '改变距离',
        description: '修改与其他角色的距离计算',
        relatedCards: ['chitu', 'dawan', 'zixing', 'dilu', 'zhuahuang', 'jueying', 'hualiu'],
        relatedSkills: ['mashu', 'qicai'],
        implemented: true,
        clientHandler: 'Game.calculateDistance()',
        serverHandler: 'GameEngine.calculateDistance()',
        parameters: ['source', 'target', 'bonus'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'calcBaseDistance', description: '计算基本距离（最短间隔数）', timing: null },
                { order: 2, action: 'applyHorseBonus', description: '应用坐骑修正（-1马/+1马）', timing: null },
                { order: 3, action: 'applySkillBonus', description: '应用技能修正（马术等）', timing: null },
                { order: 4, action: 'ensureMinOne', description: '确保修正后距离不小于1', timing: null }
            ],
            timings: []
        }
    },
    'combatSkill': {
        id: 'combatSkill',
        name: '拼点',
        description: '两名角色各出一张手牌比较点数，点数大者胜',
        relatedCards: [],
        relatedSkills: ['tianyi'],
        implemented: false,
        clientHandler: '',
        serverHandler: '',
        parameters: ['player1', 'player2'],
        subFlows: ['discardCards'],
        flow: {
            steps: [
                { order: 1, action: 'checkCanPindian', description: '检查双方是否有手牌可拼', timing: null },
                { order: 2, action: 'player1Select', description: '玩家1选择一张手牌', timing: 'pindian_select1' },
                { order: 3, action: 'player2Select', description: '玩家2选择一张手牌', timing: 'pindian_select2' },
                { order: 4, action: 'revealCards', description: '同时亮出拼点牌', timing: 'pindian_reveal' },
                { order: 5, action: 'compareRanks', description: '比较点数大小（K最大，A最小）', timing: 'pindian_compare' },
                { order: 6, action: 'discardPindianCards', description: '将拼点牌置入弃牌堆', timing: null, subFlowRef: 'discardCards' },
                { order: 7, action: 'resolveResult', description: '根据胜负执行后续效果', timing: 'pindian_after' }
            ],
            timings: ['pindian_select1', 'pindian_select2', 'pindian_reveal', 'pindian_compare', 'pindian_after']
        }
    },
    'forceAction': {
        id: 'forceAction',
        name: '强制行动',
        description: '强制目标角色执行某个行动（借刀杀人、离间等）',
        relatedCards: ['jiedao'],
        relatedSkills: ['lijian'],
        implemented: true,
        clientHandler: 'CardEffectHandler.handleJiedao()',
        serverHandler: 'GameEngine.handleJiedaoAsync()',
        parameters: ['target', 'action', 'params'],
        subFlows: ['shaAttack', 'getCards'],
        flow: {
            steps: [
                { order: 1, action: 'validateTarget', description: '验证目标是否可执行该行动', timing: null },
                { order: 2, action: 'askForAction', description: '询问目标是否执行行动', timing: 'forceAction_ask' },
                { order: 3, action: 'executeAction', description: '目标执行行动（如出杀）', timing: 'forceAction_on', subFlowRef: 'shaAttack' },
                { order: 4, action: 'penaltyIfRefuse', description: '若拒绝则执行惩罚（如失去武器）', timing: 'forceAction_penalty', subFlowRef: 'getCards' }
            ],
            timings: ['forceAction_ask', 'forceAction_on', 'forceAction_penalty']
        }
    },
    'redirectTarget': {
        id: 'redirectTarget',
        name: '转移目标',
        description: '将指向自己的牌或技能转移给其他角色',
        relatedCards: [],
        relatedSkills: ['liuli'],
        implemented: true,
        clientHandler: 'Player.handleShaResponse() (liuli)',
        serverHandler: 'GameEngine.handleShaResponseAsync() (liuli)',
        parameters: ['originalTarget', 'newTarget', 'source', 'card'],
        subFlows: ['discardCards'],
        flow: {
            steps: [
                { order: 1, action: 'checkRedirectSkill', description: '检查是否有转移技能可用', timing: null },
                { order: 2, action: 'confirmRedirect', description: '玩家确认是否发动转移', timing: 'redirect_before' },
                { order: 3, action: 'payCost', description: '支付转移代价（如弃一张牌）', timing: null, subFlowRef: 'discardCards' },
                { order: 4, action: 'selectNewTarget', description: '选择新的目标角色', timing: null },
                { order: 5, action: 'changeTarget', description: '将效果目标改为新目标', timing: 'redirect_on' }
            ],
            timings: ['redirect_before', 'redirect_on']
        }
    },
    'counterEffect': {
        id: 'counterEffect',
        name: '抵消效果',
        description: '使用无懈可击抵消锦囊牌的效果',
        relatedCards: ['wuxie'],
        relatedSkills: [],
        implemented: true,
        clientHandler: 'Game.askForWuxie()',
        serverHandler: 'GameEngine.askForWuxieAsync()',
        parameters: ['source', 'cardName', 'target'],
        subFlows: ['useCard'],
        flow: {
            steps: [
                { order: 1, action: 'checkCannotCounter', description: '检查该牌是否标记为无法抵消', timing: null },
                { order: 2, action: 'iteratePlayers', description: '按座次逆时针询问每名角色', timing: 'wuxie_ask' },
                { order: 3, action: 'useWuxie', description: '使用无懈可击', timing: 'wuxie_on', subFlowRef: 'useCard' },
                { order: 4, action: 'checkCounterWuxie', description: '检查是否有新的无懈可击抵消此无懈可击', timing: null },
                { order: 5, action: 'resolveStack', description: '结算无懈可击嵌套栈', timing: 'wuxie_resolve' }
            ],
            timings: ['wuxie_ask', 'wuxie_on', 'wuxie_resolve']
        }
    },
    'revive': {
        id: 'revive',
        name: '复活',
        description: '从濒死或死亡状态恢复（涅槃等）',
        relatedCards: [],
        relatedSkills: ['niepan'],
        implemented: true,
        clientHandler: 'SkillManager.executeNiepan()',
        serverHandler: 'SkillExecutor.niepanAsync()',
        parameters: ['target'],
        subFlows: ['heal', 'drawCards'],
        flow: {
            steps: [
                { order: 1, action: 'confirmRevive', description: '确认是否发动复活技能', timing: 'revive_before' },
                { order: 2, action: 'resetHp', description: '将体力恢复至体力上限', timing: null, subFlowRef: 'heal' },
                { order: 3, action: 'drawCards', description: '摸指定数量的牌', timing: null, subFlowRef: 'drawCards' },
                { order: 4, action: 'clearStatus', description: '清除负面状态（翻面、连环等）', timing: 'revive_on' },
                { order: 5, action: 'markUsed', description: '标记限定技已使用', timing: null },
                { order: 6, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: ['revive_before', 'revive_on']
        }
    },
    'handReveal': {
        id: 'handReveal',
        name: '亮牌',
        description: '将手牌亮出给其他角色查看的完整操作流程，包含选牌、展示、时点触发等步骤',
        relatedCards: ['huogong'],
        relatedSkills: ['fanjian'],
        implemented: true,
        clientHandler: 'Game.revealCardsAsync()',
        serverHandler: 'GameEngine.revealCardsAsync()',
        parameters: ['player', 'cards', 'source', 'context', 'cardCount', 'forceSelect'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'validateReveal', description: '验证是否可以亮牌（目标是否有手牌等）', timing: null },
                { order: 2, action: 'selectCard', description: '选择要亮出的牌（人类玩家交互选择，AI随机选择）', timing: null },
                { order: 3, action: 'triggerBeforeReveal', description: '触发亮牌前时点', timing: 'reveal_before' },
                { order: 4, action: 'logReveal', description: '记录亮牌日志', timing: null },
                { order: 5, action: 'showRevealUI', description: '显示统一的亮牌展示框UI', timing: 'reveal_on' },
                { order: 6, action: 'triggerAfterReveal', description: '触发亮牌后时点', timing: 'reveal_after' }
            ],
            timings: ['reveal_before', 'reveal_on', 'reveal_after']
        },
        uiComponent: 'showRevealCardDialog',
        uiOptions: {
            player: '亮牌的玩家',
            cards: '要展示的卡牌数组',
            title: '对话框标题',
            subtitle: '副标题',
            hint: '底部提示文字',
            context: '亮牌上下文（huogong/fanjian/pindian等）',
            showConfirmButton: '是否显示确认按钮',
            autoCloseMs: '自动关闭毫秒数'
        }
    },
    'lookAtCards': {
        id: 'lookAtCards',
        name: '查看牌',
        description: '查看牌堆顶的牌或其他角色的手牌',
        relatedCards: ['wugu'],
        relatedSkills: ['guanxing'],
        implemented: true,
        clientHandler: 'Game.lookAtCards()',
        serverHandler: 'GameEngine.lookAtCardsAsync()',
        parameters: ['viewer', 'target', 'count'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'drawFromDeck', description: '从牌堆顶取指定数量的牌', timing: null },
                { order: 2, action: 'showToViewer', description: '展示给查看者', timing: 'look_on' },
                { order: 3, action: 'allowReorder', description: '允许重新排列（观星）', timing: 'look_reorder' },
                { order: 4, action: 'resolveAfter', description: '执行后续效果（放回牌堆顶/底）', timing: 'look_after' }
            ],
            timings: ['look_on', 'look_reorder', 'look_after']
        }
    },
    'reduceMaxHp': {
        id: 'reduceMaxHp',
        name: '减少体力上限',
        description: '永久减少角色的体力上限',
        relatedCards: [],
        relatedSkills: ['qianxi'],
        implemented: true,
        clientHandler: 'Player.reduceMaxHp()',
        serverHandler: 'GameEngine.reduceMaxHpAsync()',
        parameters: ['target', 'amount'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'reduceMax', description: '减少体力上限', timing: 'reduceMaxHp_on' },
                { order: 2, action: 'adjustHpIfOver', description: '若当前体力超过新上限则调整', timing: null },
                { order: 3, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: ['reduceMaxHp_on']
        }
    },
    'genderEffect': {
        id: 'genderEffect',
        name: '性别效果',
        description: '根据角色性别触发效果',
        relatedCards: ['cixiong'],
        relatedSkills: ['lijian', 'jieyin'],
        implemented: true,
        clientHandler: 'SkillHandler.checkGender()',
        serverHandler: 'GameEngine.checkGenderEffect()',
        parameters: ['actor', 'target'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'checkGenderDiff', description: '检查双方性别是否不同', timing: null },
                { order: 2, action: 'triggerEffect', description: '触发性别相关效果', timing: 'gender_on' }
            ],
            timings: ['gender_on']
        }
    },
    'damageBonus': {
        id: 'damageBonus',
        name: '伤害加成',
        description: '增加造成的伤害量（酒、古锭刀、裸衣等）',
        relatedCards: ['jiu', 'gudingdao'],
        relatedSkills: ['luoyi', 'tianyi'],
        implemented: true,
        clientHandler: 'SkillHandler.addDamageBonus()',
        serverHandler: 'GameEngine.applyDamageBonusAsync()',
        parameters: ['source', 'bonus', 'duration'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'checkCondition', description: '检查加成条件是否满足', timing: null },
                { order: 2, action: 'applyBonus', description: '增加伤害值', timing: 'damageBonus_on' },
                { order: 3, action: 'setExpiry', description: '设置加成到期时机（如回合结束）', timing: null }
            ],
            timings: ['damageBonus_on']
        }
    },
    'damageReduction': {
        id: 'damageReduction',
        name: '伤害减免',
        description: '减少受到的伤害（白银狮子等）',
        relatedCards: ['baiyin'],
        relatedSkills: [],
        implemented: true,
        clientHandler: 'Game.reduceDamage()',
        serverHandler: 'GameEngine.reduceDamageAsync()',
        parameters: ['target', 'amount'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'checkReduction', description: '检查是否有减伤效果', timing: null },
                { order: 2, action: 'applyReduction', description: '减少伤害值', timing: 'damageReduction_on' }
            ],
            timings: ['damageReduction_on']
        }
    },
    'pierceArmor': {
        id: 'pierceArmor',
        name: '无视防具',
        description: '使用杀时无视目标的防具效果',
        relatedCards: ['qinggang'],
        relatedSkills: [],
        implemented: true,
        clientHandler: 'CardEffectHandler.ignoreArmor()',
        serverHandler: 'GameEngine.ignoreArmorAsync()',
        parameters: ['attacker', 'defender'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'checkWeapon', description: '检查攻击者是否装备青釭剑', timing: null },
                { order: 2, action: 'disableArmor', description: '本次攻击忽略目标防具效果', timing: 'pierceArmor_on' }
            ],
            timings: ['pierceArmor_on']
        }
    },
    'extraAction': {
        id: 'extraAction',
        name: '额外行动',
        description: '获得额外的出杀次数（诸葛连弩、咆哮等）',
        relatedCards: ['zhuge'],
        relatedSkills: ['paoxiao'],
        implemented: true,
        clientHandler: 'Player.addExtraAction()',
        serverHandler: 'GameEngine.addExtraShaAsync()',
        parameters: ['target', 'actionType', 'count'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'checkCondition', description: '检查额外行动条件', timing: null },
                { order: 2, action: 'increaseLimit', description: '增加出杀次数上限或设为无限', timing: 'extraAction_on' }
            ],
            timings: ['extraAction_on']
        }
    },
    'multipleTargets': {
        id: 'multipleTargets',
        name: '多目标',
        description: '使一张杀可以指定多个目标（方天画戟等）',
        relatedCards: ['fangtian'],
        relatedSkills: [],
        implemented: true,
        clientHandler: 'CardEffectHandler.handleMultiTarget()',
        serverHandler: 'GameEngine.handleMultiTargetAsync()',
        parameters: ['card', 'targets'],
        subFlows: ['shaAttack'],
        flow: {
            steps: [
                { order: 1, action: 'checkCondition', description: '检查多目标条件（最后手牌为杀等）', timing: null },
                { order: 2, action: 'selectTargets', description: '选择最多3个目标', timing: 'multiTarget_select' },
                { order: 3, action: 'iterateTargets', description: '依次对每个目标执行杀的流程', timing: null, subFlowRef: 'shaAttack' }
            ],
            timings: ['multiTarget_select']
        }
    },
    'preventAction': {
        id: 'preventAction',
        name: '阻止行动',
        description: '阻止目标角色执行某个行动（空城不能被杀、谦逊不能被顺手等）',
        relatedCards: [],
        relatedSkills: ['kongcheng', 'qianxun', 'weimu'],
        implemented: true,
        clientHandler: 'SkillHandler.blockAction()',
        serverHandler: 'SkillExecutor.blockActionAsync()',
        parameters: ['target', 'actionType', 'context'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'checkCondition', description: '检查阻止条件是否满足', timing: null },
                { order: 2, action: 'blockAction', description: '阻止该行动的执行', timing: 'preventAction_on' }
            ],
            timings: ['preventAction_on']
        }
    },
    'huogong': {
        id: 'huogong',
        name: '火攻流程',
        description: '火攻的完整流程：目标展示手牌→攻击者弃同花色牌→造成火焰伤害',
        relatedCards: ['huogong'],
        relatedSkills: [],
        implemented: true,
        clientHandler: 'CardEffectHandler.handleHuogong()',
        serverHandler: 'GameEngine.handleHuogongAsync()',
        parameters: ['player', 'target', 'card'],
        subFlows: ['handReveal', 'discardCards', 'damage'],
        flow: {
            steps: [
                { order: 1, action: 'useCardFromHand', description: '从手牌使用火攻', timing: null, subFlowRef: 'useCard' },
                { order: 2, action: 'checkTargetHand', description: '检查目标是否有手牌', timing: null },
                { order: 3, action: 'targetShowCard', description: '目标展示一张手牌', timing: null, subFlowRef: 'handReveal' },
                { order: 4, action: 'checkSameSuit', description: '检查攻击者是否有同花色手牌', timing: null },
                { order: 5, action: 'confirmDiscard', description: '确认是否弃置同花色牌', timing: null },
                { order: 6, action: 'discardSameSuit', description: '弃置同花色手牌', timing: null, subFlowRef: 'discardCards' },
                { order: 7, action: 'dealFireDamage', description: '造成1点火焰伤害', timing: null, subFlowRef: 'damage' }
            ],
            timings: []
        }
    },
    'jiedao': {
        id: 'jiedao',
        name: '借刀杀人流程',
        description: '借刀杀人的完整流程：强制目标出杀或失去武器',
        relatedCards: ['jiedao'],
        relatedSkills: [],
        implemented: true,
        clientHandler: 'CardEffectHandler.handleJiedao()',
        serverHandler: 'GameEngine.handleJiedaoAsync()',
        parameters: ['player', 'targetA', 'targetB', 'card'],
        subFlows: ['shaAttack', 'getCards'],
        flow: {
            steps: [
                { order: 1, action: 'useCardFromHand', description: '从手牌使用借刀杀人', timing: null, subFlowRef: 'useCard' },
                { order: 2, action: 'checkWeapon', description: '检查目标A是否装备武器', timing: null },
                { order: 3, action: 'askForSha', description: '询问目标A是否对目标B出杀', timing: 'jiedao_askSha' },
                { order: 4, action: 'executeSha', description: '目标A出杀攻击目标B', timing: null, subFlowRef: 'shaAttack' },
                { order: 5, action: 'takeWeaponIfRefuse', description: '若目标A拒绝则获得其武器', timing: 'jiedao_takeWeapon', subFlowRef: 'getCards' }
            ],
            timings: ['jiedao_askSha', 'jiedao_takeWeapon']
        }
    },
    'wugu': {
        id: 'wugu',
        name: '五谷丰登流程',
        description: '五谷丰登的完整流程：翻出牌→按座次选牌',
        relatedCards: ['wugu'],
        relatedSkills: [],
        implemented: true,
        clientHandler: 'Player.handleWugu()',
        serverHandler: 'GameEngine.handleWuguAsync()',
        parameters: ['player', 'card'],
        subFlows: ['lookAtCards'],
        flow: {
            steps: [
                { order: 1, action: 'useCardFromHand', description: '从手牌使用五谷丰登', timing: null, subFlowRef: 'useCard' },
                { order: 2, action: 'revealCards', description: '从牌堆顶翻出与存活角色数相等的牌', timing: 'wugu_reveal', subFlowRef: 'lookAtCards' },
                { order: 3, action: 'iterateSelect', description: '按座次逆时针依次选择一张牌', timing: 'wugu_select' },
                { order: 4, action: 'addToHand', description: '将选中的牌加入手牌', timing: 'wugu_on' },
                { order: 5, action: 'discardRemaining', description: '剩余未选的牌置入弃牌堆', timing: null }
            ],
            timings: ['wugu_reveal', 'wugu_select', 'wugu_on']
        }
    },
    'lordSkill': {
        id: 'lordSkill',
        name: '主公技',
        description: '主公专属技能，需要其他势力角色配合响应',
        relatedCards: [],
        relatedSkills: ['jijiang', 'hujia', 'jiuyuan', 'huangtian', 'songwei'],
        implemented: true,
        clientHandler: 'SkillManager.executeLordSkill()',
        serverHandler: 'SkillExecutor.executeLordSkillAsync()',
        parameters: ['lord', 'skillId', 'context'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'checkLord', description: '确认发动者为主公', timing: null },
                { order: 2, action: 'confirmUse', description: '主公确认发动', timing: 'lordSkill_before' },
                { order: 3, action: 'iterateResponders', description: '按座次询问同势力角色是否响应', timing: 'lordSkill_ask' },
                { order: 4, action: 'resolveResponse', description: '根据响应结果执行效果', timing: 'lordSkill_on' }
            ],
            timings: ['lordSkill_before', 'lordSkill_ask', 'lordSkill_on']
        }
    },
    'limitedSkill': {
        id: 'limitedSkill',
        name: '限定技',
        description: '整局游戏只能使用一次的技能',
        relatedCards: [],
        relatedSkills: ['niepan', 'luanwu', 'fencheng'],
        implemented: true,
        clientHandler: 'LimitedSkill.trigger()',
        serverHandler: 'SkillExecutor.limitedSkillAsync()',
        parameters: ['player', 'skill', 'context'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'checkNotUsed', description: '检查该限定技是否已使用', timing: null },
                { order: 2, action: 'confirmUse', description: '玩家确认是否发动', timing: 'limitedSkill_before' },
                { order: 3, action: 'executeEffect', description: '执行限定技效果', timing: 'limitedSkill_on' },
                { order: 4, action: 'markUsed', description: '标记该限定技已使用', timing: null }
            ],
            timings: ['limitedSkill_before', 'limitedSkill_on']
        }
    },
    'awakening': {
        id: 'awakening',
        name: '觉醒',
        description: '满足条件后觉醒获得新技能或修改属性',
        relatedCards: [],
        relatedSkills: [],
        implemented: false,
        clientHandler: '',
        serverHandler: '',
        parameters: ['target', 'condition'],
        subFlows: ['reduceMaxHp', 'gainSkill'],
        flow: {
            steps: [
                { order: 1, action: 'checkCondition', description: '检查觉醒条件是否满足', timing: null },
                { order: 2, action: 'forceAwaken', description: '觉醒技必须发动（"须"=强制）', timing: 'awaken_before' },
                { order: 3, action: 'modifyAttribute', description: '修改属性（如减体力上限）', timing: null, subFlowRef: 'reduceMaxHp' },
                { order: 4, action: 'gainNewSkill', description: '获得新技能', timing: null, subFlowRef: 'gainSkill' },
                { order: 5, action: 'markAwakened', description: '标记已觉醒', timing: 'awaken_on' }
            ],
            timings: ['awaken_before', 'awaken_on']
        }
    },
    'gainSkill': {
        id: 'gainSkill',
        name: '获得技能',
        description: '临时或永久获得某个技能',
        relatedCards: [],
        relatedSkills: ['tianyi'],
        implemented: false,
        clientHandler: '',
        serverHandler: '',
        parameters: ['target', 'skillId', 'duration'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'addSkill', description: '将技能添加到角色技能列表', timing: 'gainSkill_on' },
                { order: 2, action: 'registerHandler', description: '注册技能处理器', timing: null },
                { order: 3, action: 'setExpiry', description: '若为临时技能，设置到期时机', timing: null }
            ],
            timings: ['gainSkill_on']
        }
    },
    'modifySkill': {
        id: 'modifySkill',
        name: '修改技能',
        description: '修改或移除某个角色的技能',
        relatedCards: [],
        relatedSkills: ['duanchang'],
        implemented: false,
        clientHandler: '',
        serverHandler: '',
        parameters: ['target', 'skillId', 'operation'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'selectSkill', description: '选择要修改/移除的技能', timing: null },
                { order: 2, action: 'applyModification', description: '执行修改操作', timing: 'modifySkill_on' },
                { order: 3, action: 'unregisterHandler', description: '若移除则注销处理器', timing: null }
            ],
            timings: ['modifySkill_on']
        }
    },
    'cardRecast': {
        id: 'cardRecast',
        name: '卡牌重铸',
        description: '重铸的别名，与recastCard相同',
        relatedCards: ['tiesuo'],
        relatedSkills: ['lianhuan'],
        implemented: true,
        clientHandler: 'Player.recastCard()',
        serverHandler: 'GameEngine.recastCardAsync()',
        parameters: ['player', 'card'],
        subFlows: ['discardCards', 'drawCards'],
        aliasOf: 'recastCard'
    },
    'tagEffect': {
        id: 'tagEffect',
        name: '标记效果',
        description: '给角色添加状态标记，用于追踪特定状态',
        relatedCards: [],
        relatedSkills: [],
        implemented: false,
        clientHandler: '',
        serverHandler: '',
        parameters: ['target', 'tag', 'value'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'addTag', description: '添加标记到角色', timing: 'tagEffect_on' },
                { order: 2, action: 'setExpiry', description: '设置标记到期条件', timing: null }
            ],
            timings: ['tagEffect_on']
        }
    },
    'extraTurn': {
        id: 'extraTurn',
        name: '额外回合',
        description: '获得额外的完整回合',
        relatedCards: [],
        relatedSkills: [],
        implemented: false,
        clientHandler: '',
        serverHandler: '',
        parameters: ['target'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'insertTurn', description: '在当前回合后插入额外回合', timing: 'extraTurn_on' },
                { order: 2, action: 'executeTurn', description: '执行完整的六阶段回合', timing: null }
            ],
            timings: ['extraTurn_on']
        }
    },
    'exchangeCards': {
        id: 'exchangeCards',
        name: '交换牌',
        description: '与其他角色交换手牌',
        relatedCards: [],
        relatedSkills: [],
        implemented: false,
        clientHandler: '',
        serverHandler: '',
        parameters: ['player1', 'player2', 'cards1', 'cards2'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'selectCards', description: '双方选择要交换的牌', timing: null },
                { order: 2, action: 'removeFromBoth', description: '从双方手牌中移除', timing: 'exchange_before' },
                { order: 3, action: 'addToOpposite', description: '将牌加入对方手牌', timing: 'exchange_on' },
                { order: 4, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: ['exchange_before', 'exchange_on']
        }
    },
    'manaEffect': {
        id: 'manaEffect',
        name: '体力流失',
        description: '失去体力但不视为受到伤害，无来源',
        relatedCards: [],
        relatedSkills: ['kurou'],
        implemented: true,
        clientHandler: 'Player.loseHp()',
        serverHandler: 'GameEngine.loseHpAsync()',
        parameters: ['target', 'amount'],
        subFlows: ['dyingCheck'],
        flow: {
            steps: [
                { order: 1, action: 'reduceHp', description: '直接扣减体力值', timing: null },
                { order: 2, action: 'showEffect', description: '显示体力流失效果', timing: 'manaEffect_on' },
                { order: 3, action: 'checkDying', description: '若体力≤0，进入濒死流程', timing: null, subFlowRef: 'dyingCheck' }
            ],
            timings: ['manaEffect_on']
        }
    },
    'silence': {
        id: 'silence',
        name: '沉默',
        description: '禁止使用指定技能',
        relatedCards: [],
        relatedSkills: [],
        implemented: false,
        clientHandler: '',
        serverHandler: '',
        parameters: ['target', 'skillId', 'duration'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'disableSkill', description: '禁用指定技能', timing: 'silence_on' },
                { order: 2, action: 'setExpiry', description: '设置沉默到期时机', timing: null }
            ],
            timings: ['silence_on']
        }
    }
};

const ACTION_CONCEPT_CATEGORIES = {
    damage: ['damage', 'dyingCheck', 'death', 'chainDamage', 'damageBonus', 'damageReduction', 'pierceArmor', 'loseHp', 'manaEffect'],
    healing: ['heal', 'revive'],
    cardManipulation: ['drawCards', 'discardCards', 'useCard', 'recastCard', 'getCards', 'giveCards', 'exchangeCards', 'lookAtCards', 'discardToDraw', 'handReveal'],
    combat: ['shaAttack', 'juedou', 'aoeEffect', 'huogong', 'jiedao', 'wugu', 'multipleTargets', 'redirectTarget', 'counterEffect', 'combatSkill'],
    characterControl: ['skipPhase', 'preventAction', 'forceAction', 'flipHero', 'chainCharacters', 'silence', 'awakening', 'extraTurn', 'tagEffect'],
    skillSystem: ['convertCard', 'modifySkill', 'gainSkill', 'limitedSkill', 'lordSkill'],
    equipment: ['equip', 'loseEquip', 'changeDistance', 'extraAction'],
    judge: ['judge', 'delayedTrick'],
    modifiers: ['genderEffect', 'reduceMaxHp']
};

const CARD_ZONES = {
    HAND: 'hand',
    EQUIP: 'equip',
    JUDGE: 'judge',
    PLAYER_CARDS: 'playerCards',
    PLAYER_ZONE_CARDS: 'playerZoneCards'
};

const ZONE_OPERATIONS = {
    'gainCards': {
        id: 'gainCards',
        name: '获得牌',
        description: '将牌获得到玩家手牌',
        zones: [CARD_ZONES.HAND],
        clientHandler: 'Player.gainCards()',
        serverHandler: 'GameEngine.gainCardsAsync()',
        parameters: ['player', 'cards', 'options'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'setOwner', description: '设置牌的所有者为玩家', timing: null },
                { order: 2, action: 'addToHand', description: '将牌加入玩家手牌', timing: 'gainCards_on' },
                { order: 3, action: 'triggerGainSkill', description: '触发获得牌相关技能', timing: null },
                { order: 4, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: ['gainCards_on']
        }
    },
    'loseHandCards': {
        id: 'loseHandCards',
        name: '失去手牌',
        description: '从玩家手牌中移除牌',
        zones: [CARD_ZONES.HAND],
        clientHandler: 'Player.loseHand()',
        serverHandler: 'Player.loseHand()',
        parameters: ['player', 'cards', 'options'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'removeFromHand', description: '从玩家手牌中移除牌', timing: null },
                { order: 2, action: 'triggerLianying', description: '触发失去最后手牌的连营检查', timing: 'afterHandCardLost' },
                { order: 3, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: ['afterHandCardLost']
        }
    },
    'loseEquipCards': {
        id: 'loseEquipCards',
        name: '失去装备',
        description: '从玩家装备区移除装备牌',
        zones: [CARD_ZONES.EQUIP],
        clientHandler: 'Player.loseEquip()',
        serverHandler: 'GameEngine.loseEquipAsync()',
        parameters: ['player', 'slot', 'options'],
        subFlows: ['heal'],
        flow: {
            steps: [
                { order: 1, action: 'checkBaiyin', description: '检查白银狮子效果', timing: null },
                { order: 2, action: 'triggerXiaoji', description: '触发枭姬技能', timing: 'afterEquipLost' },
                { order: 3, action: 'removeFromEquip', description: '从装备区移除牌', timing: null },
                { order: 4, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: ['afterEquipLost']
        }
    },
    'loseJudgeCards': {
        id: 'loseJudgeCards',
        name: '失去判定牌',
        description: '从玩家判定区移除判定牌',
        zones: [CARD_ZONES.JUDGE],
        clientHandler: 'Player.loseJudgeCard()',
        serverHandler: 'GameEngine.loseJudgeCardAsync()',
        parameters: ['player', 'card', 'options'],
        subFlows: [],
        flow: {
            steps: [
                { order: 1, action: 'removeFromJudge', description: '从判定区移除牌', timing: null },
                { order: 2, action: 'triggerCardLost', description: '触发失去牌事件', timing: null },
                { order: 3, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: []
        }
    },
    'takeCardsFromHand': {
        id: 'takeCardsFromHand',
        name: '从手牌拿走牌',
        description: '另一名角色从目标玩家手牌中拿走牌',
        zones: [CARD_ZONES.HAND],
        clientHandler: 'Player.takeCardFromHand()',
        serverHandler: 'GameEngine.takeCardFromHand()',
        parameters: ['target', 'card', 'taker', 'options'],
        subFlows: ['loseHandCards', 'gainCards'],
        flow: {
            steps: [
                { order: 1, action: 'removeFromHand', description: '从目标手牌移除牌', timing: null },
                { order: 2, action: 'triggerAfterHandCardLost', description: '触发失去手牌时点', timing: 'afterHandCardLost' },
                { order: 3, action: 'addToTakerHand', description: '将牌加入拿取者手牌', timing: null },
                { order: 4, action: 'emitEvent', description: '发射card_taken_from_hand事件', timing: null },
                { order: 5, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: ['afterHandCardLost']
        }
    },
    'takeCardsFromEquip': {
        id: 'takeCardsFromEquip',
        name: '从装备区拿走牌',
        description: '另一名角色从目标玩家装备区拿走装备牌',
        zones: [CARD_ZONES.EQUIP],
        clientHandler: 'Player.takeCardFromEquip()',
        serverHandler: 'GameEngine.takeCardFromEquip()',
        parameters: ['target', 'slot', 'taker', 'options'],
        subFlows: ['loseEquipCards', 'gainCards'],
        flow: {
            steps: [
                { order: 1, action: 'callLoseEquip', description: '调用失去装备流程', timing: null, subFlowRef: 'loseEquipCards' },
                { order: 2, action: 'addToTakerHand', description: '将牌加入拿取者手牌', timing: null },
                { order: 3, action: 'emitEvent', description: '发射card_taken_from_equip事件', timing: null },
                { order: 4, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: ['afterEquipLost']
        }
    },
    'takeCardsFromJudge': {
        id: 'takeCardsFromJudge',
        name: '从判定区拿走牌',
        description: '另一名角色从目标玩家判定区拿走判定牌',
        zones: [CARD_ZONES.JUDGE],
        clientHandler: 'Player.takeCardFromJudge()',
        serverHandler: 'GameEngine.takeCardFromJudge()',
        parameters: ['target', 'card', 'taker', 'options'],
        subFlows: ['loseJudgeCards', 'gainCards'],
        flow: {
            steps: [
                { order: 1, action: 'removeFromJudge', description: '从判定区移除牌', timing: null },
                { order: 2, action: 'triggerCardLost', description: '触发失去牌事件', timing: null },
                { order: 3, action: 'addToTakerHand', description: '将牌加入拿取者手牌', timing: null },
                { order: 4, action: 'emitEvent', description: '发射card_taken_from_judge事件', timing: null },
                { order: 5, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: []
        }
    },
    'takeCardsFromPlayer': {
        id: 'takeCardsFromPlayer',
        name: '从玩家拿走牌',
        description: '复合操作，自动检测卡牌所在区域（手牌/装备区/判定区）',
        zones: [CARD_ZONES.PLAYER_CARDS],
        clientHandler: 'Player.takeCardFromPlayer()',
        serverHandler: 'GameEngine.takeCardFromPlayer()',
        parameters: ['target', 'card', 'taker', 'options'],
        subFlows: ['takeCardsFromHand', 'takeCardsFromEquip', 'takeCardsFromJudge'],
        flow: {
            steps: [
                { order: 1, action: 'detectZone', description: '检测卡牌所在区域', timing: null },
                { order: 2, action: 'executeZoneOperation', description: '根据区域调用对应的子流程', timing: null },
                { order: 3, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: [],
            zoneDetection: {
                hand: 'takeCardsFromHand',
                equip: 'takeCardsFromEquip',
                judge: 'takeCardsFromJudge'
            }
        }
    },
    'giveCards': {
        id: 'giveCards',
        name: '给予牌',
        description: '玩家主动将手牌交给另一名角色',
        zones: [CARD_ZONES.HAND],
        clientHandler: 'Player.giveCardFromHand()',
        serverHandler: 'GameEngine.giveCardFromHand()',
        parameters: ['giver', 'card', 'receiver', 'options'],
        subFlows: ['loseHandCards', 'gainCards'],
        flow: {
            steps: [
                { order: 1, action: 'removeFromGiverHand', description: '从给予者手牌移除牌', timing: null },
                { order: 2, action: 'triggerCardLost', description: '触发失去牌事件', timing: null },
                { order: 3, action: 'animateTransfer', description: '播放卡牌飞行动画', timing: null },
                { order: 4, action: 'addToReceiverHand', description: '将牌加入接收者手牌', timing: null },
                { order: 5, action: 'triggerLianying', description: '触发连营检查', timing: 'afterHandCardLost' },
                { order: 6, action: 'emitEvent', description: '发射card_given_from_hand事件', timing: null },
                { order: 7, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: ['afterHandCardLost']
        }
    },
    'discardHandCards': {
        id: 'discardHandCards',
        name: '弃置手牌',
        description: '将手牌弃入弃牌堆',
        zones: [CARD_ZONES.HAND],
        clientHandler: 'Player.discardCardFromHand()',
        serverHandler: 'GameEngine.discardCardFromHand()',
        parameters: ['player', 'cards', 'options'],
        subFlows: ['loseHandCards'],
        flow: {
            steps: [
                { order: 1, action: 'removeFromHand', description: '从手牌移除牌', timing: null },
                { order: 2, action: 'addToDiscardPile', description: '将牌放入弃牌堆', timing: null },
                { order: 3, action: 'triggerLianying', description: '触发连营检查', timing: 'afterHandCardLost' },
                { order: 4, action: 'emitEvent', description: '发射card_discarded事件', timing: null },
                { order: 5, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: ['afterHandCardLost', 'afterCardDiscarded']
        }
    },
    'discardCards': {
        id: 'discardCards',
        name: '弃置卡牌',
        description: '自动检测卡牌所在区域并弃置',
        zones: [CARD_ZONES.PLAYER_CARDS],
        clientHandler: 'Player.discardCard()',
        serverHandler: 'GameEngine.discardCard()',
        parameters: ['player', 'card', 'options'],
        subFlows: ['discardHandCards', 'loseEquipCards'],
        flow: {
            steps: [
                { order: 1, action: 'detectZone', description: '检测卡牌所在区域', timing: null },
                { order: 2, action: 'executeZoneOperation', description: '根据区域调用对应的子流程', timing: null },
                { order: 3, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: [],
            zoneDetection: {
                hand: 'discardHandCards',
                equip: 'loseEquipCards'
            }
        }
    },
    'equipCard': {
        id: 'equipCard',
        name: '装备牌',
        description: '将装备牌放入装备区',
        zones: [CARD_ZONES.EQUIP],
        clientHandler: 'Player.equip()',
        serverHandler: 'GameEngine.equipAsync()',
        parameters: ['player', 'card', 'game'],
        subFlows: ['loseEquipCards', 'discardHandCards'],
        flow: {
            steps: [
                { order: 1, action: 'determineSlot', description: '确定装备槽位', timing: null },
                { order: 2, action: 'checkOldEquip', description: '检查是否有旧装备', timing: null },
                { order: 3, action: 'replaceOldEquip', description: '替换旧装备', timing: null, subFlowRef: 'loseEquipCards' },
                { order: 4, action: 'placeNewEquip', description: '将新装备放入装备区', timing: null },
                { order: 5, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: ['equip_on']
        }
    },
    'placeCardToDeck': {
        id: 'placeCardToDeck',
        name: '放置牌到牌堆',
        description: '将手牌放置到牌堆顶或牌堆底',
        zones: [CARD_ZONES.HAND],
        clientHandler: 'Player.placeCardToDeck()',
        serverHandler: 'GameEngine.placeCardToDeckAsync()',
        parameters: ['player', 'card', 'options'],
        subFlows: ['loseHandCards'],
        flow: {
            steps: [
                { order: 1, action: 'removeFromHand', description: '从手牌移除牌', timing: null },
                { order: 2, action: 'triggerCardLost', description: '触发失去牌事件', timing: null },
                { order: 3, action: 'placeToDeck', description: '放置到牌堆指定位置', timing: null },
                { order: 4, action: 'triggerLianying', description: '触发连营检查', timing: 'afterHandCardLost' },
                { order: 5, action: 'updateUI', description: '更新UI显示', timing: null }
            ],
            timings: ['afterHandCardLost']
        }
    }
};

const RANGE_CONCEPT_INTEGRATION = {
    description: '范围操作概念统一框架',
    concepts: {
        handCards: {
            name: '手牌',
            description: '玩家手中的牌',
            zones: [CARD_ZONES.HAND],
            operations: ['gainCards', 'loseHandCards', 'takeCardsFromHand', 'giveCards', 'discardHandCards', 'placeCardToDeck']
        },
        equipCards: {
            name: '装备区',
            description: '玩家装备栏的牌',
            zones: [CARD_ZONES.EQUIP],
            operations: ['loseEquipCards', 'takeCardsFromEquip', 'equipCard']
        },
        judgeCards: {
            name: '判定区',
            description: '玩家判定区的延时锦囊牌',
            zones: [CARD_ZONES.JUDGE],
            operations: ['loseJudgeCards', 'takeCardsFromJudge']
        },
        playerCards: {
            name: '玩家的牌',
            description: '玩家拥有的所有牌（手牌+装备区+判定区）',
            zones: [CARD_ZONES.PLAYER_CARDS],
            operations: ['takeCardsFromPlayer', 'discardCards']
        },
        playerZoneCards: {
            name: '玩家区域的牌',
            description: '玩家所处区域的牌（与playerCards同义）',
            zones: [CARD_ZONES.PLAYER_ZONE_CARDS],
            operations: ['takeCardsFromPlayer', 'discardCards']
        }
    },
    unifiedFlows: {
        cardTransfer: {
            name: '卡牌转移统一流程',
            description: '所有涉及卡牌从一个玩家转移到另一个玩家的操作都应使用此统一流程',
            operations: ['takeCardsFromHand', 'takeCardsFromEquip', 'takeCardsFromJudge', 'takeCardsFromPlayer', 'giveCards']
        },
        cardDiscard: {
            name: '卡牌弃置统一流程',
            description: '所有涉及卡牌弃置的操作都应使用此统一流程',
            operations: ['discardHandCards', 'discardCards']
        },
        cardGain: {
            name: '获得卡牌统一流程',
            description: '所有涉及获得卡牌的操作都应使用此统一流程',
            operations: ['gainCards']
        },
        cardLose: {
            name: '失去卡牌统一流程',
            description: '所有涉及失去卡牌的操作都应使用此统一流程',
            operations: ['loseHandCards', 'loseEquipCards', 'loseJudgeCards']
        }
    }
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { ACTION_CONCEPTS, ACTION_CONCEPT_CATEGORIES, CARD_ZONES, ZONE_OPERATIONS, RANGE_CONCEPT_INTEGRATION };
}

if (typeof window !== 'undefined') {
    window.SharedActionConcepts = { ACTION_CONCEPTS, ACTION_CONCEPT_CATEGORIES, CARD_ZONES, ZONE_OPERATIONS, RANGE_CONCEPT_INTEGRATION };
}
if (typeof globalThis !== 'undefined') {
    globalThis._sharedActionConceptsData = { ACTION_CONCEPTS, ACTION_CONCEPT_CATEGORIES, CARD_ZONES, ZONE_OPERATIONS, RANGE_CONCEPT_INTEGRATION };
}
})();
