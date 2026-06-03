const fs = require('fs');
const path = require('path');

function findParamAndDeclareSuit(filePath) {
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split('\n');
    const results = [];
    let currentFunctionHasSuitParam = false;
    let currentFunctionStartLine = null;
    let braceCount = 0;

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmed = line.trim();

        const functionMatch = trimmed.match(/^(async\s+)?(\w+)\s*\(([^)]*)\)\s*{/);
        if (functionMatch && !trimmed.match(/^(if|for|while|switch|catch|try|return|const|let|var)\s/)) {
            const params = functionMatch[3];
            if (params.includes('suit')) {
                currentFunctionHasSuitParam = true;
                currentFunctionStartLine = i + 1;
                braceCount = 1;
            } else {
                currentFunctionHasSuitParam = false;
            }
        } else {
            for (const char of line) {
                if (char === '{') braceCount++;
                if (char === '}') {
                    braceCount--;
                    if (braceCount === 0) currentFunctionHasSuitParam = false;
                }
            }
        }

        const suitMatch = line.match(/^\s*(const|let|var)\s+suit\s*[=;]/);
        if (suitMatch && currentFunctionHasSuitParam) {
            results.push({
                file: filePath,
                functionLine: currentFunctionStartLine,
                declarationLine: i + 1
            });
        }
    }

    return results;
}

const directories = ['server/src/services', 'js/core', 'server/src/models', 'js/skills', 'js/network'];
const allResults = [];

for (const dir of directories) {
    const fullDir = path.join(__dirname, dir);
    if (fs.existsSync(fullDir)) {
        const files = fs.readdirSync(fullDir);
        for (const file of files) {
            if (file.endsWith('.js')) {
                const filePath = path.join(fullDir, file);
                const results = findParamAndDeclareSuit(filePath);
                if (results.length > 0) {
                    allResults.push(...results);
                }
            }
        }
    }
}

console.log('Found duplicate suit (param + declare):');
console.log(JSON.stringify(allResults, null, 2));
