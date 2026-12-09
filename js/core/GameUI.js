// 游戏 UI 渲染 — 从 Game.js 拆分出的渲染层
// 纯 DOM/视觉操作，不修改游戏状态

class GameUI {
    constructor(game) {
        this.game = game;
    }

    // ========== 卡牌渲染 ==========

    renderCardFront(card) {
        // 委托给 CardRenderer 生成与手牌一致的 HTML（使用 .card-front-inner 等类），
        // 避免单独维护另一套无样式的 .card-front 结构。
        if (typeof CardRenderer !== 'undefined' && CardRenderer.renderFront) {
            return CardRenderer.renderFront(card);
        }
        if (!card) return '<div class="card-placeholder">?</div>';
        const suitSymbols = { heart: '♥', spade: '♠', club: '♣', diamond: '♦' };
        const suitColors = { heart: 'red', diamond: 'red', spade: 'black', club: 'black' };
        const suitSymbol = suitSymbols[card.suit] || '?';
        const suitColor = suitColors[card.suit] || 'black';
        const rank = card.rank || '?';
        const name = card.name || '未知';
        const displayName = name.length > 4 ? name.substring(0, 3) + '...' : name;

        return `
            <div class="card-front">
                <div class="card-corner top-left ${suitColor}">
                    <span class="card-rank">${rank}</span>
                    <span class="card-suit">${suitSymbol}</span>
                </div>
                <div class="card-center ${suitColor}">
                    <div class="card-center-suit">${suitSymbol}</div>
                    <div class="card-name">${displayName}</div>
                </div>
                <div class="card-corner bottom-right ${suitColor}">
                    <span class="card-rank">${rank}</span>
                    <span class="card-suit">${suitSymbol}</span>
                </div>
            </div>`;
    }

    renderCardBack() {
        return `<div class="card-back" style="background: url('images/cards/kapaibeimian.jpg') center/cover;"></div>`;
    }

    // ========== 动画 ==========

    animateDrawCard(player, count) {
        return this.game.skillAnimationManager.playDrawCardAnimation(player, count);
    }

    animateCardToDeck(card, playerIndex) {
        return this.game.skillAnimationManager.playCardToDeckAnimation(card, playerIndex);
    }

    async animateCardToPlayer(card, fromPlayerIndex, toPlayerIndex) {
        // 委托给 SkillAnimationManager.playCardTransferAnimation（阶段 13 迁移）
        const sam = this.game.skillAnimationManager;
        if (!sam || typeof sam.playCardTransferAnimation !== 'function') return;
        const fromPlayer = this.game.players[fromPlayerIndex];
        const toPlayer = this.game.players[toPlayerIndex];
        if (!fromPlayer || !toPlayer) return;
        return sam.playCardTransferAnimation(card, fromPlayer, toPlayer);
    }

    // ========== 提示和阶段显示 ==========

    showTip(message) {
        return this.game.skillAnimationManager.playTipAnimation(message);
    }

    showPhase(phase, player) {
        return this.game.skillAnimationManager.playPhaseIndicator(phase, player);
    }

    // ========== 工具方法 ==========

    _getPlayerElement(player) {
        if (!player) return null;
        const idx = Array.isArray(this.game.players)
            ? this.game.players.findIndex(p => p.id === player.id)
            : -1;
        if (idx < 0) return null;
        return document.querySelector(`.player-area[data-index="${idx}"]`);
    }
    showCancelButton(onCancel) {
        return this.game.skillAnimationManager.playCancelButtonAnimation(onCancel);
    }

    async animateCardFly(card, fromElement, toElement, stayDuration = 1000, targetPlayers = [], sourcePlayer = null) {
        return this.game.skillAnimationManager.playCardFlyAnimation(card, fromElement, toElement, stayDuration, targetPlayers, sourcePlayer);
    }

    async animateCardFlyFromTo(card, fromElement, toElement, duration = 1000) {
        // 委托给 SkillAnimationManager.playCardFlyFromToAnimation（阶段 13 迁移）
        return this.game.skillAnimationManager.playCardFlyFromToAnimation(card, fromElement, toElement, duration);
    }

    animateDiscardCard(card, playerOrElement, duration = 800) {
        return this.game.skillAnimationManager.playDiscardAnimation(card, playerOrElement, duration);
    }

    animateDiscardCardFaceDown(card, playerOrElement, duration = 800) {
        // 统一入口：委托给 SkillAnimationManager.playDiscardAnimation（faceDown 模式）
        // 原实现为 Game.js 内裸 DOM 代码，未注册 AnimationManager，且与 playDiscardAnimation 逻辑重复
        return this.game.skillAnimationManager.playDiscardAnimation(card, playerOrElement, duration, true);
    }

    async animateCardTransfer(card, fromPlayer, toPlayer) {
        return this.game.skillAnimationManager.playCardTransferAnimation(card, fromPlayer, toPlayer);
    }

    async animateCardTransferFaceDown(card, fromPlayer, toPlayer) {
        return this.game.skillAnimationManager.playCardTransferFaceDownAnimation(card, fromPlayer, toPlayer);
    }

    async showCardUseAnimation(card, playerElement) {
        const g = this.game;
        return g.animateCardFly(card, playerElement, null, 1000);
    }

    async showCardToDiscardAnimation(card, fromElement) {
        const g = this.game;
        const discardArea = document.getElementById('discard-area');
        return g.animateCardFly(card, fromElement, discardArea, 1000);
    }

    async animateResponseCard(card, sourcePlayer) {
        const g = this.game;
        const playerElement = g.getPlayerElement(sourcePlayer);
        
        if (!playerElement) return;
        
        const enrichedCard = g._enrichCardForAnimation(card);
        await g.animateCardFly(enrichedCard, playerElement, null, 1000, [], sourcePlayer);
        g.clearTargetLines();
    }

    renderOpponentHand(player) {
        const g = this.game;
        const handCount = player.handCardCount !== undefined ? player.handCardCount : (player.hand ? player.hand.length : 0);

        if (handCount === 0) {
            return `
                <div class="opponent-hand"></div>
                <div class="opponent-card-count">手牌: 0</div>
            `;
        }

        if (g.testMode) {
            const displayCount = Math.min(player.hand ? player.hand.length : 0, 10);
            let cardsHtml = '';
            for (let i = 0; i < displayCount; i++) {
                const card = player.hand[i];
                const suitColor = card.suit.color;
                cardsHtml += `<div class="opponent-card-front" style="background: rgba(245,240,220,0.9); border: none; color: ${suitColor}; font-size: 10px; display: flex; flex-direction: column; justify-content: center; align-items: center; line-height: 1.2;">
                    <span style="font-size: 9px;">${card.suit.name}${card.rank}</span>
                    <span style="font-weight: bold;">${card.name}</span>
                </div>`;
            }
            if (handCount > 10) {
                cardsHtml += `<div class="opponent-card-front" style="background: rgba(245,240,220,0.9); border: none; color: #8b4513; font-size: 10px; display: flex; justify-content: center; align-items: center;">+${handCount - 10}</div>`;
            }
            return `
                <div class="opponent-hand test-mode">
                    ${cardsHtml}
                </div>
                <div class="opponent-card-count" style="color: #ffa500;">[测试] 手牌: ${handCount}</div>
            `;
        }

        const displayCount = Math.min(handCount, 10);
        let cardsHtml = '';
        for (let i = 0; i < displayCount; i++) {
            cardsHtml += '<div class="opponent-card-back"></div>';
        }

        return `
            <div class="opponent-hand">
                ${cardsHtml}
            </div>
            <div class="opponent-card-count">手牌: ${handCount}</div>
        `;
    }

    _buildHeroBackgroundHtml(player, isSelf) {
        const g = this.game;
        const config = GAME_CONSTANTS.PLAYER_PANEL_STYLE;
        const defaultHero = config.defaultDarkHero || 'images/heroes/wujiangbeimian.jpg';

        if (!config.heroImageEnabled) {
            return '';
        }

        const factionClass = player.faction ? `faction-${player.faction}` : '';
        const opacity = config.heroImageOpacity || 0.5;

        if (player.isDualHeroMode) {
            const heroInfo = player.getHeroInfoForDisplay(isSelf);
            const primaryHero = heroInfo.primary;
            const secondaryHero = heroInfo.secondary;

            const primaryImg = g._normalizePath(
                (primaryHero.revealed || isSelf) && primaryHero.data && primaryHero.data.avatar
                    ? primaryHero.data.avatar
                    : defaultHero
            );
            const secondaryImg = g._normalizePath(
                (secondaryHero.revealed || isSelf) && secondaryHero.data && secondaryHero.data.avatar
                    ? secondaryHero.data.avatar
                    : defaultHero
            );



            const html = `<div class="hero-background-layer" style="position:absolute;top:0;left:0;right:0;bottom:0;display:flex;z-index:0;pointer-events:none;opacity:${opacity};"><div class="hero-bg-primary ${primaryHero.revealed || isSelf ? '' : 'hero-background-default'}" style="flex:1;background-image:url('${primaryImg}');background-size:cover;background-position:center;background-repeat:no-repeat;"></div><div class="hero-bg-secondary ${secondaryHero.revealed || isSelf ? '' : 'hero-background-default'}" style="flex:1;background-image:url('${secondaryImg}');background-size:cover;background-position:center;background-repeat:no-repeat;"></div></div><div class="faction-gradient-layer ${factionClass}" style="position:absolute;top:0;left:0;right:0;bottom:0;z-index:1;pointer-events:none;opacity:0.15;"></div><div class="hero-vignette-layer" style="position:absolute;top:0;left:0;right:0;bottom:0;background:radial-gradient(ellipse at center,transparent 40%,rgba(0,0,0,0.5) 100%);z-index:1;pointer-events:none;"></div>`;
            return html;
        } else {
            const heroAvatar = g._normalizePath(player.hero && player.hero.avatar ? player.hero.avatar : defaultHero);

            const html = `<div class="hero-background-layer" style="position:absolute;top:0;left:0;right:0;bottom:0;background-image:url('${heroAvatar}');background-size:cover;background-position:center;background-repeat:no-repeat;opacity:${opacity};z-index:0;pointer-events:none;"></div><div class="faction-gradient-layer ${factionClass}" style="position:absolute;top:0;left:0;right:0;bottom:0;z-index:1;pointer-events:none;opacity:0.15;"></div><div class="hero-vignette-layer" style="position:absolute;top:0;left:0;right:0;bottom:0;background:radial-gradient(ellipse at center,transparent 40%,rgba(0,0,0,0.5) 100%);z-index:1;pointer-events:none;"></div>`;
            return html;
        }
    }

    _buildEquipsHtml(player, isSelf) {
        const g = this.game;
        let equipsHtml = '';
        ['weapon', 'armor', 'horseMinus', 'horsePlus'].forEach((slot) => {
            const equip = player.equips[slot];
            const slotName = { weapon: '武', armor: '防', horseMinus: '-1', horsePlus: '+1' }[slot];
            
            const isHumanPlayer = g.humanPlayer && player.id === g.humanPlayer.id;
            const canUseZhangba = equip && equip.key === 'zhangba' && isHumanPlayer &&
                                  g.phase === 'play' && player.hand.length >= 2 && player.canUseSha();
            
            if (equip) {
                let equipClasses = 'equip-slot filled';
                let onclick = '';
                let clickHandler = '';
                if (equip.key === 'zhangba' && isHumanPlayer && g.phase === 'play') {
                    if (canUseZhangba) {
                        equipClasses += ' zhangba-active';
                        onclick = ` onclick="game.useZhangba('${player.id}')"`;
                    } else {
                        equipClasses += ' zhangba-inactive';
                        clickHandler = ` onclick="game.showEquipDetail('${player.id}', '${slot}')"`;
                    }
                } else {
                    clickHandler = ` onclick="game.showEquipDetail('${player.id}', '${slot}')"`;
                }
                equipsHtml += `<div class="${equipClasses}" title="${equip.name || '未知'}"${onclick}${clickHandler}>${(equip.name || '?')[0]}</div>`;
            } else {
                equipsHtml += `<div class="equip-slot">${slotName}</div>`;
            }
        });
        return equipsHtml;
    }

    _buildJudgingHtml(player) {
        const g = this.game;
        if (!player.judging || player.judging.length === 0) return '';
        let judgingHtml = '<div class="judging-area">';
        player.judging.forEach(card => {
            if (!card) return;
            let cardClass = 'judging-card';
            let cardText = card.name ? card.name[0] : '?';
            const suitName = card.suit && typeof card.suit === 'object' ? card.suit.name : '';
            const rank = card.rank || '';
            const suitRankText = suitName && rank ? `${suitName}${rank}` : '';
            
            if (card.key === 'lebusishu') {
                cardClass += ' judging-lebusishu';
            } else if (card.key === 'bingliang') {
                cardClass += ' judging-bingliang';
            } else if (card.key === 'shandian') {
                cardClass += ' judging-shandian';
                cardText = '闪电';
            }
            
            const titleParts = [card.name || '未知'];
            if (suitRankText) titleParts.push(suitRankText);
            const titleText = titleParts.join(' ');
            judgingHtml += `<div class="${cardClass}" title="${titleText}">${suitRankText ? `<span class="judging-card-suitrank">${suitRankText}</span>` : ''}<span class="judging-card-name">${cardText}</span></div>`;
        });
        judgingHtml += '</div>';
        return judgingHtml;
    }

