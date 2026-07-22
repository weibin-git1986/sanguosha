// 检查 server 端所有 emit('response_required', ...) 的字段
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

const files = walk('server/src');
for (const f of files) {
    const content = fs.readFileSync(f, 'utf8');
    const lines = content.split('\n');
    for (let i = 0; i < lines.length; i++) {
        if (lines[i].includes("emit('response_required'") || lines[i].includes('emit("response_required"')) {
            // Print 5 lines before
            for (let j = Math.max(0, i - 8); j <= i + 2; j++) {
                const prefix = j === i ? '→' : ' ';
                console.log(`${prefix} ${f}:${j+1}  ${lines[j]}`);
            }
            console.log('---');
        }
    }
}
