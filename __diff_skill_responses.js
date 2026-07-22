// 交叉对比：服务端 askSkillUse 的 responseType 列表 vs 客户端 onResponseRequired 处理的 responseType
const serverTypes = new Set([
    'bagua','beige','biyue','faen','fangzhu','fanjian','fankui','fencheng','ganglie',
    'guanshi_activate','guanxing','guicai','guidao','guose','hanbing_choice','hangshang',
    'jianxiong','jieyin','jijiu','jingce','jiushi','jizhi','juece','kurou','leiji',
    'lianhuan','lianying','lijian','liuli','longdan','luanji','luanwu','luoyi','luoying',
    'mengjin','mieji','niepan','qianxi','qingnang','qixi','rende','songwei','tiandu',
    'tianyi','tieji','wusheng','xiaoji','yiji','yingzi','zhiheng','zhuque_convert'
]);

// 客户端 case 直接处理
const clientCaseTypes = new Set([
    'tuxi_target','tianyi_target','jieyin_target','liuli','fangzhu','shan','sha','tao',
    'jiushi','niepan','huogong_show','huogong_match','judge','guohe_select','shunshou_select',
    'hanbing_choice','mengjin_select','wuxie','guanshi_activate','qinglong_continue',
    'qilin_discard','wugu_select','fankui_select','pindian_select','guicai','guidao',
    'leiji_target','juece_target','bagua','yiji_distribute','beige','beige_club_discard',
    'guanxing_arrange','fanjian_suit','fanjian_card'
]);

// 客户端 isYesNoType 弹 yes/no 框（GameResponseDialog.js:663）
const clientYesNoTypes = new Set([
    'ganglie','ganglie_choice','cixiong','zhuque_convert','fankui','jianxiong','tieji',
    'tuxi','luoyi','leiji','yiji','fangzhu_ask','jizhi','tiandu','guanxing','biyue',
    'lianying','xiaoji','jingce','hangshang','mengjin','luoying','faen','songwei','qianxi',
    'yingzi','jiushi','jijiu','niepan','bagua','zhiheng','tianyi','wusheng','longdan',
    'guose','kurou','rende','qixi','lianhuan','lijian','jieyin','qingnang','luanji',
    'luanwu','beige','fencheng','guicai','guidao','fanjian','juece','mieji'
]);

// 客户端走 _handleSkillResponseWithRevealCheck（如果 responseType 在 SKILL_DATABASE 中）的隐式处理
// GameResponseDialog.js 的 showOnlineResponseDialog 默认走 yesNo 当 isYesNoType=true
// 实际未在 isYesNoType 也未在 case 里的 responseType → 走到 else: showOnlineResponseDialog 默认 yesNo
// （因为 cards 列表默认是 hand.slice()，可能误显手牌）

// 综合已处理类型
const clientAll = new Set([...clientCaseTypes, ...clientYesNoTypes]);

console.log('=== 服务端 askSkillUse 总数 ===', serverTypes.size);
console.log('=== 客户端 onResponseRequired 已处理总数 ===', clientAll.size);
console.log('');

// 服务端有，客户端未直接处理（不区分大小写）
const missing = [];
for (const t of serverTypes) {
    if (!clientCaseTypes.has(t) && !clientYesNoTypes.has(t)) {
        missing.push(t);
    }
}
console.log('=== 服务端 askSkillUse 但客户端 onResponseRequired 未特殊处理 ===', missing.length);
console.log(missing.sort());
console.log('');

// 客户端有，服务端没有
const serverMissing = [];
for (const t of clientAll) {
    if (!serverTypes.has(t)) {
        serverMissing.push(t);
    }
}
console.log('=== 客户端有处理但服务端没注册 askSkillUse ===', serverMissing.length);
console.log(serverMissing.sort());