    _buildSkillsHtml(player, isSelf) {
        const g = this.game;
        // 双将模式下显示已亮将的技能 + 未亮将的可主动发动技能（转化技/主动技/可主动亮将锁定技）
        // 未亮将的可发动技能按钮显示为 skill-revealable 样式，点击触发亮将询问（不绕过亮将机制）
        // 转化技：isConvert && activatable（武圣/龙胆/奇袭/连环）
        // 主动技：trigger === 'phaseUse'（仁德/制衡/反间/苦肉等）
        // 可主动亮将锁定技：manualReveal === true（马术：玩家可主动点击亮将，无主动效果）
        // 其他被动技/锁定技未亮将时不显示（无法主动发动，无需亮将询问）
        // 复用 _getDisplaySkillsForRender 公共辅助函数，与 _getSkillsKey 缓存 key 保持一致
        const displaySkills = g._getDisplaySkillsForRender(player, isSelf);
        if (displaySkills.length === 0) return '';
        
        let primarySkills = [];
        let secondarySkills = [];
        
        if (player.isDualHeroMode) {
            displaySkills.forEach((skill) => {
                const originalIndex = player.skills.indexOf(skill);
                if (skill.slot === HERO_SLOT.SECONDARY) {
                    secondarySkills.push({ skill, index: originalIndex });
                } else {
                    primarySkills.push({ skill, index: originalIndex });
                }
            });
        } else {
            player.skills.forEach((skill, index) => {
                primarySkills.push({ skill, index });
            });
        }
        
        const renderSkillItem = (skill, skillIndex) => {
            if (!skill) return '';
            const skillType = skill.type || 'passive';
            const skillTrigger = skill.trigger || '';

            // 技能按钮可用性判定（责权：UI 只负责按状态渲染，具体发动校验仍在 Game.activateSkill）
            // 1. 响应模式转化技能：_responseHandSelect 上下文中该技能可转化 → 高亮可点击（切换手牌区可选牌池）
            //    - 已亮将的转化技：convertGroups[skill.id] 存在 → skill-response-active 高亮
            //    - 未亮将的转化技：revealableConverts[skill.id] 存在 → skill-response-active + skill-revealable 高亮（点击触发亮将询问）
            // 2. 主动发动类技能（phaseUse 传统主动技 / activatable 转化技）：仅在自己的出牌阶段且不在响应流程中才可点击
            //    - 已亮将：skill-activatable 绿色高亮
            //    - 未亮将：skill-activatable + skill-revealable 绿色高亮 + "亮将"角标（点击触发亮将询问）
            // 3. 可主动亮将锁定技（manualReveal=true，如马术）：仅在自己的出牌阶段可点击，点击触发亮将
            //    - 渲染为 skill-activatable + skill-revealable + "亮将"按钮（与未亮将主动技视觉一致）
            // 4. 其余情况（他人回合 / 非出牌阶段 / 响应中）：渲染为禁用态，不可点击、点击无效果
            const SkillConvertHelper = (typeof window !== 'undefined' && window.SkillConvertHelper) || {};
            const isRevealable = !!(SkillConvertHelper.isConvertSkillRevealable
                ? SkillConvertHelper.isConvertSkillRevealable(player, skill)
                : (player.isDualHeroMode && skill.hidden && skill.isConvert && skill.activatable));
            // 未亮将的主动技（非转化技）也需高亮显示，点击触发亮将询问
            const isRevealableActive = !!(player.isDualHeroMode && skill.hidden && skillTrigger === 'phaseUse' && !player.isAI);
            // 2026-07-24 新增：未亮将的可主动亮将锁定技（如马术）也需高亮显示，点击触发亮将
            const isManualRevealable = !!(player.isDualHeroMode && skill.hidden && skill.manualReveal === true && !player.isAI);

            const responseCtx = g._responseHandSelect;
            const isResponseConvertAvailable = !!(responseCtx
                && skill.activatable && skill.isConvert
                && (responseCtx.convertGroups[skill.id] || (isRevealable && responseCtx.revealableConverts?.[skill.id])));
            const currentPlayer = g.players[g.currentPlayerIndex];
            const isMyPlayPhase = isSelf && currentPlayer === player && g.phase === 'play' && !responseCtx;
            const isActiveSkill = (skillTrigger === 'phaseUse' || skill.activatable) && !player.isAI;
            const isUsed = skill.used >= (skill.limit || Infinity);
            const isLimited = skillType === 'limited';
            // 未亮将的可发动技能在自己的出牌阶段也需高亮可点击（触发亮将询问）
            const canActivateNow = isActiveSkill && isMyPlayPhase && !isUsed;
            // 可主动亮将锁定技在自己的出牌阶段可点击（触发亮将）
            const canRevealNow = isManualRevealable && isMyPlayPhase;

            let btnText = isLimited ? '限定' : '发动';
            let usedLabel = '';
            if (isUsed) {
                usedLabel = `<span class="used-label">已使用</span>`;
            }

            let skillHiddenClass = '';
            if (player.isDualHeroMode && skill.hidden) {
                skillHiddenClass = ' skill-hidden';
            }
            // 未亮将的可发动技能（转化技/主动技/可主动亮将锁定技）添加 skill-revealable 类（显示"亮将"角标）
            let skillRevealableClass = (isRevealable || isRevealableActive || isManualRevealable) ? ' skill-revealable' : '';

            let skillUsedClass = isUsed ? ' skill-used' : '';
            let skillLimitedClass = isLimited ? ' skill-limited' : '';

            // 响应模式下转化技能按钮：高亮可点击（复用技能面板已有按钮）
            if (isResponseConvertAvailable) {
                const isActivated = responseCtx.activeSkillId === skill.id;
                const activeClass = isActivated ? ' skill-response-activated' : ' skill-response-active';
                const actionLabel = isActivated ? '取消' : '发动';
                return `
                    <div class="skill-item ${skillType} skill-activatable${activeClass}${skillRevealableClass}${skillHiddenClass}" title="${skill.description}" onclick="event.stopPropagation(); game.activateSkill('${player.id}', ${skillIndex})">
                        <span class="skill-name">${skill.name}</span>
                        <span class="skill-action">${actionLabel}</span>
                    </div>
                `;
            }

            // 2026-07-24 新增：可主动亮将锁定技（如马术）渲染为"亮将"按钮
            // 视觉与未亮将主动技一致（skill-activatable + skill-revealable），按钮文字为"亮将"
            // 点击走 activateSkill 入口（服务端识别 manualReveal 仅亮将不触发效果）
            if (isManualRevealable) {
                if (canRevealNow) {
                    return `
                        <div class="skill-item ${skillType} skill-activatable${skillRevealableClass}${skillHiddenClass}" title="${skill.description}" onclick="event.stopPropagation(); game.activateSkill('${player.id}', ${skillIndex})">
                            <span class="skill-name">${skill.name}</span>
                            <span class="skill-action">亮将</span>
                        </div>
                    `;
                }
                // 非自己出牌阶段：渲染为禁用态
                return `
                    <div class="skill-item ${skillType} skill-disabled${skillHiddenClass}" title="${skill.description}">
                        <span class="skill-name">${skill.name}</span>
                        <span class="skill-action">亮将</span>
                    </div>
                `;
            }

            // 主动发动类技能：渲染为按钮；可用时可点击，不可用时禁用态（不可点击、点击无效果）
            if (isActiveSkill) {
                if (canActivateNow) {
                    return `
                        <div class="skill-item ${skillType} skill-activatable${skillLimitedClass}${skillRevealableClass}${skillHiddenClass}" title="${skill.description}" onclick="event.stopPropagation(); game.activateSkill('${player.id}', ${skillIndex})">
                            <span class="skill-name">${skill.name}</span>
                            <span class="skill-action">${btnText}</span>
                        </div>
                    `;
                }
                return `
                    <div class="skill-item ${skillType} skill-disabled${skillLimitedClass}${skillHiddenClass}${skillUsedClass}" title="${skill.description}">
                        <span class="skill-name">${skill.name}${usedLabel}</span>
                        <span class="skill-action">${isUsed ? '已用' : btnText}</span>
                    </div>
                `;
            }

            // 被动 / 锁定 / 其他技能：仅展示
            return `
                <div class="skill-item ${skillType}${skillUsedClass}${skillLimitedClass}${skillHiddenClass}" title="${skill.description}">
                    <span class="skill-name">${skill.name}${usedLabel}</span>
                </div>
            `;
        };
        
        let skillsHtml = '';
        if (player.isDualHeroMode && (primarySkills.length > 0 || secondarySkills.length > 0)) {
            skillsHtml = `<div class="skill-area dual-hero-skills">`;
            skillsHtml += `<div class="skill-column primary-skills">`;
            primarySkills.forEach(({ skill, index }) => {
                skillsHtml += renderSkillItem(skill, index);
            });
            skillsHtml += `</div>`;
            if (secondarySkills.length > 0) {
                skillsHtml += `<div class="skill-column secondary-skills">`;
                secondarySkills.forEach(({ skill, index }) => {
                    skillsHtml += renderSkillItem(skill, index);
                });
                skillsHtml += `</div>`;
            }
            skillsHtml += `</div>`;
        } else {
            skillsHtml = `<div class="skill-area">`;
            primarySkills.forEach(({ skill, index }) => {
                skillsHtml += renderSkillItem(skill, index);
            });
            skillsHtml += `</div>`;
        }
        return skillsHtml;
    }

    _buildRoleBadgeHtml(player, isSelf) {
        const g = this.game;
        if (g.gameMode === '2v2' && player.role && player.team) {
            const teamClass = player.team === 'blue' ? 'team-blue' : 'team-red';
            const teamName = player.team === 'blue' ? '蓝队' : '红队';
            return ` <span class="role-badge-team ${teamClass}">${teamName}</span>`;
        } else if (g.gameMode === 'identity' && player.role) {
            const roleNames = {
                lord: '主公',
                loyalist: '忠臣',
                rebel: '反贼',
                traitor: '内奸'
            };
            const roleClasses = {
                lord: 'role-lord',
                loyalist: 'role-loyalist',
                rebel: 'role-rebel',
                traitor: 'role-traitor'
            };
            const showRole = player.role === 'lord' || player.isDead || g.gameState === 'ended' || g.testMode || isSelf;
            if (showRole) {
                return ` <span class="role-badge ${roleClasses[player.role]}">${roleNames[player.role]}</span>`;
            } else if (player.roleMark) {
                return ` <span class="role-badge ${roleClasses[player.roleMark]} role-badge-mark" onclick="game.showRoleMarkSelector('${player.id}', event)" title="点击修改身份标记">${roleNames[player.roleMark]}</span>`;
            } else {
                return ` <span class="role-badge-unknown" onclick="game.showRoleMarkSelector('${player.id}', event)" title="点击标记身份">?</span>`;
            }
        }
        return '';
    }

    /**
     * 构建 2v2 队伍角标 HTML（Bug3 修复：增强分队辨识度）
     * 设计：在玩家面板右上角添加队伍图标（盾/剑），让分队一目了然。
     * 复用：颜色和图标符号从 UIStyleConfig.TEAM.colors 读取，不硬编码。
     * @param {Player} player - 玩家对象
     * @returns {string} 角标 HTML 字符串（非 2v2 模式或无队伍时返回空字符串）
     */
    _buildTeamCornerMarkHtml(player) {
        const g = this.game;
        if (g.gameMode !== '2v2' || !player.team) return '';
        // 复用 UIStyleConfig.TEAM 配置（单一数据源）
        const teamColor = (typeof UIStyleConfig !== 'undefined' && UIStyleConfig.TEAM)
            ? UIStyleConfig.TEAM.getTeamColor(player.team)
            : null;
        const teamClass = player.team === 'blue' ? 'team-blue' : 'team-red';
        const icon = teamColor ? teamColor.icon : (player.team === 'blue' ? '盾' : '剑');
        return `<div class="team-corner-mark ${teamClass}">${icon}</div>`;
    }

    /**
     * 播放游戏结束动画（胜利/失败全屏动画）
     * 动画结束后才显示结算页面
     */
    _playGameEndAnimation(isVictory) {
        return new Promise((resolve) => {
            const duration = (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.GAME_END_ANIMATION_DURATION) || 2500;

            let overlay = document.getElementById('game-end-animation-overlay');
            if (!overlay) {
                overlay = document.createElement('div');
                overlay.id = 'game-end-animation-overlay';
                document.body.appendChild(overlay);
            }

            const textClass = isVictory ? 'victory' : 'defeat';
            const mainText = isVictory ? '胜利' : '失败';
            const subtitle = isVictory ? 'Victory' : 'Defeat';

            overlay.innerHTML = `
                <div class="game-end-animation-text ${textClass}">${mainText}</div>
                <div class="game-end-animation-subtitle">${subtitle}</div>
            `;

            overlay.classList.remove('fading');
            overlay.classList.add('active');

            // 动画展示后淡出，然后 resolve
            setTimeout(() => {
                overlay.classList.remove('active');
                overlay.classList.add('fading');
                setTimeout(() => {
                    overlay.classList.remove('fading');
                    overlay.style.display = 'none';
                    resolve();
                }, 600);
            }, duration);
        });
    }

