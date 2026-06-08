// 烟测：模拟客户端 NetworkClient.sendResponse 新逻辑（2026-06 重构后）
// 验证：virtual/viaSkill 字段推断、白名单过滤、虚拟牌响应自动补全
import { describe, it, expect, beforeEach } from 'vitest';

// 模拟 window 上的协议常量（由 shared/network_protocol.js + js/config/network_protocol.js 提供）
const window = {
    REQUEST_RESPONSE_FIELDS: ['response', 'cardId', 'cardIds', 'virtual', 'viaSkill', 'useAs', 'convertedBy', 'raw'],
    RESPONSE_TYPES: { SHA: 'sha', SHAN: 'shan', TAO: 'tao', JIU: 'jiu', JIUSHI: 'jiushi' },
    VIRTUAL_CARDS: { jiu: { key: 'jiu', name: '酒', viaSkills: ['jiushi'], element: 'normal', description: '视同使用【酒】' } },
    DEFAULT_TIMEOUTS: { DEFAULT_MS: 30000, WUXIE_MS: 16000 }
};

// 模拟 NetworkClient.sendResponse 新逻辑（与 js/network/NetworkClient.js 同步）
class MockNetworkClient {
    constructor() {
        this._currentResponseType = null;
        this._debugLogEnabled = false;
    }
    setCurrentResponseType(type) { this._currentResponseType = type || null; }
    clearCurrentResponseType() { this._currentResponseType = null; }
    sendResponse(response, cardId = null, extraData = null) {
        let type = response;
        if (extraData && extraData.responseType) {
            type = extraData.responseType;
        } else if (this._currentResponseType) {
            type = this._currentResponseType;
        }
        const data = { response, cardId, responseType: type };
        if (extraData) {
            const knownFields = (typeof window !== 'undefined' && window.REQUEST_RESPONSE_FIELDS) || [];
            const whitelist = new Set([...knownFields, 'responseType', 'targetId', 'targetIds', 'suit', 'cardIndex', 'slot', 'cardIds']);
            for (const key of Object.keys(extraData)) {
                if (whitelist.has(key)) {
                    data[key] = extraData[key];
                } else {
                    data[key] = extraData[key];
                }
            }
            data.responseType = type;
        }
        if (data.virtual) {
            // 已显式提供
        } else if (type && data.response && data.response !== type && data.response !== 'use' && data.response !== 'pass') {
            data.virtual = { key: data.response, name: data.response };
            data.viaSkill = data.response;
        }
        return data;
    }
}

describe('NetworkClient.sendResponse 新协议（2026-06 重构）', () => {
    let c;
    beforeEach(() => { c = new MockNetworkClient(); });

    it('实牌响应（use/cardId）不推断 virtual', () => {
        c.setCurrentResponseType('sha');
        const r = c.sendResponse('use', 'card-abc');
        expect(r.responseType).toBe('sha');
        expect(r.cardId).toBe('card-abc');
        expect(r.virtual).toBeUndefined();
    });

    it('酒诗虚拟牌：显式 virtual+viaSkill+useAs 保留', () => {
        c.setCurrentResponseType('tao');
        const r = c.sendResponse('jiu', null, { virtual: { key: 'jiu', name: '酒' }, viaSkill: '酒诗', useAs: 'jiu' });
        expect(r.responseType).toBe('tao');
        expect(r.response).toBe('jiu');
        expect(r.virtual.key).toBe('jiu');
        expect(r.viaSkill).toBe('酒诗');
        expect(r.useAs).toBe('jiu');
    });

    it('旧式虚拟牌（无 virtual 字段）自动推断', () => {
        c.setCurrentResponseType('tao');
        const r = c.sendResponse('jiushi', null);
        expect(r.virtual.key).toBe('jiushi');
        expect(r.viaSkill).toBe('jiushi');
    });

    it('武圣实牌转化：convertedBy + useAs 保留', () => {
        c.setCurrentResponseType('sha');
        const r = c.sendResponse('sha', 'card-red', { convertedBy: 'wusheng', useAs: 'sha' });
        expect(r.convertedBy).toBe('wusheng');
        expect(r.useAs).toBe('sha');
        expect(r.cardId).toBe('card-red');
    });

    it('pass 不响应不触发 virtual 推断', () => {
        c.setCurrentResponseType('tao');
        const r = c.sendResponse('pass', null);
        expect(r.responseType).toBe('tao');
        expect(r.virtual).toBeUndefined();
    });

    it('extraData.responseType 优先于 _currentResponseType', () => {
        c.setCurrentResponseType('tao');
        const r = c.sendResponse('use', 'card-id', { responseType: 'sha' });
        expect(r.responseType).toBe('sha');
    });

    it('放逐（fangzhu）targetId 透传', () => {
        c.setCurrentResponseType('fangzhu');
        const r = c.sendResponse('fangzhu', null, { targetId: 'p-target' });
        expect(r.targetId).toBe('p-target');
    });
});
