// 烟测：验证 shared/network_protocol.js 通过 vm sandbox 加载，并提供 5 类核心常量 + 3 工具函数
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import vm from 'vm';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

describe('shared/network_protocol 加载烟测（client 端镜像）', () => {
    const sandbox = { console };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    const code = readFileSync(join(__dirname, '../../shared/network_protocol.js'), 'utf-8');
    vm.runInContext(code, sandbox);
    const p = sandbox._sharedNetworkProtocol;

    it('PROTOCOL_VERSION = 1.0.0', () => {
        expect(p.PROTOCOL_VERSION).toBe('1.0.0');
    });

    it('RESPONSE_TYPES 冻结', () => {
        expect(Object.isFrozen(p.RESPONSE_TYPES)).toBe(true);
    });

    it('VIRTUAL_CARDS.jiu 含 jiushi 触发技能', () => {
        expect(p.VIRTUAL_CARDS.jiu.key).toBe('jiu');
        expect(p.VIRTUAL_CARDS.jiu.viaSkills).toContain('jiushi');
    });

    it('SKILL_CONVERT_MAP.sha 含 wusheng/longdan/zhangba', () => {
        expect(p.SKILL_CONVERT_MAP.sha[0].skillId).toBe('wusheng');
        expect(p.SKILL_CONVERT_MAP.sha[1].skillId).toBe('longdan');
        expect(p.SKILL_CONVERT_MAP.sha[2].skillId).toBe('zhangba');
        expect(p.SKILL_CONVERT_MAP.sha[2].combine).toBe(true);
    });

    it('SKILL_CONVERT_MAP.tao.jijiu 仅救援他人时', () => {
        expect(p.SKILL_CONVERT_MAP.tao[0].restrict).toBe('isRescueOthers');
    });

    it('DEFAULT_TIMEOUTS 正确', () => {
        expect(p.DEFAULT_TIMEOUTS.DEFAULT_MS).toBe(30000);
        expect(p.DEFAULT_TIMEOUTS.WUXIE_MS).toBe(16000);
    });

    it('REQUEST_RESPONSE_FIELDS 8 字段', () => {
        expect(p.REQUEST_RESPONSE_FIELDS.length).toBe(8);
        expect(p.REQUEST_RESPONSE_FIELDS[0]).toBe('response');
    });

    it('isValidResponseType 正确判定', () => {
        expect(p.isValidResponseType('sha')).toBe(true);
        expect(p.isValidResponseType('foo')).toBe(false);
        expect(p.isValidResponseType('jiushi')).toBe(true);
    });

    it('createDefaultRequestResponse useAs 默认 = responseType', () => {
        const def = p.createDefaultRequestResponse('tao');
        expect(def.response).toBe('pass');
        expect(def.useAs).toBe('tao');
    });
});