    async renderGameOverScreen(title, message, isVictory, winners, roleNames = null) {
        const g = this.game;
        if (isVictory) {
            soundManager.playVictory();
        } else if (g.humanPlayer && g.humanPlayer.isDead) {
            soundManager.playDefeat();
        }

        // 播放游戏结束动画，动画结束后才显示结算页面
        await this._playGameEndAnimation(isVictory);

        const mvp = g.calculateMVP();
        const hasMvp = mvp && mvp.player;
        
        // 辅助函数：获取玩家头像HTML（支持单双武将模式）
        const getAvatarHtml = (player, className) => {
            // 双武将模式
            if (player.isDualHeroMode && player.heroes && player.heroes.length >= 2) {
                const primaryHero = player.getPrimaryHero();
                const secondaryHero = player.getSecondaryHero();
                
                const primaryAvatar = primaryHero && primaryHero.data && primaryHero.data.avatar ? primaryHero.data.avatar : null;
                const secondaryAvatar = secondaryHero && secondaryHero.data && secondaryHero.data.avatar ? secondaryHero.data.avatar : null;
                
                const primaryName = primaryHero && primaryHero.data ? primaryHero.data.name : player.name[0];
                const secondaryName = secondaryHero && secondaryHero.data ? secondaryHero.data.name : '?';
                
                // 双武将头像容器
                return `
                    <div class="${className} dual-hero-avatar-gameover">
                        <div class="dual-hero-primary">
                            ${primaryAvatar ? 
                                `<img src="${primaryAvatar}" alt="${primaryName}" onerror="g.style.display='none'; g.nextElementSibling.style.display='flex';"><div class="avatar-fallback" style="display:none;">${primaryName[0]}</div>` : 
                                `<div class="avatar-fallback">${primaryName[0]}</div>`
                            }
                        </div>
                        <div class="dual-hero-secondary">
                            ${secondaryAvatar ? 
                                `<img src="${secondaryAvatar}" alt="${secondaryName}" onerror="g.style.display='none'; g.nextElementSibling.style.display='flex';"><div class="avatar-fallback" style="display:none;">${secondaryName[0]}</div>` : 
                                `<div class="avatar-fallback">${secondaryName[0]}</div>`
                            }
                        </div>
                    </div>
                `;
            }
            
            // 单武将模式
            const avatarUrl = player.hero && player.hero.avatar ? player.hero.avatar : null;
            if (avatarUrl) {
                return `<img src="${avatarUrl}" class="${className}" alt="${player.name}" onerror="g.style.display='none'; g.nextElementSibling.style.display='flex';"><div class="${className} avatar-fallback" style="display:none; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); align-items:center; justify-content:center; color:white; font-weight:bold;">${player.name[0]}</div>`;
            }
            return `<div class="${className}" style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); display:flex; align-items:center; justify-content:center; color:white; font-weight:bold;">${player.name[0]}</div>`;
        };
        
        // 生成获胜者展示区
        const winnersShowcaseHtml = (winners || []).filter(w => w).map(w => {
            const roleLabel = roleNames ? roleNames[w.role] : (w.role || g.getFactionName(w.faction));
            const avatarHtml = getAvatarHtml(w, 'winner-showcase-avatar');
            return `
                <div class="winner-showcase-item">
                    ${avatarHtml}
                    <div class="winner-showcase-name">${w.name}</div>
                    <div class="winner-showcase-role">${roleLabel}</div>
                </div>
            `;
        }).join('');
        
        // 生成玩家结果列表
        const resultsHtml = g.players.map(p => {
            const isWinner = winners.some(w => w === p);
            const winnerClass = isWinner ? 'winner' : '';
            const deadClass = p.isDead ? 'dead' : '';
            const roleLabel = roleNames ? roleNames[p.role] : (p.role || g.getFactionName(p.faction));
            const avatarHtml = getAvatarHtml(p, 'player-result-avatar');
            const stats = p.stats || { kills: 0, damageDealt: 0, cardsUsed: 0 };
            
            return `
                <div class="player-result-row ${winnerClass} ${deadClass}">
                    <div class="player-result-info">
                        ${avatarHtml}
                        <span class="player-result-name">${p.name}</span>
                        <span class="player-result-role">${roleLabel}</span>
                    </div>
                    <div class="player-result-stats">
                        ${stats.kills > 0 ? `<span>⚔️ ${stats.kills}</span>` : ''}
                        <span>💔 ${stats.damageDealt}</span>
                        <span>🎴 ${stats.cardsUsed}</span>
                    </div>
                </div>
            `;
        }).join('');
        
        // 生成MVP展示区
        const mvpRoleLabel = hasMvp ? (roleNames ? roleNames[mvp.player.role] : (mvp.player.role || g.getFactionName(mvp.player.faction))) : '';
        const mvpAvatarHtml = hasMvp ? getAvatarHtml(mvp.player, 'mvp-avatar') : '';
        
        // 计算游戏总结数据
        const totalRounds = g.turnCount;
        const totalKills = g.players.reduce((sum, p) => sum + ((p.stats && p.stats.kills) || 0), 0);
        const totalDamage = g.players.reduce((sum, p) => sum + ((p.stats && p.stats.damageDealt) || 0), 0);
        
        let screen = document.getElementById('game-over-screen');
        if (!screen) {
            screen = document.createElement('div');
            screen.id = 'game-over-screen';
            document.body.appendChild(screen);
        }
        
        const titleClass = isVictory ? 'victory' : (g.humanPlayer && g.humanPlayer.isDead ? 'defeat' : '');
        
        screen.innerHTML = `
            <div class="game-over-container">
                <div class="game-over-title ${titleClass}">${title}</div>
                <div class="winner-display">${message}</div>
                
                <div class="winners-showcase">
                    ${winnersShowcaseHtml}
                </div>
                
                <div class="mvp-section">
                    ${hasMvp ? `
                    <div class="mvp-title">🏆 本场 MVP</div>
                    <div class="mvp-content">
                        ${mvpAvatarHtml}
                        <div class="mvp-info">
                            <div class="mvp-name">${mvp.player.name}</div>
                            <div class="mvp-role">${mvpRoleLabel}</div>
                            <div class="mvp-score">${mvp.score} 分</div>
                            <div class="mvp-stats">
                                <span>⚔️ ${mvp.player.stats.kills}</span>
                                <span>💔 ${mvp.player.stats.damageDealt}</span>
                                <span>🎴 ${mvp.player.stats.cardsUsed}</span>
                            </div>
                        </div>
                    </div>
                </div>
                ` : ''}
                
                <div class="game-over-results">
                    ${resultsHtml}
                </div>
                
                <div class="game-over-summary">
                    <div class="summary-item">
                        <span class="label">轮</span>
                        <span class="value">${totalRounds}</span>
                    </div>
                    <div class="summary-item">
                        <span class="label">击杀</span>
                        <span class="value">${totalKills}</span>
                    </div>
                    <div class="summary-item">
                        <span class="label">伤害</span>
                        <span class="value">${totalDamage}</span>
                    </div>
                </div>
                
                <button class="restart-btn" onclick="location.reload()">重新开始</button>
            </div>
        `;
        
        screen.style.display = 'flex';
        g.updateUI();
    }

    calculateMVP() {
        const g = this.game;
        // MVP评分规则：
        // 击杀：30分/个
        // 造成伤害：2分/点
        // 使用卡牌：3分/张
        // 摸牌数：1分/张
        // 治疗量：5分/点
        
        let maxScore = 0;
        let mvpPlayer = null;
        
        g.players.forEach(p => {
            const score = 
                p.stats.kills * 30 +
                p.stats.damageDealt * 2 +
                p.stats.cardsUsed * 3 +
                p.stats.cardsDrawn * 1 +
                p.stats.healsGiven * 5;
            
            if (score > maxScore) {
                maxScore = score;
                mvpPlayer = p;
            }
        });
        
        return { player: mvpPlayer, score: maxScore };
    }

    async showDamage(player, amount, damageType) {
        // 致死伤害也播放一次飘字（playDamageAnimation 内部对已死亡玩家跳过震动）
        soundManager.playDamage();
        return this.game.skillAnimationManager.playDamageAnimation(player, amount, damageType);
    }

    showHeal(player, amount) {
        soundManager.playHeal();
        return this.game.skillAnimationManager.playHealAnimation(player, amount);
    }

    showCardDisplay(options = {}) {
        const g = this.game;
        const {
            cards = [],
            title = '卡牌展示',
            cardOwners = {},
            currentPlayerId = null,
            isMyTurn = false,
            onCardSelect = null,
            onConfirm = null,
            mode = 'select',
            autoAssignedPlayerId = null
        } = options;

        let displayArea = document.getElementById('card-display-area');

        if (!displayArea) {
            displayArea = document.createElement('div');
            displayArea.id = 'card-display-area';
            displayArea.className = 'card-display-area';
            document.body.appendChild(displayArea);
        }

        // 取消上一轮关闭动画的延时（如果存在），保证重开能立即可见
        if (displayArea._closeTimeout) {
            clearTimeout(displayArea._closeTimeout);
            displayArea._closeTimeout = null;
        }

        displayArea.innerHTML = '';
        displayArea._cards = cards;
        displayArea._selectedCard = null;
        displayArea._onConfirm = onConfirm;
        displayArea._onCardSelect = onCardSelect;

        const titleEl = document.createElement('div');
        titleEl.className = 'card-display-title';
        titleEl.textContent = title;
        displayArea.appendChild(titleEl);

        const statusEl = document.createElement('div');
        statusEl.className = 'card-display-status';
        if (isMyTurn) {
            statusEl.textContent = '请选择一张卡牌';
            statusEl.style.color = '#ffd700';
        } else if (currentPlayerId) {
            const player = g.players.find(p => p && p.id === currentPlayerId);
            statusEl.textContent = player ? `等待 ${player.name} 选择...` : '等待其他玩家选择...';
            statusEl.style.color = '#aaa';
        } else {
            statusEl.textContent = '等待中...';
            statusEl.style.color = '#aaa';
        }
        displayArea.appendChild(statusEl);

        const cardsContainer = document.createElement('div');
        cardsContainer.className = 'card-display-cards';
        displayArea.appendChild(cardsContainer);

        cards.forEach((card, index) => {
            const cardEl = document.createElement('div');
            const ownerId = cardOwners[card.id];
            const owner = ownerId ? g.players.find(p => p && (p.id === ownerId || p.id === ownerId.id)) : null;
            const isAutoAssigned = autoAssignedPlayerId && ownerId === autoAssignedPlayerId;
            const isSelected = !!ownerId;

            cardEl.className = `card-display-card ${card.suit?.class || ''} ${isSelected ? 'selected' : ''} ${isMyTurn && !isSelected ? 'selectable' : ''}`;
            cardEl.dataset.cardId = card.id;
            cardEl.style.animationDelay = `${index * 0.1}s`;

            let ownerLabel = '';
            if (owner) {
                ownerLabel = `<div class="card-display-card-owner ${isAutoAssigned ? 'auto-assigned' : ''}">${owner.name}${isAutoAssigned ? '(自动)' : ''}</div>`;
            }

            cardEl.innerHTML = this.renderCardFront(card) + ownerLabel;

            if (isMyTurn && !isSelected && onCardSelect) {
                cardEl.onclick = () => {
                    cardsContainer.querySelectorAll('.card-display-card').forEach(el => {
                        el.classList.remove('highlighted');
                    });
                    cardEl.classList.add('highlighted');
                    displayArea._selectedCard = card;
                    onCardSelect(card);
                    const confirmBtn = displayArea.querySelector('.card-display-confirm-btn');
                    if (confirmBtn) {
                        confirmBtn.disabled = false;
                        confirmBtn.classList.add('active');
                    }
                };
            }

            cardsContainer.appendChild(cardEl);
        });

        if (mode === 'select' && isMyTurn) {
            const confirmBtn = document.createElement('button');
            confirmBtn.className = 'card-display-confirm-btn';
            confirmBtn.textContent = '确认选择';
            confirmBtn.disabled = true;
            confirmBtn.onclick = () => {
                if (displayArea._selectedCard && displayArea._onConfirm) {
                    displayArea._onConfirm(displayArea._selectedCard);
                }
            };
            displayArea.appendChild(confirmBtn);
        }

        displayArea.style.display = 'flex';
        setTimeout(() => {
            displayArea.classList.add('show');
        }, 50);

        return displayArea;
    }

