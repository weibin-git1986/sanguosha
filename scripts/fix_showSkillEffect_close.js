#!/usr/bin/env node
// 修复 showSkillEffect 末尾缺失的 if 闭合 }

const fs = require('fs');
const path = require('path');

const ROOT = 'e:/WB/CODE/kimi_sanguosha';

function fixGameFile(filePath) {
    let content = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');

    // 错误模式：playSkillAnimationImmediate(animationData); 后直接跟 4 空格 }
    // 正确应该是：
    //   this.skillAnimationManager.playSkillAnimationImmediate(animationData);
    //     }
    //   }

    const brokenPattern = /            this\.skillAnimationManager\.playSkillAnimationImmediate\(animationData\);\n    \}\n/;
    const fixedReplacement = `            this.skillAnimationManager.playSkillAnimationImmediate(animationData);
        }
    }
`;

    if (brokenPattern.test(content)) {
        content = content.replace(brokenPattern, fixedReplacement);
        const crlf = content.replace(/\n/g, '\r\n');
        fs.writeFileSync(filePath, crlf, 'utf8');
        console.log(`[ok] ${path.relative(ROOT, filePath)}: 修复 showSkillEffect 闭合 }`);
    } else {
        console.log(`[skip] ${path.relative(ROOT, filePath)}: 不需要修复`);
    }
}

console.log('===== 修复 showSkillEffect 闭合 =====\n');
fixGameFile(path.join(ROOT, 'js/core/Game.js'));
fixGameFile(path.join(ROOT, 'js/core/Game_check.js'));
console.log('\n===== 完成 =====');
