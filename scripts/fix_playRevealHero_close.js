#!/usr/bin/env node
// 修复 playRevealHeroAnimation 的 if 闭合 }
// 当前文件状态（错误）：
//   if (...) {
//       await ...;
//   }   ← 4 空格错误（应该是 8 空格）
// 应该改为：
//   if (...) {
//       await ...;
//   }       ← 8 空格，闭合 if
//   }       ← 4 空格，闭合 method

const fs = require('fs');
const path = require('path');

const ROOT = 'e:/WB/CODE/kimi_sanguosha';

function fixGameFile(filePath) {
    let content = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');

    // 找 playRevealHeroAnimation 的 if 闭合
    // 模式：playSkillAnimationManager.playRevealHeroAnimation(player, hero, heroType); 后面跟一个 4 空格的 }
    // 应该是 8 空格 } 然后 4 空格 }
    const brokenPattern = /(            await this\.skillAnimationManager\.playRevealHeroAnimation\(player, hero, heroType\);\n)(    \}\n)/;
    const fixedReplacement = `$1        }\n    }\n`;

    if (brokenPattern.test(content)) {
        content = content.replace(brokenPattern, fixedReplacement);
        const crlf = content.replace(/\n/g, '\r\n');
        fs.writeFileSync(filePath, crlf, 'utf8');
        console.log(`[ok] ${path.relative(ROOT, filePath)}: 修复 playRevealHeroAnimation 闭合`);
    } else {
        console.log(`[skip] ${path.relative(ROOT, filePath)}: 不需要修复`);
    }
}

fixGameFile(path.join(ROOT, 'js/core/Game.js'));
fixGameFile(path.join(ROOT, 'js/core/Game_check.js'));