    updateCardDisplay(options = {}) {
        const g = this.game;
        const {
            cardOwners = {},
            currentPlayerId = null,
            statusMessage = null,
            isMyTurn = false,
            onCardSelect = null,
            onConfirm = null,
            autoAssignedPlayerId = null
        } = options;

        const displayArea = document.getElementById('card-display-area');
        if (!displayArea) return;

        // 取消上一轮关闭延时并确保元素处于可见状态（与 closeCardDisplay 配对）
        if (displayArea._closeTimeout) {
            clearTimeout(displayArea._closeTimeout);
            displayArea._closeTimeout = null;
        }
        displayArea.style.display = 'flex';
        displayArea.classList.add('show');

        const cards = displayArea._cards || [];

        const statusEl = displayArea.querySelector('.card-display-status');
        if (statusEl) {
            if (statusMessage) {
                statusEl.textContent = statusMessage;
                statusEl.style.color = '#aaa';
            } else if (isMyTurn) {
                statusEl.textContent = '请选择一张卡牌';
                statusEl.style.color = '#ffd700';
            } else if (currentPlayerId) {
                const player = g.players.find(p => p && p.id === currentPlayerId);
                statusEl.textContent = player ? `等待 ${player.name} 选择...` : '等待其他玩家选择...';
                statusEl.style.color = '#aaa';
            }
        }

        const cardsContainer = displayArea.querySelector('.card-display-cards');
        if (cardsContainer) {
            cardsContainer.innerHTML = '';
            cards.forEach((card, index) => {
                const cardEl = document.createElement('div');
                const ownerId = cardOwners[card.id];
                const owner = ownerId ? g.players.find(p => p && (p.id === ownerId || p.id === ownerId.id)) : null;
                const isAutoAssigned = autoAssignedPlayerId && ownerId === autoAssignedPlayerId;
                const isSelected = !!ownerId;

                cardEl.className = `card-display-card ${card.suit?.class || ''} ${isSelected ? 'selected' : ''} ${isMyTurn && !isSelected ? 'selectable' : ''}`;
                cardEl.dataset.cardId = card.id;

                let ownerLabel = '';
                if (owner) {
                    ownerLabel = `<div class="card-display-card-owner ${isAutoAssigned ? 'auto-assigned' : ''}">${owner.name}${isAutoAssigned ? '(自动)' : ''}</div>`;
                }

                cardEl.innerHTML = this.renderCardFront(card) + ownerLabel;

                if (isMyTurn && !isSelected && onCardSelect) {
                    cardEl.onclick = () => {
                        cardsContainer.querySelectorAll('.card-display-card').forEach(el => {
                            el.classList.remove('highlighted');
                        });
                        cardEl.classList.add('highlighted');
                        displayArea._selectedCard = card;
                        onCardSelect(card);
                        const confirmBtn = displayArea.querySelector('.card-display-confirm-btn');
                        if (confirmBtn) {
                            confirmBtn.disabled = false;
                            confirmBtn.classList.add('active');
                        }
                    };
                }

                cardsContainer.appendChild(cardEl);
            });
        }

        let confirmBtn = displayArea.querySelector('.card-display-confirm-btn');
        if (isMyTurn && onConfirm) {
            displayArea._onConfirm = onConfirm;
            if (!confirmBtn) {
                confirmBtn = document.createElement('button');
                confirmBtn.className = 'card-display-confirm-btn';
                confirmBtn.textContent = '确认选择';
                confirmBtn.disabled = true;
                confirmBtn.onclick = () => {
                    if (displayArea._selectedCard && displayArea._onConfirm) {
                        displayArea._onConfirm(displayArea._selectedCard);
                    }
                };
                displayArea.appendChild(confirmBtn);
            } else {
                confirmBtn.style.display = '';
                confirmBtn.disabled = true;
                confirmBtn.classList.remove('active');
            }
        } else if (confirmBtn) {
            confirmBtn.style.display = 'none';
        }
    }

    closeCardDisplay() {
        return this.game.skillAnimationManager.playCardDisplayCloseAnimation();
    }

    enableCardDisplayConfirm() {
        const g = this.game;
        const displayArea = document.getElementById('card-display-area');
        if (displayArea) {
            const confirmBtn = displayArea.querySelector('.card-display-confirm-btn');
            if (confirmBtn) {
                confirmBtn.disabled = false;
                confirmBtn.classList.add('active');
            }
        }
    }

