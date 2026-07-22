// 扫描所有 showOnlineResponseDialog/showResponseDialog 调用中 title 字段
const fs = require('fs');
const path = require('path');

function walk(dir) {
    const results = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) results.push(...walk(p));
        else if (e.name.endsWith('.js')) results.push(p);
    }
    return results;
}

const files = [...walk('js'), ...walk('server/src')];
for (const f of files) {
    const content = fs.readFileSync(f, 'utf8');
    // Find all title: ... patterns within showOnlineResponseDialog or buildDialogOptions or buildSkillDialogOptions
    const lines = content.split('\n');
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (/title\s*:\s*[^,}\n]+/.test(line)) {
            // Filter only relevant lines
            if (line.includes('title:') && (line.includes('buildDialogOptions') || line.includes('buildSkillDialogOptions') ||
                line.includes('showOnlineResponseDialog') || line.includes('title: reason') ||
                line.includes('title: responseType') || line.includes('title: skillName'))) {
                console.log(`${f}:${i+1}  ${line.trim()}`);
            }
        }
    }
}
