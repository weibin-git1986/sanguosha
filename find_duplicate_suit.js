const fs = require('fs');
const path = require('path');

function findDuplicateSuitDeclarations(filePath) {
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split('\n');
    const results = [];
    let currentFunctionName = null;
    let suitDeclarationsInCurrentFunction = [];
    let braceCount = 0;
    let braceStack = [];

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmed = line.trim();

        const functionMatch = trimmed.match(/^(async\s+)?(\w+)\s*\([^)]*\)\s*{/);
        if (functionMatch && !trimmed.match(/^(if|for|while|switch|catch|try|return|const|let|var)\s/)) {
            if (currentFunctionName && suitDeclarationsInCurrentFunction.length > 1) {
                results.push({
                    file: filePath,
                    function: currentFunctionName,
                    declarations: suitDeclarationsInCurrentFunction
                });
            }
            currentFunctionName = functionMatch[2];
            suitDeclarationsInCurrentFunction = [];
            braceCount = 1;
            braceStack = [i + 1];
        } else {
            for (const char of line) {
                if (char === '{') {
                    braceCount++;
                    braceStack.push(i + 1);
                } else if (char === '}') {
                    braceCount--;
                    if (braceStack.length > 0) braceStack.pop();
                    if (braceCount === 0 && currentFunctionName) {
                        if (suitDeclarationsInCurrentFunction.length > 1) {
                            results.push({
                                file: filePath,
                                function: currentFunctionName,
                                declarations: suitDeclarationsInCurrentFunction
                            });
                        }
                        currentFunctionName = null;
                        suitDeclarationsInCurrentFunction = [];
                    }
                }
            }
        }

        const suitMatch = line.match(/^\s*(const|let|var)\s+suit\s*[=;]/);
        if (suitMatch && currentFunctionName) {
            suitDeclarationsInCurrentFunction.push(i + 1);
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
                const results = findDuplicateSuitDeclarations(filePath);
                if (results.length > 0) {
                    allResults.push(...results);
                }
            }
        }
    }
}

console.log('Found duplicate suit declarations:');
console.log(JSON.stringify(allResults, null, 2));
