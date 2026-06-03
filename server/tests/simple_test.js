console.log('=== 简单测试 ===');
console.log('Node 版本:', process.version);
console.log('当前目录:', process.cwd());

try {
    const path = require('path');
    const fs = require('fs');
    console.log('查找文件:', path.join(__dirname, '../src/services/GameEngine.js'));
    console.log('文件是否存在:', fs.existsSync(path.join(__dirname, '../src/services/GameEngine.js')));
    console.log('测试通过!');
} catch (err) {
    console.error('错误:', err);
}
