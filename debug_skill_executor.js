const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

// 直接尝试通过 node 编译 SkillExecutor.js 看看能不能得到更详细的错误
console.log('Testing SkillExecutor.js...');

const testFile = `
import('file://${__dirname.replace(/\\/g, '/')}/server/src/services/SkillExecutor.js')
    .then(mod => {
        console.log('✓ Loaded SkillExecutor');
    })
    .catch(err => {
        console.error('✗ ERROR:');
        console.error(err.message);
        console.error(err.stack);
    });
`;

fs.writeFileSync(path.join(__dirname, 'test_skill_executor.mjs'), testFile, 'utf8');

console.log('Running test...');
try {
    const output = execSync('node test_skill_executor.mjs', {
        cwd: __dirname,
        encoding: 'utf8',
        stdio: 'inherit'
    });
    console.log(output);
} catch (err) {
    // 这是预期的，因为有错误
}

// 现在我们来逐函数解析 SkillExecutor.js 来定位问题
console.log('\n\nParsing SkillExecutor.js to find the issue...');
const content = fs.readFileSync(path.join(__dirname, 'server/src/services/SkillExecutor.js'), 'utf8');
const lines = content.split('\n');

// 我们要找的问题：在同一个函数作用域里声明了两次 suit
let braceStack = [];
let currentScope = [];
let functions = [];

for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNum = i + 1;
    
    // 检测函数开始
    const funcMatch = line.match(/^\s*(async\s+)?(\w+)\s*\(([^)]*)\)\s*{/);
    if (funcMatch && !line.match(/^\s*(if|for|while|switch|catch|try|return)\s/)) {
        // 保存当前函数信息
        const funcInfo = {
            name: funcMatch[2],
            line: lineNum,
            hasSuitParam: funcMatch[3].includes('suit'),
            suitDeclarations: [],
            braceCount: 1
        };
        functions.push(funcInfo);
        braceStack.push({ type: 'func', funcInfo });
        console.log(`Found function: ${funcInfo.name} at line ${lineNum}, hasSuitParam=${funcInfo.hasSuitParam}`);
    } else {
        // 更新括号栈
        for (let j = 0; j < line.length; j++) {
            if (line[j] === '{') {
                if (braceStack.length > 0) {
                    braceStack[braceStack.length - 1].funcInfo.braceCount++;
                }
                braceStack.push({ type: 'block' });
            } else if (line[j] === '}') {
                braceStack.pop();
                if (braceStack.length > 0 && braceStack[braceStack.length - 1].type === 'func') {
                    braceStack[braceStack.length - 1].funcInfo.braceCount--;
                }
            }
        }
    }
    
    // 检查 suit 声明
    const suitMatch = line.match(/^\s*(const|let|var)\s+suit\s*[=;]/);
    if (suitMatch && braceStack.length > 0) {
        // 找到最近的函数
        for (let f = functions.length - 1; f >= 0; f--) {
            if (functions[f].braceCount > 0) {
                functions[f].suitDeclarations.push(lineNum);
                console.log(`  Suit declaration at line ${lineNum} in function ${functions[f].name}`);
                break;
            }
        }
    }
}

console.log('\n\nChecking for functions with multiple suit declarations or suit param + declare:');
for (const func of functions) {
    if (func.suitDeclarations.length > 1 || (func.hasSuitParam && func.suitDeclarations.length > 0)) {
        console.log(`⚠️  Function ${func.name} (line ${func.line}):`);
        console.log(`  hasSuitParam: ${func.hasSuitParam}`);
        console.log(`  suit declarations at lines: ${func.suitDeclarations.join(', ')}`);
    }
}
