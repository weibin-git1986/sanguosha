// 直接测试导入
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

try {
    console.log('Testing SkillExecutor.js...');
    const mod = await import('file://' + path.join(__dirname, 'server/src/services/SkillExecutor.js').replace(/\\/g, '/'));
    console.log('✓ Loaded successfully');
} catch (e) {
    console.error('✗ ERROR:', e.message);
    console.error('\nStack:');
    console.error(e.stack);
    console.error('\n=== Let\'s look at line 1140 around there ===');
    
    const content = fs.readFileSync(path.join(__dirname, 'server/src/services/SkillExecutor.js'), 'utf8');
    const lines = content.split('\n');
    
    for (let i = 1100; i <= 1200; i++) {
        if (lines[i]) {
            console.log(`${i + 1}: ${lines[i]}`);
        }
    }
}
