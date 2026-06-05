/**
 * 三国杀 i18n 架构（Wave6 子波 C M-10 落地）
 * ================================================
 *
 * 目标
 *   替换 500+ 处硬编码中文 error / log 字符串，使错误信息可本地化、可集中维护。
 *
 * 库选型
 *   @messageformat/core（~8KB gzipped，ICU MessageFormat 事实标准，双端可用）
 *   - server 端：node_modules
 *   - client 端：cdn.jsdelivr.net（通过 <script> 暴露 globalThis.MessageFormat）
 *
 * 双端复用
 *   1. 资源（messages）放 JSON，client 与 server 共用同一份 zh-CN.json
 *   2. 运行时（runtime）放 shared/i18n/index.js，UMD 风格
 *      - server: `import { createT, getT } from '../../shared/i18n/index.js'`
 *      - client: 加载 shared/i18n/index.js，访问 window.SGSi18n
 *   3. 调用形态统一为 `t('module.key', { name, count })`，单点替换
 *
 * 关键 key 命名
 *   - 模块.语义，例如 `skill.jijiu.notYourTurn`、`auth.rateLimited`
 *   - 占位符使用 ICU 语法：`{name}` / `{count, plural, ...}`
 *
 * 渐进迁移策略（MVP）
 *   - 本次只迁 3 server + 2 client 共 5 处代表性站点，作为模板
 *   - 后续按 `find . -E "\.(js|mjs)" -l` 抓剩余站点逐批替换
 *
 * 验收
 *   - 错误 key 集中可 grep
 *   - 切换 locale 时同一 key 给出不同语种消息
 *   - 现有 `npm test` 不退化；新增 i18n 单测覆盖 compile / format / 复数
 */
