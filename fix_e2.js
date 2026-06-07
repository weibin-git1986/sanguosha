// E2: SkillRegistry - keep the explicit list but move it to a top-level const + add a comment explaining why explicit
const fs = require('fs');
const filePath = 'e:\\WB\\CODE\\kimi_sanguosha\\js\\skills\\SkillRegistry.js';
let content = fs.readFileSync(filePath, 'utf8');
const before = content.length;

// Find the registerAllHandlerClasses method and replace it
const startMarker = 'registerAllHandlerClasses() {';
const startIdx = content.indexOf(startMarker);
if (startIdx === -1) {
    console.error('startMarker not found');
    process.exit(1);
}

// Find matching closing brace
let i = content.indexOf('{', startIdx);
let depth = 1;
i++;
while (i < content.length && depth > 0) {
    if (content[i] === '{') depth++;
    else if (content[i] === '}') depth--;
    i++;
}
const blockEnd = i;

const oldBlock = content.substring(startIdx, blockEnd);
console.log('Old block first 80 chars:', JSON.stringify(oldBlock.substring(0, 80)));
console.log('Old block last 80 chars:', JSON.stringify(oldBlock.substring(oldBlock.length - 80)));

// Build the new method - keep the explicit list (49 entries) as inline array literal
// Add a clear comment explaining why we keep an explicit list
const newBlock = `registerAllHandlerClasses() {
        // 显式 skillId -> classRef 映射列表（保留作为项目级技能索引文档）
        // - 显式列出便于审查覆盖范围、新增/删除技能时定位
        // - 全局类引用（FankuiHandler 等）由对应 handler 文件在加载时挂载到全局
        // - 不在表中的 skillId 仍可通过 registerHandlerClass 动态注册
        const handlerModules = [
            { skillId: 'fankui',    classRef: FankuiHandler },
            { skillId: 'ganglie',   classRef: GanglieHandler },
            { skillId: 'yiji',      classRef: YijiHandler },
            { skillId: 'leiji',     classRef: LeijiHandler },
            { skillId: 'guidao',    classRef: GuidaoHandler },
            { skillId: 'huangtian', classRef: HuangtianHandler },
            { skillId: 'jiushi',    classRef: JiushiHandler },
            { skillId: 'niepan',    classRef: NiepanHandler },
            { skillId: 'rende',     classRef: RendeHandler },
            { skillId: 'zhiheng',   classRef: ZhihengHandler },
            { skillId: 'fanjian',   classRef: FanjianHandler },
            { skillId: 'tuxi',      classRef: TuxiHandler },
            { skillId: 'jieyin',    classRef: JieyinHandler },
            { skillId: 'xunlei',    classRef: XunleiHandler },
            { skillId: 'fuji',      classRef: FujiHandler },
            { skillId: 'luanwu',    classRef: LuanwuHandler },
            { skillId: 'paoxiao',   classRef: PaoxiaoHandler },
            { skillId: 'kongcheng', classRef: KongchengHandler },
            { skillId: 'wushuang',  classRef: WushuangHandler },
            { skillId: 'mashu',     classRef: MashuHandler },
            { skillId: 'tieji',     classRef: TiejiHandler },
            { skillId: 'luoyi',     classRef: LuoyiHandler },
            { skillId: 'tianshu',   classRef: TianshuHandler },
            { skillId: 'buqu',      classRef: BuquHandler },
            { skillId: 'weimu',     classRef: WeimuHandler },
            { skillId: 'wansha',    classRef: WanshaHandler },
            { skillId: 'lijian',    classRef: LijianHandler },
            { skillId: 'yingzi',    classRef: YingziHandler },
            { skillId: 'jijiang',   classRef: JijiangHandler },
            { skillId: 'wusheng',   classRef: WushengHandler },
            { skillId: 'longdan',   classRef: LongdanHandler },
            { skillId: 'jianxiong', classRef: JianxiongHandler },
            { skillId: 'hujia',     classRef: HujiaHandler },
            { skillId: 'guicai',    classRef: GuicaiHandler },
            { skillId: 'tiandu',    classRef: TianduHandler },
            { skillId: 'duanchang', classRef: DuanchangHandler },
            { skillId: 'fangzhu',   classRef: FangzhuHandler },
            { skillId: 'songwei',   classRef: SongweiHandler },
            { skillId: 'luoying',   classRef: LuoyingHandler },
            { skillId: 'tianyi',    classRef: TianyiHandler },
            { skillId: 'xiaoji',    classRef: XiaojiHandler },
            { skillId: 'jingce',    classRef: JingceHandler },
            { skillId: 'dingpin',   classRef: DingpinHandler },
            { skillId: 'faen',      classRef: FaenHandler },
            { skillId: 'lianhuan',  classRef: LianhuanHandler },
            { skillId: 'mengjin',   classRef: MengjinHandler },
            { skillId: 'juece',     classRef: JueceHandler },
            { skillId: 'mieji',     classRef: MiejiHandler },
            { skillId: 'fencheng',  classRef: FenchengHandler }
        ];

        for (const { skillId, classRef } of handlerModules) {
            if (classRef) {
                this.registerHandlerClass(skillId, classRef);
            }
        }
    }`;

const fullStart = content.lastIndexOf('    registerAllHandlerClasses()', startIdx);
const newContent = content.substring(0, fullStart) + '    ' + newBlock + content.substring(blockEnd);

console.log('E2: SkillRegistry.js bytes', before, '->', newContent.length);
fs.writeFileSync(filePath, newContent);

// Verify
const verify = fs.readFileSync(filePath, 'utf8');
const handlerCount = (verify.match(/skillId:\s*'[a-z_]+',\s*classRef:/g) || []).length;
console.log('Verify - handler entries:', handlerCount);
