// Hook类型定义 - 统一技能触发点

const HOOK_TYPES = {
    DAMAGE_BEFORE: 'damage:before',
    DAMAGE_ON: 'damage:on',
    DAMAGE_AFTER: 'damage:after',

    HEAL_BEFORE: 'heal:before',
    HEAL_ON: 'heal:on',
    HEAL_AFTER: 'heal:after',

    DRAW_BEFORE: 'draw:before',
    DRAW_ON: 'draw:on',
    DRAW_AFTER: 'draw:after',

    TURN_START_BEFORE: 'turnStartBefore',
    TURN_START_ON: 'turnStartOn',
    TURN_START_AFTER: 'turnStartAfter',

    TURN_END_BEFORE: 'turnEndBefore',
    TURN_END_ON: 'turnEndOn',
    TURN_END_AFTER: 'turnEndAfter',

    ROUND_START: 'roundStart',
    ROUND_END: 'roundEnd',

    DISCARD_BEFORE: 'discard:before',
    DISCARD_ON: 'discard:on',
    DISCARD_AFTER: 'discard:after',

    PHASE_USE: 'phase:use',
    PHASE_CHANGE: 'phase:change',

    CARD_USE: 'card:use',
    CARD_CONVERT: 'card:convert',
    CARD_TARGET: 'card:target',
    CARD_EFFECT: 'card:effect',
    CARD_DISCARD_BEFORE: 'card:discard:before',
    CARD_LOST: 'card:lost',

    JUDGE_BEFORE: 'judge:before',
    JUDGE_AFTER: 'judge:after',

    SHA_LIMIT: 'sha:limit',
    SHA_USE_BEFORE: 'sha:use:before',
    SHA_DODGED: 'sha:dodged',

    DISTANCE_CALC: 'distance:calc',
    DISTANCE_BONUS: 'distance:bonus',
    DISTANCE_LIMIT: 'distance:limit',

    NEED_SHAN: 'need:shan',
    USE_SHAN: 'use:shan',
    NEED_SHA: 'need:sha',

    BECOME_TARGET: 'become:target',
    LOSE_LAST_HAND: 'lose:lastHand',

    HEAL_BONUS: 'heal:bonus',
    USE_TRICK: 'use:trick',

    PLAYER_DIE: 'player:die',
    PLAYER_DYING: 'player:dying',

    EQUIP_CHANGE: 'equip:change',
    EQUIP_LOSE: 'equip:lose',
    HAND_CHANGE: 'hand:change',

    FLIP_OR_CHAIN: 'flipOrChain',

    ON_DEMAND: 'on:demand',
    LORD_SKILL: 'lord:skill',

    SKILL_TRIGGER: 'skill:trigger',
    SKILL_COMPLETE: 'skill:complete'
};

const HOOK_PRIORITIES = {
    HIGH: 100,
    NORMAL: 50,
    LOW: 10
};

const TRIGGER_TO_HOOK_MAPPING = {
    'afterDamage': HOOK_TYPES.DAMAGE_AFTER,
    'beforeDamage': HOOK_TYPES.DAMAGE_BEFORE,
    'drawPhase': HOOK_TYPES.DRAW_ON,
    'afterJudge': HOOK_TYPES.JUDGE_AFTER,
    'beforeJudge': HOOK_TYPES.JUDGE_BEFORE,
    'startPhase': HOOK_TYPES.TURN_START_BEFORE,
    'endPhase': HOOK_TYPES.TURN_END_BEFORE,
    'cardConvert': HOOK_TYPES.CARD_CONVERT,
    'cardTarget': HOOK_TYPES.CARD_TARGET,
    'loseLastHand': HOOK_TYPES.LOSE_LAST_HAND,
    'distanceBonus': HOOK_TYPES.DISTANCE_BONUS,
    'becomeTarget': HOOK_TYPES.BECOME_TARGET,
    'useShan': HOOK_TYPES.USE_SHAN,
    'death': HOOK_TYPES.PLAYER_DIE,
    'otherDeath': HOOK_TYPES.PLAYER_DIE,
    'discardCard': HOOK_TYPES.CARD_DISCARD_BEFORE,
    'onDemand': HOOK_TYPES.ON_DEMAND,
    'shaLimit': HOOK_TYPES.SHA_LIMIT,
    'needShan': HOOK_TYPES.NEED_SHAN,
    'cardEffect': HOOK_TYPES.CARD_EFFECT,
    'distanceLimit': HOOK_TYPES.DISTANCE_LIMIT,
    'afterTarget': HOOK_TYPES.SHA_USE_BEFORE,
    'healBonus': HOOK_TYPES.HEAL_BONUS,
    'useTrick': HOOK_TYPES.USE_TRICK,
    'lord': HOOK_TYPES.LORD_SKILL,
    'phaseUse': HOOK_TYPES.PHASE_USE,
    'equipChange': HOOK_TYPES.EQUIP_CHANGE,
    'flipOrChain': HOOK_TYPES.FLIP_OR_CHAIN,
    'shaDodged': HOOK_TYPES.SHA_DODGED,
    'cardLost': HOOK_TYPES.CARD_LOST
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        HOOK_TYPES,
        HOOK_PRIORITIES,
        TRIGGER_TO_HOOK_MAPPING
    };
}