    showEquipDetail(playerId, slot) {
        const g = this.game;
        if (typeof playerId === 'string' && !isNaN(Number(playerId))) {
            playerId = parseInt(playerId);
        }
        const player = g.players.find(p => p.id === playerId);
        if (!player) return;
        
        const equip = player.equips[slot];
        if (!equip) return;
        
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        overlay.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: rgba(0,0,0,0.7);
            display: flex;
            justify-content: center;
            align-items: center;
            z-index: 2000;
        `;
        
        const dialog = document.createElement('div');
        dialog.style.cssText = `
            background: linear-gradient(145deg, #2c1810, #1a0f08);
            border: 3px solid #d4af37;
            border-radius: 15px;
            padding: 25px;
            min-width: 280px;
            max-width: 350px;
            text-align: center;
        `;
        
        const slotNames = {
            weapon: '武器',
            armor: '防具',
            horseMinus: '进攻马 (-1马)',
            horsePlus: '防御马 (+1马)'
        };
        
        const suitColors = {
            'spade': '#2c3e50',
            'heart': '#e74c3c',
            'club': '#2c3e50',
            'diamond': '#e74c3c'
        };
        
        const title = document.createElement('div');
        title.textContent = slotNames[slot] || '装备';
        title.style.cssText = `
            color: #ffd700;
            font-size: 16px;
            font-weight: bold;
            margin-bottom: 15px;
            padding-bottom: 10px;
            border-bottom: 1px solid #d4af37;
        `;
        dialog.appendChild(title);
        
        const cardDisplay = document.createElement('div');
        cardDisplay.style.cssText = `
            background: linear-gradient(145deg, #f5f5dc, #e8dcc0);
            border: 2px solid #8b4513;
            border-radius: 10px;
            padding: 20px;
            margin-bottom: 15px;
            text-align: left;
        `;
        
        const cardHeader = document.createElement('div');
        cardHeader.style.cssText = `
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 10px;
            padding-bottom: 10px;
            border-bottom: 1px solid #8b4513;
        `;
        
        const cardName = document.createElement('span');
        cardName.textContent = equip.name;
        cardName.style.cssText = `
            font-size: 22px;
            font-weight: bold;
            color: #2c1810;
        `;
        
        const cardSuitRank = document.createElement('span');
        cardSuitRank.textContent = `${equip.suit.name}${equip.rank}`;
        const equipSuitCssColor = equip.suit.color === 'red' ? '#e74c3c' : '#2c3e50';
        cardSuitRank.style.cssText = `
            font-size: 18px;
            color: ${equipSuitCssColor};
            font-weight: bold;
        `;
        
        cardHeader.appendChild(cardName);
        cardHeader.appendChild(cardSuitRank);
        cardDisplay.appendChild(cardHeader);
        
        const cardDesc = document.createElement('div');
        cardDesc.textContent = equip.data.description;
        cardDesc.style.cssText = `
            font-size: 14px;
            color: #5c4033;
            line-height: 1.6;
        `;
        cardDisplay.appendChild(cardDesc);
        
        if (slot === 'weapon' && equip.data.range) {
            const rangeInfo = document.createElement('div');
            rangeInfo.textContent = `攻击范围: ${equip.data.range}`;
            rangeInfo.style.cssText = `
                margin-top: 10px;
                padding-top: 10px;
                border-top: 1px dashed #8b4513;
                font-size: 14px;
                color: #8b4513;
                font-weight: bold;
            `;
            cardDisplay.appendChild(rangeInfo);
        }
        
        if (slot === 'horseMinus' || slot === 'horsePlus') {
            const distanceInfo = document.createElement('div');
            distanceInfo.textContent = slot === 'horseMinus' ? '与其他角色计算距离时-1' : '其他角色与你计算距离时+1';
            distanceInfo.style.cssText = `
                margin-top: 10px;
                padding-top: 10px;
                border-top: 1px dashed #8b4513;
                font-size: 14px;
                color: #8b4513;
                font-weight: bold;
            `;
            cardDisplay.appendChild(distanceInfo);
        }
        
        dialog.appendChild(cardDisplay);
        
        const closeBtn = document.createElement('button');
        closeBtn.textContent = '关闭';
        closeBtn.style.cssText = `
            padding: 10px 30px;
            border: 2px solid #d4af37;
            background: linear-gradient(145deg, #8b4513, #5c2e0c);
            color: #ffd700;
            border-radius: 8px;
            cursor: pointer;
            font-size: 14px;
            font-weight: bold;
            transition: all 0.2s;
        `;
        closeBtn.onmouseover = () => {
            closeBtn.style.background = 'linear-gradient(145deg, #a0522d, #8b4513)';
        };
        closeBtn.onmouseout = () => {
            closeBtn.style.background = 'linear-gradient(145deg, #8b4513, #5c2e0c)';
        };
        closeBtn.onclick = () => {
            overlay.remove();
        };
        dialog.appendChild(closeBtn);
        
        overlay.appendChild(dialog);
        document.body.appendChild(overlay);
        
        overlay.onclick = (e) => {
            if (e.target === overlay) {
                overlay.remove();
            }
        };
    }

    clearTip() {
        const g = this.game;
        const tip = document.getElementById('game-tip');
        if (tip) tip.style.display = 'none';
    }

    updateLogUI(entry) {
        const g = this.game;
        if (!entry || !entry.message) return;

        const logContent = document.getElementById('log-content');
        const logModalContent = document.getElementById('log-modal-content');
        const logPreview = document.getElementById('log-preview');

        const time = new Date(entry.timestamp).toLocaleTimeString('zh-CN', { hour12: false });
        let icon = '';

        switch(entry.type) {
            case 'battle': icon = '⚔️'; break;
            case 'skill': icon = '✨'; break;
            case 'card': icon = '🃏'; break;
            case 'system': icon = 'ℹ️'; break;
            case 'damage': icon = '💔'; break;
            case 'heal': icon = '❤️'; break;
        }

        // Check if this entry already exists in UI
        if (logContent) {
            const existingEntries = Array.from(logContent.children);
            const alreadyExists = existingEntries.some(el =>
                el.textContent.includes(entry.message) &&
                el.querySelector('.log-time')?.textContent === `[${time}]`
            );
            if (alreadyExists) return;
        }

        const entryEl = document.createElement('div');
        entryEl.className = `log-entry log-${entry.type || 'system'}`;
        entryEl.innerHTML = `<span class="log-time">[${time}]</span> ${icon} ${entry.message}`;

        if (logContent) {
            if (logContent.firstChild) {
                logContent.insertBefore(entryEl.cloneNode(true), logContent.firstChild);
            } else {
                logContent.appendChild(entryEl.cloneNode(true));
            }
            while (logContent.children.length > 50) {
                logContent.removeChild(logContent.lastChild);
            }
        }

        if (logModalContent) {
            const modalEntry = document.createElement('div');
            modalEntry.className = `log-entry log-${entry.type || 'system'}`;
            modalEntry.innerHTML = `<span class="log-time">[${time}]</span> ${icon} ${entry.message}`;

            if (logModalContent.firstChild) {
                logModalContent.insertBefore(modalEntry, logModalContent.firstChild);
            } else {
                logModalContent.appendChild(modalEntry);
            }
            while (logModalContent.children.length > 200) {
                logModalContent.removeChild(logModalContent.lastChild);
            }
        }

        if (logPreview) {
            logPreview.textContent = entry.message;
        }
    }

    showLogModal() {
        return this.game.skillAnimationManager.playLogModalAnimation(true);
    }

    closeLogModal() {
        return this.game.skillAnimationManager.playLogModalAnimation(false);
    }

    renderHandCards() {
        const g = this.game;
        const handArea = document.getElementById('hand-area');
        handArea.innerHTML = '';

        if (!g.humanPlayer) return;

        let inner = handArea.querySelector('.hand-area-inner');
        if (!inner) {
            inner = document.createElement('div');
            inner.className = 'hand-area-inner';
            handArea.appendChild(inner);
        } else {
            inner.innerHTML = '';
        }

        // 接入 HandAreaModeManager 与 CardPlayabilityChecker
        const modeManager = g.handAreaModeManager;
        // 手牌可能被联机同步整表重建，渲染前清理已失效的选中键，保持选中态与手牌一致
        if (modeManager && typeof modeManager.pruneStaleSelections === 'function') {
            modeManager.pruneStaleSelections();
        }
        const isSelectMode = modeManager && modeManager.isSelectMode();
        const currentPlayer = g.players ? g.players[g.currentPlayerIndex] : null;
        const isMyPlayPhase = currentPlayer && g.humanPlayer && currentPlayer.id === g.humanPlayer.id &&
                              g.gameState === 'playing' && g.phase === 'play' && !g._isProcessing;
        // 计算每张牌的可玩性（仅 normal 模式且自己出牌阶段时才判断 playable/disabled）
        const playabilityMap = (!isSelectMode && isMyPlayPhase && typeof CardPlayabilityChecker !== 'undefined')
            ? CardPlayabilityChecker.checkHand(g.humanPlayer.hand, currentPlayer, g)
            : null;

        g.humanPlayer.hand.forEach((card, index) => {
            if (!card) return;

            const cardEl = document.createElement('div');

            // 状态类计算
            const stateClasses = [];
            let canClick = true;

            if (isSelectMode && modeManager) {
                // 选牌模式：使用 mode-selectable / mode-selected
                if (modeManager.isCardSelected(card)) {
                    stateClasses.push('mode-selected');
                } else {
                    const selectable = modeManager.isCardSelectable(card, g.humanPlayer);
                    if (selectable === false) {
                        stateClasses.push('disabled');
                        canClick = false;
                    } else {
                        // 响应阶段转化牌（已激活转化技 filter）：使用 mode-convert-selectable 样式
                        // 区分真牌（mode-selectable）与转化牌（mode-convert-selectable），视觉提示更清晰
                        if (card._convertedBy) {
                            stateClasses.push('mode-convert-selectable');
                        } else {
                            stateClasses.push('mode-selectable');
                        }
                    }
                }
            } else {
                // normal 模式
                const isZhangbaSelected = g.activeSkill && g.activeSkill.type === 'zhangba' &&
                                          g.zhangbaSelectedCards && g.zhangbaSelectedCards.some(c => c.id === card.id);
                if (isZhangbaSelected) {
                    stateClasses.push('selected');
                } else if (g.selectedCard && g.selectedCard.id === card.id) {
                    stateClasses.push('selected');
                } else if (playabilityMap) {
                    const check = playabilityMap.get(card.id);
                    if (check) {
                        if (check.playable) {
                            stateClasses.push('playable');
                        } else {
                            stateClasses.push('disabled');
                            // disabled 仍允许点击以显示原因提示
                        }
                    }
                }
            }

            cardEl.className = `hand-card${stateClasses.length > 0 ? ' ' + stateClasses.join(' ') : ''}`;
            cardEl.style.pointerEvents = 'auto';
            cardEl.style.cursor = canClick ? 'pointer' : 'not-allowed';

            let usageHint = '';
            const cardData = card.data || CARD_DATABASE[card.key];
            switch (cardData ? cardData.usageType : null) {
                case CARD_USAGE_TYPES.SELF:
                    usageHint = '自我使用';
                    break;
                case CARD_USAGE_TYPES.TARGET:
                    usageHint = '选择目标';
                    break;
                case CARD_USAGE_TYPES.AOE:
                    usageHint = '群体效果';
                    break;
                case CARD_USAGE_TYPES.RESPONSE:
                    usageHint = '响应使用';
                    break;
                case CARD_USAGE_TYPES.DELAY:
                    usageHint = '延时锦囊';
                    break;
            }

            // disabled 状态附加原因到 title
            let reasonSuffix = '';
            if (playabilityMap) {
                const check = playabilityMap.get(card.id);
                if (check && !check.playable && check.reason) {
                    reasonSuffix = `\n⚠ ${check.reason}`;
                }
            }

            const description = cardData ? cardData.description : '';
            cardEl.title = CardRenderer.buildCardTooltip(card, usageHint, description, reasonSuffix);

            const cardFrontHtml = g.renderCardFront(card);
            cardEl.innerHTML = cardFrontHtml;

            cardEl.onclick = () => g.selectCard(cardEl, card);
            cardEl.ondblclick = (e) => {
                e.preventDefault();
                g.onHandCardDoubleClick(cardEl, card);
            };
            inner.appendChild(cardEl);
        });

        // 选牌模式或丈八蛇矛激活时强制可点击（兼容旧逻辑）
        if (g.activeSkill && g.activeSkill.type === 'zhangba') {
            const allHandCards = inner.querySelectorAll('.hand-card');
            allHandCards.forEach(el => {
                el.style.pointerEvents = 'auto';
            });
        }

        // 装备虚拟卡渲染：选牌模式且 includeEquips 时，在手牌后追加装备区卡牌
        if (isSelectMode && modeManager && modeManager.shouldIncludeEquips()) {
            const equips = modeManager.getSelectableEquips();
            equips.forEach(({ card, slot }) => {
                if (!card) return;

                const cardEl = document.createElement('div');
                const stateClasses = ['equip-card-virtual']; // 装备虚拟卡标识类

                if (modeManager.isEquipSelected(card, slot)) {
                    stateClasses.push('mode-selected');
                } else {
                    stateClasses.push('mode-selectable');
                }

                cardEl.className = `hand-card${stateClasses.length > 0 ? ' ' + stateClasses.join(' ') : ''}`;
                cardEl.style.pointerEvents = 'auto';
                cardEl.style.cursor = 'pointer';
                // dataset 标记为装备卡，携带 slot 信息
                cardEl.dataset.zone = 'equip';
                cardEl.dataset.slot = slot;
                cardEl.dataset.cardId = card.id;

                const cardData = card.data || (typeof CARD_DATABASE !== 'undefined' ? CARD_DATABASE[card.key] : null);
                const usageHint = '装备区';
                const description = cardData ? cardData.description : '';
                const slotLabels = { weapon: '武器', armor: '防具', horseMinus: '-1马', horsePlus: '+1马' };
                cardEl.title = CardRenderer.buildCardTooltip(card, slotLabels[slot] || '装备', description);

                const cardFrontHtml = g.renderCardFront(card);
                cardEl.innerHTML = cardFrontHtml
                    + '<div class="equip-virtual-badge">装</div>';

                cardEl.onclick = () => g.selectCard(cardEl, card);
                inner.appendChild(cardEl);
            });
        }
    }

    renderPlayerPanel(container, player, isActive) {
        const g = this.game;
        const existingPanel = container.querySelector('.player-panel');
        const isSelf = g.humanPlayer && player.id === g.humanPlayer.id;

        if (existingPanel && container._lastRenderedPlayerId === player.id) {
            g._updatePlayerPanelInPlace(existingPanel, player, isActive, isSelf, container);
            return;
        }

        const reason = !existingPanel ? '首次渲染' : `玩家ID变更(${container._lastRenderedPlayerId}→${player.id})`;
        // 全量重建玩家面板
        g._buildPlayerPanelFull(container, player, isActive, isSelf);

        // V11：整块面板可点击查看武将详情。此前只有头像绑了 onclick，
        //      手机强制横屏下头像缩放后仅 ~26px，玩家点面板其他区域无响应，
        //      表现为"右边的玩家面板点击后不显示武将信息"。
        //      目标选择期间（卡牌/技能选目标，panel.onclick 或 mainArea 委托）整体让路，
        //      不拦事件、不 stopPropagation，保证原有选目标链路不受影响。
        container.onclick = (ev) => {
            if (g.skillTargetIds || g.cardTargetIds) return;
            // V14（2026-12-08）：排除列表补充 role-badge-unknown / role-badge-mark。
            //   '.role-badge' 只匹配 class 恰为 role-badge 的元素，而"？"未标记徽章的
            //   class 是 role-badge-unknown、"忠/反/内"已标记徽章的 class 是
            //   role-badge role-badge-mark ... 之外的 role-badge-mark（见 _buildRoleBadgeHtml），
            //   未在排除列表中时点击会冒泡到面板 onclick，弹出武将详情弹窗（z-index 11000）
            //   盖住身份标记弹窗（z-index 2000），表现为"无法标记身份"。
            if (ev.target.closest('.skill-item, .skill-btn, .equip-slot, .judging-card, .role-badge, .role-badge-unknown, .role-badge-mark, button')) return;
            g.showHeroInfo(player.id, null);
        };
        
        if (g.isOnlineMode && g.playerSlotMap && g.playerSlotMap[player.id] !== undefined) {
            const slotIndex = g.playerSlotMap[player.id];
            g._ensureSlotPositionClass(container, slotIndex, g.players.length);
        }
    }

    _updatePlayerPanelInPlace(panel, player, isActive, isSelf, container) {
        const g = this.game;
        
        panel.classList.toggle('active', isActive);
        panel.classList.toggle('dead', !!player.isDead);
        panel.classList.toggle('chained', !!(player.chained && !player.isDead));
        panel.classList.toggle('flipped', !!(player.flipped && !player.isDead));
        
        // 2v2模式：更新队伍边框
        if (g.gameMode === '2v2' && player.team) {
            panel.classList.toggle('team-blue', player.team === 'blue');
            panel.classList.toggle('team-red', player.team === 'red');
        } else {
            panel.classList.remove('team-blue', 'team-red');
        }

        // Bug3 修复：同步更新队伍角标（右上角小图标）
        //   复用 _buildTeamCornerMarkHtml 辅助函数，确保全量重建与增量更新逻辑一致
        //   仅在队伍信息变化时操作 DOM，避免不必要的重绘
        const existingCornerMark = panel.querySelector('.team-corner-mark');
        const needCornerMark = g.gameMode === '2v2' && !!player.team;
        if (needCornerMark) {
            const newHtml = this._buildTeamCornerMarkHtml(player);
            if (existingCornerMark) {
                // 已有角标：检查内容是否变化（队伍切换或图标更新）
                const teamClass = player.team === 'blue' ? 'team-blue' : 'team-red';
                const hasCorrectClass = existingCornerMark.classList.contains(teamClass);
                const teamColor = (typeof UIStyleConfig !== 'undefined' && UIStyleConfig.TEAM)
                    ? UIStyleConfig.TEAM.getTeamColor(player.team) : null;
                const expectedIcon = teamColor ? teamColor.icon : (player.team === 'blue' ? '盾' : '剑');
                if (!hasCorrectClass || existingCornerMark.textContent !== expectedIcon) {
                    existingCornerMark.outerHTML = newHtml;
                }
            } else {
                // 无角标：在面板顶部插入（与 chainIndicator/timer 同级）
                panel.insertAdjacentHTML('afterbegin', newHtml);
            }
        } else if (existingCornerMark) {
            // 不需要角标但存在：移除
            existingCornerMark.remove();
        }
        
        // 更新双武将模式标记
        panel.classList.toggle('has-dual-hero', !!player.isDualHeroMode);
        
        // 确保面板有hero-image-mode类
        if (!panel.classList.contains('hero-image-mode')) {
            panel.classList.add('hero-image-mode');
        }

        // 确保内容层元素有内联z-index样式（CSS选择器可能不生效）
        const contentZIndex = 'position:relative;z-index:2;';
        const playerHeader = panel.querySelector('.player-header');
        if (playerHeader && (!playerHeader.style.zIndex || playerHeader.style.zIndex === '')) {
            playerHeader.style.cssText = contentZIndex;
        }
        const playerInfoEl = panel.querySelector('.player-info');
        if (playerInfoEl && (!playerInfoEl.style.zIndex || playerInfoEl.style.zIndex === '')) {
            playerInfoEl.style.cssText = contentZIndex;
        }
        const hpBarEl = panel.querySelector('.hp-bar');
        if (hpBarEl && (!hpBarEl.style.zIndex || hpBarEl.style.zIndex === '')) {
            hpBarEl.style.cssText = contentZIndex;
        }
        const equipAreaEl = panel.querySelector('.equip-area');
        if (equipAreaEl && (!equipAreaEl.style.zIndex || equipAreaEl.style.zIndex === '')) {
            equipAreaEl.style.cssText = contentZIndex;
        }
        const skillAreaEl = panel.querySelector('.skill-area');
        if (skillAreaEl && (!skillAreaEl.style.zIndex || skillAreaEl.style.zIndex === '')) {
            skillAreaEl.style.cssText = contentZIndex;
        }

        // 更新头像图片（而不是移除）
        const existingAvatar = panel.querySelector('.hero-avatar');
        const existingDualContainer = panel.querySelector('.dual-hero-avatar-container');
        
        if (player.isDualHeroMode) {
            // 双武将模式
            const heroInfo = player.getHeroInfoForDisplay(isSelf);
            const primaryHero = heroInfo.primary;
            const secondaryHero = heroInfo.secondary;
            
            const primaryImg = (primaryHero.revealed || isSelf) && primaryHero.data && primaryHero.data.avatar
                ? g._normalizePath(primaryHero.data.avatar)
                : g._normalizePath('images/heroes/wujiangbeimian.jpg');
            const secondaryImg = (secondaryHero.revealed || isSelf) && secondaryHero.data && secondaryHero.data.avatar
                ? g._normalizePath(secondaryHero.data.avatar)
                : g._normalizePath('images/heroes/wujiangbeimian.jpg');
            
            if (existingDualContainer) {
                const primaryEl = existingDualContainer.querySelector('.dual-hero-avatar.primary');
                const secondaryEl = existingDualContainer.querySelector('.dual-hero-avatar.secondary');
                if (primaryEl) primaryEl.style.backgroundImage = `url('${primaryImg}')`;
                if (secondaryEl) secondaryEl.style.backgroundImage = `url('${secondaryImg}')`;
            } else {
                // 单武将头像存在，需要替换为双武将头像
                if (existingAvatar) existingAvatar.remove();
                const headerEl = panel.querySelector('.player-header');
                if (headerEl) {
                    const primaryName = (primaryHero.revealed || isSelf) && primaryHero.data ? primaryHero.data.name : '?';
                    const secondaryName = (secondaryHero.revealed || isSelf) && secondaryHero.data ? secondaryHero.data.name : '?';
                    const dualHtml = `<div class="dual-hero-avatar-container"><div class="dual-hero-avatar primary" style="background-image:url('${primaryImg}');background-size:cover;background-position:center;cursor:pointer;" onclick="event.stopPropagation(); game.showHeroInfo('${player.id}', '${HERO_SLOT.PRIMARY}')"><span style="display:none;">${primaryName[0]}</span></div><div class="dual-hero-avatar secondary" style="background-image:url('${secondaryImg}');background-size:cover;background-position:center;cursor:pointer;" onclick="event.stopPropagation(); game.showHeroInfo('${player.id}', '${HERO_SLOT.SECONDARY}')"><span style="display:none;">${secondaryName[0]}</span></div></div>`;
                    headerEl.insertAdjacentHTML('afterbegin', dualHtml);
                }
            }
        } else {
            // 单武将模式
            const heroAvatar = g._normalizePath(player.hero && player.hero.avatar ? player.hero.avatar : 'images/heroes/wujiangbeimian.jpg');
            
            if (existingAvatar) {
                existingAvatar.style.backgroundImage = `url('${heroAvatar}')`;
            } else if (existingDualContainer) {
                existingDualContainer.remove();
                const headerEl = panel.querySelector('.player-header');
                if (headerEl) {
                    const heroName = player.hero && player.hero.name ? player.hero.name : (player.name || '?');
                    const avatarHtml = `<div class="hero-avatar" style="background-image:url('${heroAvatar}');background-size:cover;background-position:center;cursor:pointer;" onclick="event.stopPropagation(); game.showHeroInfo('${player.id}', null)"><span style="display:none;">${heroName[0]}</span></div>`;
                    headerEl.insertAdjacentHTML('afterbegin', avatarHtml);
                }
            }
        }
        
        // 清理残留的 selectable/selected-target 类（这些类不在增量更新中管理，
        // 如果在目标选择后被 updateUI 调用，需要确保清除）
        // 但如果当前正在选择卡牌目标或技能目标，则保留这些类
        const isCardTarget = g.cardTargetIds && g.cardTargetIds.includes(player.id);
        const isSkillTarget = g.skillTargetIds && g.skillTargetIds.includes(player.id);
        if (!isCardTarget && !isSkillTarget) {
            panel.classList.remove('selectable', 'selected-target');
            panel.removeAttribute('data-skill-target');
        }
        
        // 3. 更新横置指示器可见性
        const chainEl = panel.querySelector('.chain-indicator');
        if (chainEl) chainEl.style.display = (player.chained && !player.isDead) ? 'block' : 'none';
        
        // 3.5 更新翻面指示器可见性
        const flipEl = panel.querySelector('.flip-indicator');
        if (flipEl) flipEl.style.display = (player.flipped && !player.isDead) ? 'block' : 'none';
        
        // 3. 更新计时器可见性
        const timerEl = panel.querySelector('.turn-timer');
        if (timerEl) timerEl.style.display = isActive ? 'block' : 'none';
        
        // 4. 更新HP条
        const hpBar = panel.querySelector('.hp-bar');
        const isAnDualHero = (player.isDualHeroMode && player.dualHeroSubMode === 'an') || 
                             (g.isDualHeroMode && g.dualHeroSubMode === 'an');
        const effectiveMaxHp = player.maxHp > 0 ? player.maxHp : (isAnDualHero ? 3 : 4);
        const effectiveHp = (player.hp !== undefined && player.hp !== null) ? Math.max(0, player.hp) : effectiveMaxHp;
        if (hpBar && (container._lastRenderedHp !== effectiveHp || container._lastRenderedMaxHp !== effectiveMaxHp)) {

            let hpHtml = '';
            for (let i = 0; i < effectiveMaxHp; i++) {
                hpHtml += `<div class="hp-point ${i >= effectiveHp ? 'lost' : ''}"></div>`;
            }
            // 血量数字徽章：强制横屏（手机端）下面板空间小、血点（8px）难以辨识，
            // 用 "❤ 当前/上限" 徽章替代血点（CSS 控制：桌面显示血点，force-landscape 显示徽章）
            hpHtml += `<div class="hp-badge" data-low="${effectiveHp <= 1 ? 1 : 0}">${effectiveHp}/${effectiveMaxHp}</div>`;
            hpBar.innerHTML = hpHtml;
        }
        
        // 5. 更新装备区域
        const equipArea = panel.querySelector('.equip-area');
        if (equipArea) {
            const lastEquipsKey = container._lastRenderedEquipsKey || '';
            const currentEquipsKey = g._getEquipsKey(player);
            if (lastEquipsKey !== currentEquipsKey) {
                equipArea.innerHTML = g._buildEquipsHtml(player, isSelf);
            }
        }
        
        // 6. 更新对手手牌
        const handCount = player.handCardCount !== undefined ? player.handCardCount : (player.hand ? player.hand.length : 0);
        if (!player.isDead) {
            let handArea = panel.querySelector('.opponent-hand');
            let handCountEl = panel.querySelector('.opponent-card-count');
            let handAreaRecreated = false;
            
            // 如果手牌区域不存在（可能之前手牌为0或已死亡），需要创建
            if (!handArea) {
                const equipAreaEl = panel.querySelector('.equip-area');
                if (equipAreaEl) {
                    equipAreaEl.insertAdjacentHTML('afterend', g.renderOpponentHand(player));
                    handArea = panel.querySelector('.opponent-hand');
                    handCountEl = panel.querySelector('.opponent-card-count');
                    handAreaRecreated = true;
                }
            }
            
            if (handCountEl) {
                handCountEl.textContent = `手牌: ${handCount}`;
            }
            // 仅在数量变化或手牌区重建时重绘，避免每次 updateUI 重建 DOM 造成闪烁
            if (handArea && !g.testMode && (handAreaRecreated || container._lastRenderedHandCount !== handCount)) {
                const displayCount = Math.min(handCount, 10);
                let cardsHtml = '';
                for (let i = 0; i < displayCount; i++) {
                    cardsHtml += '<div class="opponent-card-back"></div>';
                }
                handArea.innerHTML = cardsHtml;
            }
        } else {
            // 玩家已死亡，移除手牌显示
            const handArea = panel.querySelector('.opponent-hand');
            const handCountEl = panel.querySelector('.opponent-card-count');
            if (handArea) handArea.remove();
            if (handCountEl) handCountEl.remove();
        }
        
        // 7. 更新判定区域
        const lastJudgingKey = container._lastRenderedJudgingKey || '';
        const currentJudgingKey = g._getJudgingKey(player);
        if (lastJudgingKey !== currentJudgingKey) {
            // 移除旧的判定区域
            const oldJudging = panel.querySelector('.judging-area');
            if (oldJudging) oldJudging.remove();
            // 添加新的判定区域（如果有）
            const judgingHtml = g._buildJudgingHtml(player);
            if (judgingHtml) {
                // 插入到chain-indicator之后（如果存在），否则panel开头
                const chainIndicator = panel.querySelector('.chain-indicator');
                if (chainIndicator) {
                    chainIndicator.insertAdjacentHTML('afterend', judgingHtml);
                } else {
                    panel.insertAdjacentHTML('afterbegin', judgingHtml);
                }
            }
        }
        
        // 8. 更新技能区域
        const lastSkillsKey = container._lastRenderedSkillsKey || '';
        const currentSkillsKey = g._getSkillsKey(player);
        if (lastSkillsKey !== currentSkillsKey) {
            const oldSkillArea = panel.querySelector('.skill-area');
            if (oldSkillArea) oldSkillArea.remove();
            const skillsHtml = g._buildSkillsHtml(player, isSelf);
            if (skillsHtml) {
                panel.insertAdjacentHTML('beforeend', skillsHtml);
                const newSkillArea = panel.querySelector('.skill-area');
                if (newSkillArea) {
                    newSkillArea.style.cssText = 'position:relative;z-index:2;';
                }
            }
        }
        
        // 9. 更新玩家名称/阵营（名称变化很少，但保险起见检查）
        const heroNameEl = panel.querySelector('.hero-name');
        if (heroNameEl) {
            const displayName = g._getPlayerDisplayName(player, isSelf);
            if (heroNameEl.textContent !== displayName) {
                heroNameEl.textContent = displayName;
            }
        }
        
        // 10. 更新身份/阵营徽章（死亡揭示身份等场景）
        const lastRoleKey = container._lastRenderedRoleKey || '';
        const currentRoleKey = g._getRoleKey(player, isSelf);
        if (lastRoleKey !== currentRoleKey) {
            const heroNameRow = panel.querySelector('.hero-name-row');
            if (heroNameRow) {
                // 移除旧的徽章
                heroNameRow.querySelectorAll('.role-badge, .role-badge-team, .role-badge-unknown, .role-badge-mark').forEach(el => el.remove());
                // 添加新徽章
                const badgeHtml = g._buildRoleBadgeHtml(player, isSelf);
                if (badgeHtml) {
                    heroNameRow.insertAdjacentHTML('beforeend', badgeHtml);
                }
            }
        }
        
        // 11. 更新头像区域（heroKey变化时重建头像）
        // 注：主动亮将按钮已移除（用户需求：亮将仅通过技能触发或主动发动技能两种方式实现）
        //     亮将询问统一走 SkillManager.askRevealForSkill → Game.revealHeroBySlot 入口
        
        // 仅在背景内容变化时重建背景层（避免每次 updateUI 都移除重插导致闪烁）
        const heroBackgroundHtml = g._buildHeroBackgroundHtml(player, isSelf);
        if (container._lastRenderedBgHtml !== heroBackgroundHtml) {
            const oldBgLayers = panel.querySelectorAll('.hero-background-layer, .faction-gradient-layer, .hero-vignette-layer');
            oldBgLayers.forEach(el => el.remove());
            if (heroBackgroundHtml) {
                panel.insertAdjacentHTML('afterbegin', heroBackgroundHtml);
            }
            container._lastRenderedBgHtml = heroBackgroundHtml;
        }
        
        // 更新阵营徽章
        const factionBadge = panel.querySelector('.faction-badge');
        if (factionBadge) {
            const newFactionClass = player.faction ? `faction-${player.faction}` : 'faction-unknown';
            const newFactionName = { wei: '魏', shu: '蜀', wu: '吴', qun: '群' }[player.faction] || '未选择';
            factionBadge.className = `faction-badge ${newFactionClass}`;
            factionBadge.textContent = newFactionName;
        }
        
        // 更新缓存
        container._lastRenderedHp = effectiveHp;
        container._lastRenderedMaxHp = effectiveMaxHp;
        container._lastRenderedActive = isActive;
        container._lastRenderedDead = player.isDead;
        container._lastRenderedChained = player.chained;
        container._lastRenderedHandCount = handCount;
        container._lastRenderedEquipsKey = g._getEquipsKey(player);
        container._lastRenderedJudgingKey = currentJudgingKey;
        container._lastRenderedSkillsKey = currentSkillsKey;
        container._lastRenderedRoleKey = currentRoleKey;
    }

    _buildPlayerPanelFull(container, player, isActive, isSelf) {
        const g = this.game;

        const savedPositionClasses = [];
        if (container.classList.contains('player-position')) {
            container.classList.forEach(cls => {
                if (cls !== 'player-position' && cls !== 'player-panel') {
                    savedPositionClasses.push(cls);
                }
            });
        }
        
        const hasAvatarShake = !player.isDead && player.shaking;
        
        const factionClass = player.faction ? `faction-${player.faction}` : 'faction-unknown';
        const factionName = { wei: '魏', shu: '蜀', wu: '吴', qun: '群' }[player.faction] || '未选择';
        
        let hpHtml = '';
        const isAnDualHero = (player.isDualHeroMode && player.dualHeroSubMode === 'an') || 
                             (g.isDualHeroMode && g.dualHeroSubMode === 'an');
        const effectiveMaxHp = player.maxHp > 0 ? player.maxHp : (isAnDualHero ? 3 : 4);
        const effectiveHp = (player.hp !== undefined && player.hp >= 0) ? player.hp : effectiveMaxHp;
        for (let i = 0; i < effectiveMaxHp; i++) {
            hpHtml += `<div class="hp-point ${i >= effectiveHp ? 'lost' : ''}"></div>`;
        }
        // 血量数字徽章：见 updatePath 中的说明（手机端替代过小的血点）
        hpHtml += `<div class="hp-badge" data-low="${effectiveHp <= 1 ? 1 : 0}">${effectiveHp}/${effectiveMaxHp}</div>`;
        
        const equipsHtml = g._buildEquipsHtml(player, isSelf);
        const judgingHtml = g._buildJudgingHtml(player);
        const skillsHtml = g._buildSkillsHtml(player, isSelf);
        const roleTeamBadge = g._buildRoleBadgeHtml(player, isSelf);
        // Bug3 修复：构建队伍角标（右上角小图标，增强分队辨识度）
        const teamCornerMarkHtml = this._buildTeamCornerMarkHtml(player);
        
        let extraClasses = '';
        if (player.flipped && !player.isDead) extraClasses += ' flipped';
        if (player.chained && !player.isDead) extraClasses += ' chained';
        
        // 2v2模式：添加队伍边框类
        if (g.gameMode === '2v2' && player.team) {
            extraClasses += player.team === 'blue' ? ' team-blue' : ' team-red';
        }
        
        let avatarHtml = '';
        const displayName = g._getPlayerDisplayName(player, isSelf);
        
        if (player.isDualHeroMode) {
            const heroInfo = player.getHeroInfoForDisplay(isSelf);
            const primaryHero = heroInfo.primary;
            const secondaryHero = heroInfo.secondary;
            
            // 双武将模式：显示两个头像
            const primaryImg = (primaryHero.revealed || isSelf) && primaryHero.data && primaryHero.data.avatar
                ? g._normalizePath(primaryHero.data.avatar)
                : g._normalizePath('images/heroes/wujiangbeimian.jpg');
            const secondaryImg = (secondaryHero.revealed || isSelf) && secondaryHero.data && secondaryHero.data.avatar
                ? g._normalizePath(secondaryHero.data.avatar)
                : g._normalizePath('images/heroes/wujiangbeimian.jpg');
            const primaryName = (primaryHero.revealed || isSelf) && primaryHero.data ? primaryHero.data.name : '?';
            const secondaryName = (secondaryHero.revealed || isSelf) && secondaryHero.data ? secondaryHero.data.name : '?';
            
            avatarHtml = `<div class="dual-hero-avatar-container"><div class="dual-hero-avatar primary" style="background-image:url('${primaryImg}');background-size:cover;background-position:center;cursor:pointer;" onclick="event.stopPropagation(); game.showHeroInfo('${player.id}', '${HERO_SLOT.PRIMARY}')"><span style="display:none;">${primaryName[0]}</span></div><div class="dual-hero-avatar secondary" style="background-image:url('${secondaryImg}');background-size:cover;background-position:center;cursor:pointer;" onclick="event.stopPropagation(); game.showHeroInfo('${player.id}', '${HERO_SLOT.SECONDARY}')"><span style="display:none;">${secondaryName[0]}</span></div></div>`;

            // 注：主动亮将按钮已移除（用户需求：亮将仅通过技能触发或主动发动技能两种方式实现）
            //     未亮将的武将在出牌阶段可通过技能按钮点击触发亮将询问（Game.activateSkill → askRevealForSkill）
            //     响应阶段可通过转化技按钮触发（_enterRevealableConvertSelectMode → askRevealForSkill）
        } else {
            // 单武将模式
            const heroAvatar = g._normalizePath(player.hero && player.hero.avatar ? player.hero.avatar : 'images/heroes/wujiangbeimian.jpg');
            const heroName = player.hero && player.hero.name ? player.hero.name : (player.name || '?');
            avatarHtml = `<div class="hero-avatar" style="background-image:url('${heroAvatar}');background-size:cover;background-position:center;cursor:pointer;" onclick="event.stopPropagation(); game.showHeroInfo('${player.id}', null)"><span style="display:none;">${heroName[0]}</span></div>`;
        }

        // 横置状态指示器 - 始终渲染但通过CSS控制可见性，避免高度跳动
        const chainIndicatorHtml = '<div class="chain-indicator" title="铁索连环" style="display:' + (player.chained && !player.isDead ? 'block' : 'none') + ';"></div>';
        
        // 翻面状态指示器 - 始终渲染但通过CSS控制可见性
        const flipIndicatorHtml = '<div class="flip-indicator" title="翻面" style="display:' + (player.flipped && !player.isDead ? 'block' : 'none') + ';"></div>';
        
        // 当前玩家回合计时器 - 始终渲染但通过CSS控制可见性
        const timerHtml = `<div class="turn-timer normal" id="turn-timer-${player.id}" style="display:${isActive ? 'block' : 'none'};">⏱</div>`;
        
        const heroBackgroundHtml = g._buildHeroBackgroundHtml(player, isSelf);


        container.innerHTML = `
            <div class="player-panel hero-image-mode ${isActive ? 'active' : ''} ${player.isDead ? 'dead' : ''}${extraClasses}${player.isDualHeroMode ? ' has-dual-hero' : ''}" data-player-id="${player.id}">
                ${heroBackgroundHtml}
                ${chainIndicatorHtml}
                ${judgingHtml}
                ${timerHtml}
                ${teamCornerMarkHtml}
                <div class="player-header" style="position:relative;z-index:2;">
                    ${avatarHtml}
                    ${flipIndicatorHtml}
                    <div class="player-info" data-player-name="${player.customName || player.name}" style="position:relative;z-index:2;">
                        <div class="hero-name-row">
                            <div class="hero-name">${displayName}</div>
                            <span class="faction-badge ${factionClass}">${factionName}</span>
                            ${roleTeamBadge}
                        </div>
                        <div class="hp-bar" style="position:relative;z-index:2;">${hpHtml}</div>
                    </div>
                </div>
                <div class="equip-area" style="position:relative;z-index:2;">${equipsHtml}</div>
                ${!player.isDead && !isSelf ? g.renderOpponentHand(player) : ''}
                ${skillsHtml}
            </div>
        `;
        
        // 防御性恢复：确保 innerHTML 替换后容器的位置类仍然存在
        // （正常情况下 innerHTML 不影响容器自身的类，但做防御性检查以防万一）
        if (savedPositionClasses.length > 0) {
            if (!container.classList.contains('player-position')) {
                container.classList.add('player-position');
            }
            for (const cls of savedPositionClasses) {
                if (!container.classList.contains(cls)) {
                    container.classList.add(cls);
                }
            }
        }
        
        // 缓存渲染状态用于增量更新
        container._lastRenderedPlayerId = player.id;
        container._lastRenderedHp = effectiveHp;
        container._lastRenderedMaxHp = effectiveMaxHp;
        container._lastRenderedActive = isActive;
        container._lastRenderedDead = player.isDead;
        container._lastRenderedChained = player.chained;
        container._lastRenderedHandCount = player.handCardCount !== undefined ? player.handCardCount : (player.hand ? player.hand.length : 0);
        container._lastRenderedEquipsKey = g._getEquipsKey(player);
        container._lastRenderedJudgingKey = g._getJudgingKey(player);
        container._lastRenderedSkillsKey = g._getSkillsKey(player);
        container._lastRenderedRoleKey = g._getRoleKey(player, isSelf);
        container._lastRenderedBgHtml = heroBackgroundHtml;

        if (g.testMode && player.isAI && !player.isDead) {
            const panelEl = container.querySelector('.player-panel');
            if (panelEl) {
                panelEl.style.cursor = 'pointer';
                panelEl.addEventListener('click', (e) => {
                    if (e.target.closest('.skill-btn') || e.target.closest('.equip-slot') || e.target.closest('.role-badge')) {
                        return;
                    }
                    g.outputAIStrategy(player);
                });
            }
        }
    }

    _verifyPositionClasses(panel, playerIndex) {
        const g = this.game;
        if (!g.positionMap || !g.playerLayouts) return;
        
        const count = g.players.length;
        const layout = g.gameMode === 'identity' ? g.playerLayouts[count] : 
                       (g.playerLayouts[count] || g.playerLayouts[Math.min(count, 8)]);
        if (!layout || playerIndex >= layout.length) return;
        
        const expectedPositionClass = layout[playerIndex];
        
        // 检查是否包含 player-position 基类
        if (!panel.classList.contains('player-position')) {
            panel.classList.add('player-position');
        }
        
        // 检查是否包含正确的位置类
        if (!panel.classList.contains(expectedPositionClass)) {
            // 移除所有可能的位置类
            const allPositionClasses = ['bottom', 'top', 'left', 'right', 'top-left', 'top-right', 
                'top-center-left', 'top-center-right', 'bottom-left', 'bottom-right', 
                'left-top', 'left-bottom', 'right-top', 'right-bottom'];
            allPositionClasses.forEach(cls => panel.classList.remove(cls));
            // 添加正确的位置类
            panel.classList.add(expectedPositionClass);
        }
    }

    _ensureSlotPositionClass(panel, slotIndex, playerCount) {
        const g = this.game;
        const simpleLayouts = {
            2: ['bottom', 'top'],
            3: ['bottom', 'right', 'top'],
            4: ['bottom', 'right', 'top', 'left']
        };
        const layout = simpleLayouts[playerCount] || g.playerLayouts[playerCount];
        if (!layout || slotIndex >= layout.length) return;
        
        const expectedClass = layout[slotIndex];
        
        if (!panel.classList.contains('player-position')) {
            panel.classList.add('player-position');
        }
        if (!panel.classList.contains(expectedClass)) {
            const allPositionClasses = ['bottom', 'top', 'left', 'right', 'top-left', 'top-right', 
                'top-center-left', 'top-center-right', 'bottom-left', 'bottom-right', 
                'left-top', 'left-bottom', 'right-top', 'right-bottom'];
            allPositionClasses.forEach(cls => panel.classList.remove(cls));
            panel.classList.add(expectedClass);
        }
    }

    _getEquipsKey(player) {
        const g = this.game;
        const slots = ['weapon', 'armor', 'horseMinus', 'horsePlus'];
        return slots.map(s => {
            const e = player.equips[s];
            return e ? `${s}:${e.key}:${e.name}` : `${s}:empty`;
        }).join('|');
    }

    _getJudgingKey(player) {
        const g = this.game;
        if (!player.judging || player.judging.length === 0) return 'none';
        return player.judging.map(c => c ? c.key : 'null').join('|');
    }

    _getSkillsKey(player) {
        const g = this.game;
        // 修复（2026-07-25）：双暗将模式下使用与 _buildSkillsHtml 一致的筛选逻辑
        //   根因：原使用 getRevealedSkills()（仅已亮将），未亮将技能全部缺席 → key='none'
        //         且提前 return 跳过 phase/turn/response 后缀追加
        //         → 进入自己出牌阶段 / 响应模式时技能按钮不重渲染（反间/龙胆/manualReveal 均不显示）
        //   修复：复用 _getDisplaySkillsForRender 公共辅助函数，确保 key 与实际渲染内容一致
        const isSelf = !!(g.humanPlayer && player.id === g.humanPlayer.id);
        const displaySkills = g._getDisplaySkillsForRender(player, isSelf);
        if (displaySkills.length === 0) return 'none';
        let key = displaySkills.map(s => `${s.name}:${s.type}:${s.used || 0}:${s.hidden ? 'h' : 'v'}`).join('|');
        // 技能按钮可用性随回合阶段 / 响应上下文动态变化，需纳入缓存键以触发按钮重渲染；
        // 仅人类玩家的按钮存在可用/禁用态差异（AI 按钮恒为展示态），故只对人类玩家追加后缀
        if (isSelf) {
            const resp = g._responseHandSelect;
            const isMyTurn = g.players[g.currentPlayerIndex] === player;
            key += `@${g.phase}:${isMyTurn ? 1 : 0}:${resp ? (resp.activeSkillId || 'resp') : '-'}`;
        }
        return key;
    }

    /**
     * 获取用于渲染的技能列表（公共辅助函数）
     * 双暗将模式下：已亮将技能全部显示（所有人可见）；
     *   未亮将技能仅在自己的面板显示可主动发动的（转化技 + 主动技 + manualReveal 锁定技）
     * 与 _buildSkillsHtml 的筛选逻辑保持一致，避免缓存 key 与实际渲染内容不同步
     */
    _getDisplaySkillsForRender(player, isSelf) {
        if (!player.isDualHeroMode) return player.skills;
        return player.skills.filter(s => {
            if (!s.hidden) return true;
            if (!isSelf) return false;
            return (s.isConvert && s.activatable) || s.trigger === 'phaseUse' || s.manualReveal === true;
        });
    }

    _getPlayerDisplayName(player, isSelf) {
        const g = this.game;
        if (player.isDualHeroMode) {
            const heroInfo = player.getHeroInfoForDisplay(isSelf);
            const primaryHero = heroInfo.primary;
            const secondaryHero = heroInfo.secondary;
            const isAnMode = player.dualHeroSubMode === 'an';

            let primaryName;
            if (isAnMode && !primaryHero.revealed && !isSelf) {
                primaryName = '???';
            } else {
                primaryName = primaryHero.data ? primaryHero.data.name : '?';
            }

            let secondaryName;
            if (secondaryHero.revealed || isSelf) {
                secondaryName = secondaryHero.data ? secondaryHero.data.name : '?';
            } else {
                secondaryName = '?';
            }

            return `${primaryName}/${secondaryName}`;
        }
        return player.name;
    }

    _getRoleKey(player, isSelf) {
        const g = this.game;
        if (g.gameMode === '2v2' && player.role && player.team) return `2v2:${player.role}:${player.team}`;
        if (g.gameMode === 'identity' && player.role) {
            const showRole = player.role === 'lord' || player.isDead || g.gameState === 'ended' || g.testMode || isSelf;
            if (showRole) return `id:${player.role}:shown`;
            if (player.roleMark) return `id:${player.roleMark}:mark`;
            return 'id:unknown';
        }
        return 'none';
    }

    showGuanxingArrangeDialog() {
        const g = this.game;
        if (!g._guanxingData) {
            console.error('[Game] showGuanxingArrangeDialog: no guanxing data');
            return;
        }

        const { cards, player } = g._guanxingData;
        
        const overlay = document.getElementById('modal-overlay');
        const dialog = document.getElementById('card-select-dialog');
        const titleEl = document.getElementById('card-select-title');
        const messageEl = document.getElementById('card-select-message');
        const cardsContainer = document.getElementById('card-select-cards');

        if (!dialog || !titleEl || !messageEl || !cardsContainer) {
            console.warn('[Game] card-select-dialog elements missing, recreating...');
            g._ensureCardSelectDialogExists();
            setTimeout(() => g.showGuanxingArrangeDialog(), 100);
            return;
        }

        titleEl.textContent = '【观星】';
        messageEl.textContent = '点击卡牌在顶/底之间移动；点击两张同区卡牌调换顺序（也可拖拽），点击确认完成';

        const bottomPileCards = [];
        const allCards = [...cards];

        let draggedCard = null;
        let draggedFromLocation = null;

        // 点选交换状态（移动端友好：HTML5 拖拽在触屏不可用，用"点两张卡调换"替代）
        let tappedCard = null;
        let tappedElement = null;

        const clearTapSelection = () => {
            if (tappedElement) {
                tappedElement.style.outline = '';
                tappedElement.style.boxShadow = '';
            }
            tappedCard = null;
            tappedElement = null;
        };
        
        const renderGuanxingUI = () => {
            cardsContainer.innerHTML = `
                <div style="margin-bottom: 20px;">
                    <div style="font-size: 14px; color: #aaa; margin-bottom: 10px; text-align: center; border-bottom: 1px solid #666; padding-bottom: 5px;">牌堆顶部（左侧先摸；先点一张卡，再点另一张即可调换/移动）</div>
                    <div id="guanxing-hand" style="min-height: 110px; display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; padding: 10px; background: rgba(0,0,0,0.2); border-radius: 10px; border: 2px dashed #666;"></div>
                </div>

                <div style="margin-bottom: 20px;">
                    <div style="font-size: 14px; color: #aaa; margin-bottom: 10px; text-align: center; border-bottom: 1px solid #666; padding-bottom: 5px;">牌堆底部（左侧先摸底部牌）</div>
                    <div id="guanxing-bottom" style="min-height: 110px; display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; padding: 10px; background: rgba(0,0,0,0.2); border-radius: 10px; border: 2px dashed #666;"></div>
                </div>
            `;
            
            const setupDropZone = (container, location) => {
                container.addEventListener('dragover', (e) => {
                    e.preventDefault();
                    if (draggedCard && draggedFromLocation !== location) {
                        container.style.borderColor = '#ffd700';
                        container.style.backgroundColor = 'rgba(255, 215, 0, 0.1)';
                    }
                });
                
                container.addEventListener('dragleave', () => {
                    container.style.borderColor = '#666';
                    container.style.backgroundColor = 'rgba(0,0,0,0.2)';
                });
                
                container.addEventListener('drop', (e) => {
                    e.preventDefault();
                    container.style.borderColor = '#666';
                    container.style.backgroundColor = 'rgba(0,0,0,0.2)';
                    
                    if (draggedCard && draggedFromLocation !== location) {
                        moveCard(draggedCard, draggedFromLocation, location);
                    }
                });
            };
            
            const renderCardInLocation = (card, location, index) => {
                const cardEl = document.createElement('div');
                cardEl.className = `response-card-option`;
                cardEl.dataset.index = allCards.indexOf(card);
                cardEl.dataset.location = location;
                cardEl.dataset.cardIndex = index;
                cardEl.innerHTML = this.renderCardFront(card);
                cardEl.style.cursor = 'pointer';
                cardEl.draggable = true;

                cardEl.onclick = () => {
                    const currentLocation = cardEl.dataset.location;

                    // 1) 点击已选中的卡 → 取消选中
                    if (tappedCard === card) {
                        clearTapSelection();
                        return;
                    }

                    // 2) 有选中且点击同区另一张 → 调换两张位置
                    if (tappedCard && tappedElement && tappedElement.dataset.location === currentLocation) {
                        const first = tappedCard;
                        clearTapSelection();
                        swapCardsInSameLocation(card, first, currentLocation);
                        return;
                    }

                    // 3) 有选中且点击跨区卡 → 把选中的卡移动到当前卡所在区域
                    if (tappedCard && tappedElement && tappedElement.dataset.location !== currentLocation) {
                        const first = tappedCard;
                        const fromLocation = tappedElement.dataset.location;
                        clearTapSelection();
                        moveCard(first, fromLocation, currentLocation);
                        return;
                    }

                    // 4) 无选中 → 选中该卡（金色高亮，等待第二次点击）
                    tappedCard = card;
                    tappedElement = cardEl;
                    cardEl.style.outline = '3px solid #ffd700';
                    cardEl.style.boxShadow = '0 0 12px rgba(255, 215, 0, 0.8)';
                };
                
                cardEl.addEventListener('dragstart', (e) => {
                    clearTapSelection();
                    draggedCard = card;
                    draggedFromLocation = location;
                    cardEl.style.opacity = '0.5';
                    e.dataTransfer.effectAllowed = 'move';
                });
                
                cardEl.addEventListener('dragend', () => {
                    cardEl.style.opacity = '1';
                    draggedCard = null;
                    draggedFromLocation = null;
                });
                
                cardEl.addEventListener('dragover', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (draggedCard && draggedCard !== card && draggedFromLocation === location) {
                        cardEl.style.border = '3px solid #ffd700';
                    }
                });
                
                cardEl.addEventListener('dragleave', () => {
                    cardEl.style.border = '';
                });
                
                cardEl.addEventListener('drop', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    cardEl.style.border = '';
                    
                    if (draggedCard && draggedCard !== card && draggedFromLocation === location) {
                        swapCardsInSameLocation(card, draggedCard, location);
                    }
                });
                
                return cardEl;
            };
            
            const moveCard = (card, fromLocation, toLocation) => {
                if (fromLocation === 'bottom') {
                    const idx = bottomPileCards.indexOf(card);
                    if (idx > -1) bottomPileCards.splice(idx, 1);
                }
                
                if (toLocation === 'bottom') {
                    bottomPileCards.push(card);
                }
                
                renderGuanxingUI();
            };
            
            const swapCardsInSameLocation = (card1, card2, location) => {
                let cardArray;
                if (location === 'bottom') {
                    cardArray = bottomPileCards;
                    const idx1 = cardArray.indexOf(card1);
                    const idx2 = cardArray.indexOf(card2);
                    if (idx1 > -1 && idx2 > -1) {
                        const temp = cardArray[idx1];
                        cardArray[idx1] = cardArray[idx2];
                        cardArray[idx2] = temp;
                    }
                } else {
                    const idx1 = allCards.indexOf(card1);
                    const idx2 = allCards.indexOf(card2);
                    if (idx1 > -1 && idx2 > -1) {
                        const temp = allCards[idx1];
                        allCards[idx1] = allCards[idx2];
                        allCards[idx2] = temp;
                    }
                }
                
                renderGuanxingUI();
            };
            
            const remainingHandCards = allCards.filter(c => !bottomPileCards.includes(c));
            remainingHandCards.forEach((card, i) => {
                document.getElementById('guanxing-hand').appendChild(renderCardInLocation(card, 'hand', i));
            });
            
            setupDropZone(document.getElementById('guanxing-hand'), 'hand');
            
            bottomPileCards.forEach((card, i) => {
                document.getElementById('guanxing-bottom').appendChild(renderCardInLocation(card, 'bottom', i));
            });
            
            setupDropZone(document.getElementById('guanxing-bottom'), 'bottom');
        };
        
        renderGuanxingUI();
        
        overlay.classList.remove('hidden');
        overlay.style.display = '';
        dialog.classList.remove('hidden');
        dialog.style.display = '';
        
        const confirmGuanxing = () => {
            document.getElementById('card-select-confirm').onclick = null;
            document.getElementById('card-select-cancel').onclick = null;
            
            overlay.classList.add('hidden');
            overlay.style.display = 'none';
            dialog.classList.add('hidden');
            dialog.style.display = 'none';
            
            const bottomCardIds = bottomPileCards.map(c => c.id);
            const remainingHandCards = allCards.filter(c => !bottomPileCards.includes(c));
            const topCardIds = remainingHandCards.map(c => c.id);
            
            if (g.networkAdapter) {
                g.networkAdapter.sendResponse('confirm', null, { bottomCardIds, topCardIds, responseType: 'guanxing_arrange' });
            }
            
            g.log(`${player.name} 完成【观星】`, 'skill');
            g._guanxingData = null;
        };
        
        const cancelGuanxing = () => {
            document.getElementById('card-select-confirm').onclick = null;
            document.getElementById('card-select-cancel').onclick = null;
            
            overlay.classList.add('hidden');
            overlay.style.display = 'none';
            dialog.classList.add('hidden');
            dialog.style.display = 'none';
            
            if (g.networkAdapter) {
                g.networkAdapter.sendResponse('pass', null, { responseType: 'guanxing_arrange' });
            }
            
            g.log(`${player.name} 取消【观星】`, 'skill');
            g._guanxingData = null;
        };
        
        document.getElementById('card-select-confirm').onclick = confirmGuanxing;
        document.getElementById('card-select-cancel').onclick = cancelGuanxing;
    }

    async showRevealCardDialog(options = {}) {
        const g = this.game;
        const {
            player,
            cards = [],
            title: customTitle,
            subtitle,
            hint,
            context,
            showConfirmButton = true,
            autoCloseMs = 0,
            onConfirm
        } = options;

        if (!player || cards.length === 0) return;

        const contextLabelMap = {
            huogong: '火攻',
            fanjian: '反间',
            pindian: '拼点',
            guanxing: '观星',
            zhiheng: '制衡'
        };

        const suitDisplayMap = { heart: '♥', diamond: '♦', club: '♣', spade: '♠', '♥': '♥', '♦': '♦', '♣': '♣', '♠': '♠' };
        const suitChineseMap = { heart: '红桃', diamond: '方块', club: '梅花', spade: '♠', '♥': '红桃', '♦': '方块', '♣': '梅花', '♠': '黑桃' };

        const overlay = document.createElement('div');
        overlay.className = 'reveal-card-dialog-overlay';

        const dialog = document.createElement('div');
        dialog.className = 'reveal-card-dialog';

        if (context && contextLabelMap[context]) {
            const badge = document.createElement('div');
            badge.className = 'reveal-card-dialog-context-badge';
            badge.textContent = contextLabelMap[context];
            dialog.appendChild(badge);
        }

        const title = document.createElement('div');
        title.className = 'reveal-card-dialog-title';
        title.textContent = customTitle || `${player.name} 展示的牌`;
        dialog.appendChild(title);

        if (subtitle) {
            const subtitleEl = document.createElement('div');
            subtitleEl.className = 'reveal-card-dialog-subtitle';
            subtitleEl.textContent = subtitle;
            dialog.appendChild(subtitleEl);
        }

        const cardsContainer = document.createElement('div');
        cardsContainer.className = 'reveal-card-dialog-cards';

        cards.forEach(card => {
            const cardEl = document.createElement('div');
            cardEl.className = 'reveal-card-dialog-card';

            const nameEl = document.createElement('div');
            nameEl.className = 'reveal-card-dialog-card-name';
            nameEl.textContent = card.name;
            cardEl.appendChild(nameEl);

            const suitName = typeof card.suit === 'object' ? card.suit.name : card.suit;
            const suitColor = typeof card.suit === 'object' ? card.suit.color : (card.suit === 'heart' || card.suit === 'diamond' || card.color === 'red' ? 'red' : 'black');
            const suitDisplay = suitDisplayMap[suitName] || suitName;

            const suitEl = document.createElement('div');
            suitEl.className = `reveal-card-dialog-card-suit ${suitColor === 'red' ? 'red' : 'black'}`;
            suitEl.textContent = `${suitDisplay}${card.rank || ''}`;
            cardEl.appendChild(suitEl);

            cardsContainer.appendChild(cardEl);
        });
        dialog.appendChild(cardsContainer);

        if (hint) {
            const hintEl = document.createElement('div');
            hintEl.className = 'reveal-card-dialog-hint';
            hintEl.textContent = hint;
            dialog.appendChild(hintEl);
        }

        let autoCloseBarInner = null;

        if (autoCloseMs > 0) {
            const autoCloseBar = document.createElement('div');
            autoCloseBar.className = 'reveal-card-dialog-auto-close-bar';
            autoCloseBarInner = document.createElement('div');
            autoCloseBarInner.className = 'reveal-card-dialog-auto-close-bar-inner';
            autoCloseBarInner.style.width = '100%';
            autoCloseBar.appendChild(autoCloseBarInner);
            dialog.appendChild(autoCloseBar);
        }

        if (showConfirmButton) {
            const confirmBtn = document.createElement('button');
            confirmBtn.className = 'reveal-card-dialog-confirm-btn';
            confirmBtn.textContent = '确认';
            dialog.appendChild(confirmBtn);
        }

        overlay.appendChild(dialog);
        document.body.appendChild(overlay);

        requestAnimationFrame(() => {
            overlay.classList.add('visible');
        });

        return new Promise(resolve => {
            let resolved = false;

            const close = () => {
                if (resolved) return;
                resolved = true;
                overlay.classList.remove('visible');
                setTimeout(() => {
                    if (document.body.contains(overlay)) {
                        overlay.remove();
                    }
                    resolve();
                }, 400);
            };

            if (showConfirmButton) {
                const confirmBtn = dialog.querySelector('.reveal-card-dialog-confirm-btn');
                if (confirmBtn) {
                    confirmBtn.onclick = () => {
                        if (onConfirm) onConfirm();
                        close();
                    };
                }
            }

            if (autoCloseMs > 0) {
                if (autoCloseBarInner) {
                    autoCloseBarInner.style.transitionDuration = `${autoCloseMs}ms`;
                    requestAnimationFrame(() => {
                        autoCloseBarInner.style.width = '0%';
                    });
                }
                setTimeout(() => {
                    close();
                }, autoCloseMs);
            }
        });
    }

    /**
     * 音效设置面板：音效开关 / 语音开关 / 主音量（localStorage 持久化）
     * 全局可用（单机、联机、大厅），不依赖对局状态
     */
    toggleSoundSettingsPanel() {
        const panel = document.getElementById('sound-settings-panel');
        if (!panel) return;

        if (panel.classList.contains('open')) {
            panel.classList.remove('open');
            if (this._soundPanelOutsideHandler) {
                document.removeEventListener('click', this._soundPanelOutsideHandler);
                this._soundPanelOutsideHandler = null;
            }
            return;
        }

        this._syncSoundSettingsPanel();
        panel.classList.add('open');

        // 点击面板外关闭
        this._soundPanelOutsideHandler = (e) => {
            if (!panel.contains(e.target) && e.target.id !== 'sound-control-btn') {
                panel.classList.remove('open');
                document.removeEventListener('click', this._soundPanelOutsideHandler);
                this._soundPanelOutsideHandler = null;
            }
        };
        setTimeout(() => {
            document.addEventListener('click', this._soundPanelOutsideHandler);
        }, 0);
    }

    /**
     * 同步音效设置面板 UI 与 SoundManager 状态
     */
    _syncSoundSettingsPanel() {
        const sm = window.soundManager || (typeof soundManager !== 'undefined' ? soundManager : null);
        if (!sm) return;

        const effectsBtn = document.getElementById('sound-effects-toggle');
        const voiceBtn = document.getElementById('sound-voice-toggle');
        const slider = document.getElementById('sound-volume-slider');

        if (effectsBtn) {
            effectsBtn.textContent = sm.enabled ? '开' : '关';
            effectsBtn.classList.toggle('on', sm.enabled);
            effectsBtn.onclick = () => {
                sm.toggleEffects();
                this._syncSoundSettingsPanel();
            };
        }
        if (voiceBtn) {
            voiceBtn.textContent = sm.voiceEnabled ? '开' : '关';
            voiceBtn.classList.toggle('on', sm.voiceEnabled);
            voiceBtn.onclick = () => {
                sm.toggleVoice();
                this._syncSoundSettingsPanel();
            };
        }
        if (slider) {
            slider.value = Math.round(sm.getMasterVolume() * 100);
            slider.oninput = () => {
                sm.setMasterVolume(slider.value / 100);
            };
        }
    }


}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { GameUI };
}
