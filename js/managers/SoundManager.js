// 音效管理器模块
class SoundManager {
    constructor() {
        this.audioContext = null;
        this.enabled = true;
        this.masterVolume = 0.5;

        // 语音配置 - 使用Web Speech API作为默认实现
        this.voiceEnabled = true;
        this.voiceVolume = 1.0;
        this.voiceRate = 1.0;
        this.voicePitch = 1.0;

        // 从 localStorage 恢复用户音效偏好（设置面板入口写入）
        this._loadPersistedSettings();

        // 卡牌语音映射表
        this.cardVoiceMap = {
            'sha': '杀',
            'shan': '闪',
            'juedou': '决斗',
            'wanjian': '万箭',
            'nanman': '南蛮',
            'shunshou': '顺',
            'guohe': '拆',
            'wuzhong': '无中',
            'taoyuan': '桃园',
            'wugu': '五谷',
            'tiesuo': '铁索',
            'wuxie': '无懈',
            'lebusishu': '乐',
            'bingliang': '兵粮',
            'huogong': '火攻',
            'huosha': '火杀',
            'leisha': '雷杀'
        };
        
        // 备用音频文件路径（如果 Web Speech API 不可用）
        this.useAudioFiles = false;  // 是否使用音频文件
        this.audioCache = {};        // 音频缓存
    }

    /**
     * 从 localStorage 恢复音效设置（音效开关/音量/语音开关）
     */
    _loadPersistedSettings() {
        try {
            const raw = localStorage.getItem('sgs-sound-settings');
            if (!raw) return;
            const s = JSON.parse(raw);
            if (typeof s.enabled === 'boolean') this.enabled = s.enabled;
            if (typeof s.voiceEnabled === 'boolean') this.voiceEnabled = s.voiceEnabled;
            if (typeof s.masterVolume === 'number' && s.masterVolume >= 0 && s.masterVolume <= 1) {
                this.masterVolume = s.masterVolume;
            }
        } catch (e) { /* 解析失败时保持默认，不阻断游戏 */ }
    }

    /**
     * 持久化音效设置
     */
    _persistSettings() {
        try {
            localStorage.setItem('sgs-sound-settings', JSON.stringify({
                enabled: this.enabled,
                voiceEnabled: this.voiceEnabled,
                masterVolume: this.masterVolume
            }));
        } catch (e) { /* 存储不可用时静默降级 */ }
    }
    
    init() {
        console.log('SoundManager 初始化开始...');
        
        try {
            this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
            console.log('Web Audio API 初始化成功');
        } catch (e) {
            console.log('声效不可用:', e);
        }
        
        // 检查语音合成支持
        if (!('speechSynthesis' in window)) {
            this.voiceEnabled = false;
        } else {
            // 异步加载语音列表
            this.initVoices();
        }
    }
    
    /**
     * 异步初始化语音列表
     */
    initVoices() {
        // 尝试立即加载
        this.loadVoices();
        
        // 如果语音列表为空，等待 voiceschanged 事件
        if (!this.voices || this.voices.length === 0) {
            // 设置 voiceschanged 事件监听器
            const handleVoicesChanged = () => {
                this.loadVoices();
                
                // 如果加载成功，移除监听器
                if (this.voices && this.voices.length > 0) {
                    window.speechSynthesis.removeEventListener('voiceschanged', handleVoicesChanged);
                }
            };
            
            window.speechSynthesis.addEventListener('voiceschanged', handleVoicesChanged);
            
            // 某些浏览器（如 Edge）需要调用 speak() 才能触发语音加载
            // 创建一个空的语音请求来强制加载
            setTimeout(() => {
                if (!this.voices || this.voices.length === 0) {
                    const dummyUtterance = new SpeechSynthesisUtterance('');
                    dummyUtterance.volume = 0;
                    window.speechSynthesis.speak(dummyUtterance);
                    window.speechSynthesis.cancel();
                }
            }, 100);
            
            // 设置超时，如果长时间无法加载，自动检测音频文件
            setTimeout(() => {
                if (!this.voices || this.voices.length === 0) {
                    // 自动检测音频文件是否存在
                    this.checkAudioFiles();
                }
            }, 3000);
        }
    }
    
    loadVoices() {
        this.voices = window.speechSynthesis.getVoices();
        
        if (this.voices.length > 0) {
            // 优先选择本地语音（避免在线语音服务失败）
            const localVoices = this.voices.filter(v => 
                v.localService || v.name.toLowerCase().includes('microsoft')
            );
            
            // 优先选择中文男声（从本地语音中）
            if (localVoices.length > 0) {
                this.preferredVoice = this.selectMaleVoiceFromList(localVoices);
            }
            
            // 如果没有找到本地中文语音，从所有语音中选择
            if (!this.preferredVoice) {
                this.preferredVoice = this.selectMaleVoice();
            }
        }
    }
    
    /**
     * 检查音频文件是否存在
     */
    checkAudioFiles() {
        console.log('检测音频文件...');
        
        const cardKeys = Object.keys(this.cardVoiceMap);
        let foundCount = 0;
        const checkPromises = cardKeys.map(key => {
            return new Promise((resolve) => {
                const audio = new Audio(`assets/sounds/voice/${key}.mp3`);
                audio.oncanplaythrough = () => {
                    foundCount++;
                    resolve(true);
                };
                audio.onerror = () => {
                    resolve(false);
                };
                // 设置超时
                setTimeout(() => resolve(false), 1000);
            });
        });
        
        Promise.all(checkPromises).then(() => {
            if (foundCount > 0) {
                console.log(`检测到 ${foundCount} 个音频文件，自动启用音频文件模式`);
                this.enableAudioFileMode();
                console.log('音频文件模式已启用，刷新页面后生效');
                console.log('或者输入 location.reload() 刷新页面');
            } else {
                console.warn('未检测到音频文件，请按以下步骤操作:');
                console.warn('1. 安装 Windows 中文语音包');
                console.warn('   设置 → 时间和语言 → 语音 → 添加语音 → 中文(简体)');
                console.warn('');
                console.warn('2. 或创建音频文件放入 assets/sounds/voice/ 目录');
                console.warn('   文件名: sha.mp3, shan.mp3, juedou.mp3 等');
            }
        });
    }
    
    /**
     * 从指定列表中选择男声
     */
    selectMaleVoiceFromList(voiceList) {
        if (!voiceList || voiceList.length === 0) return null;
        
        // 中文男声关键词
        const maleKeywords = [
            '男', 'male', 'nan', 
            'Yunjian', 'Yunxi', 'Kangkang',
            'Microsoft Huihui', 'Microsoft Kangkang', 'Microsoft Yaoyao'
        ];
        
        // 首先尝试找中文男声
        for (const keyword of maleKeywords) {
            const voice = voiceList.find(v => 
                (v.lang.includes('zh') || v.lang.includes('CN')) &&
                v.name.toLowerCase().includes(keyword.toLowerCase())
            );
            if (voice) return voice;
        }
        
        // 找 Microsoft 的中文语音
        const msVoice = voiceList.find(v => 
            (v.lang.includes('zh') || v.lang.includes('CN')) &&
            v.name.toLowerCase().includes('microsoft')
        );
        if (msVoice) return msVoice;
        
        // 退而求其次，找任何中文语音
        return voiceList.find(v => v.lang.includes('zh') || v.lang.includes('CN'));
    }
    
    selectMaleVoice() {
        if (!this.voices || this.voices.length === 0) return null;
        
        // 中文男声关键词（Windows 系统常见的 Microsoft 语音）
        const maleKeywords = [
            '男', 'male', 'nan', 
            'Yunjian', 'Yunxi', 'Yunxia', 'Kangkang',
            'Microsoft Huihui', 'Microsoft Kangkang', 'Microsoft Yaoyao'
        ];
        
        // 首先尝试找中文男声
        for (const keyword of maleKeywords) {
            const voice = this.voices.find(v => 
                (v.lang.includes('zh') || v.lang.includes('CN')) &&
                v.name.toLowerCase().includes(keyword.toLowerCase())
            );
            if (voice) {
                return voice;
            }
        }
        
        // 找 Microsoft 的中文语音（通常是 Windows 自带的）
        const msVoice = this.voices.find(v => 
            (v.lang.includes('zh') || v.lang.includes('CN')) &&
            v.name.toLowerCase().includes('microsoft')
        );
        if (msVoice) {
            return msVoice;
        }
        
        // 退而求其次，找任何中文语音
        const zhVoice = this.voices.find(v => 
            v.lang.includes('zh') || v.lang.includes('CN')
        );
        if (zhVoice) {
            return zhVoice;
        }
        
        // 如果没有中文语音，返回 null（使用系统默认）
        return null;
    }
    
    resume() {
        if (this.audioContext && this.audioContext.state === 'suspended') {
            this.audioContext.resume();
        }
    }
    
    // ========== 音效播放方法 ==========
    
    playTone(frequency, duration, type = 'sine', volume = 0.3) {
        if (!this.enabled || !this.audioContext) return;
        
        const oscillator = this.audioContext.createOscillator();
        const gainNode = this.audioContext.createGain();
        
        oscillator.type = type;
        oscillator.frequency.value = frequency;
        
        gainNode.gain.value = volume * this.masterVolume;
        gainNode.gain.exponentialRampToValueAtTime(0.01, this.audioContext.currentTime + duration);
        
        oscillator.connect(gainNode);
        gainNode.connect(this.audioContext.destination);
        
        oscillator.start();
        oscillator.stop(this.audioContext.currentTime + duration);
    }
    
    playChord(frequencies, duration, type = 'sine', volume = 0.3) {
        frequencies.forEach((freq, index) => {
            setTimeout(() => {
                this.playTone(freq, duration, type, volume / frequencies.length);
            }, index * 50);
        });
    }
    
    // ========== 语音播放方法 ==========
    
    /**
     * 测试语音系统
     */
    testVoice() {
        // 强制重新加载语音列表
        if ('speechSynthesis' in window) {
            const voices = window.speechSynthesis.getVoices();
            
            if (voices.length > 0) {
                // 重新选择语音
                this.voices = voices;
                this.preferredVoice = this.selectMaleVoice();
                
                // 播放测试语音
                setTimeout(() => {
                    this.speak('测试语音', { rate: 1.0, pitch: 0.8 });
                }, 100);
            }
        }
    }
    
    /**
     * 播放卡牌语音
     * @param {string} cardKey - 卡牌key (如 'sha', 'shan', 'juedou' 等)
     * @param {Object} options - 可选配置
     *   - force: 是否强制播放，无视voiceEnabled设置
     *   - onEnd: 播放结束回调
     */
    playCardVoice(cardKey, options = {}) {
        if (!this.voiceEnabled && !options.force) {
            return;
        }
        
        const voiceText = this.cardVoiceMap[cardKey];
        if (!voiceText) {
            return;
        }
        
        // 如果启用了音频文件模式，直接使用音频文件
        if (this.useAudioFiles) {
            this.playCardVoiceAudio(cardKey);
            return;
        }
        
        // 检查语音列表是否已加载
        if (!this.voices || this.voices.length === 0) {
            // 播放备用音效作为提示
            this.playCardUse();
            return;
        }
        
        // 使用较低的音调，更接近男声
        const voiceOptions = {
            ...options,
            pitch: options.pitch || 0.8,  // 降低音调，更像男声
            rate: options.rate || 1.1     // 稍微加快语速
        };
        
        this.speak(voiceText, voiceOptions);
    }
    
    /**
     * 使用音频文件播放卡牌语音（备用方案）
     * @param {string} cardKey - 卡牌key
     */
    playCardVoiceAudio(cardKey) {
        // 音频文件路径
        const audioPath = `assets/sounds/voice/${cardKey}.mp3`;
        
        // 检查缓存
        if (this.audioCache[cardKey]) {
            this.audioCache[cardKey].currentTime = 0;
            this.audioCache[cardKey].play().catch(e => {
                this.playCardUse();
            });
            return;
        }
        
        // 创建新的音频对象
        const audio = new Audio(audioPath);
        // 音量联动 masterVolume
        audio.volume = this.voiceVolume * this.masterVolume;
        
        // 添加加载超时
        const loadTimeout = setTimeout(() => {
            this.playCardUse();
        }, 3000);
        
        audio.oncanplaythrough = () => {
            clearTimeout(loadTimeout);
            this.audioCache[cardKey] = audio;
            audio.play().catch(e => {
                this.playCardUse();
            });
        };
        
        audio.onerror = (e) => {
            clearTimeout(loadTimeout);
            // 回退到音效
            this.playCardUse();
        };
        
        // 开始加载
        audio.load();
    }
    
    /**
     * 启用音频文件模式
     */
    enableAudioFileMode() {
        this.useAudioFiles = true;
        console.log('已启用音频文件模式');
    }
    
    /**
     * 通用语音合成方法
     * @param {string} text - 要播放的文本
     * @param {Object} options - 可选配置
     *   - rate: 语速 (0.1-10, 默认1.0)
     *   - pitch: 音调 (0-2, 默认1.0)
     *   - volume: 音量 (0-1, 默认1.0)
     *   - onEnd: 播放结束回调
     *   - onError: 错误回调
     */
    speak(text, options = {}) {
        if (!('speechSynthesis' in window)) {
            return;
        }
        
        // 确保语音列表已加载
        if (!this.voices || this.voices.length === 0) {
            this.loadVoices();
            
            // 如果仍然为空，可能是浏览器需要更多时间
            if (!this.voices || this.voices.length === 0) {
                return;
            }
        }
        
        // 取消之前的语音
        window.speechSynthesis.cancel();
        
        // 清除之前的 interval
        if (this.speechResumeInterval) {
            clearInterval(this.speechResumeInterval);
        }
        
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = options.rate || this.voiceRate;
        utterance.pitch = options.pitch || this.voicePitch;
        // 音量联动 masterVolume（主音量控制面板可全局调节）
        utterance.volume = options.volume || (this.voiceVolume * this.masterVolume);
        utterance.lang = 'zh-CN';
        
        // 使用预选的男声，如果没有则不设置（使用系统默认）
        if (this.preferredVoice) {
            utterance.voice = this.preferredVoice;
        }
        
        let hasStarted = false;
        
        // 添加事件监听
        utterance.onstart = () => {
            hasStarted = true;
        };
        
        utterance.onend = () => {
            clearInterval(this.speechResumeInterval);
            if (options.onEnd) options.onEnd();
        };
        
        utterance.onerror = (e) => {
            clearInterval(this.speechResumeInterval);
            
            // 如果是因为没有声音导致的错误，尝试不设置特定声音重试
            if (e.error === 'synthesis-failed' && utterance.voice) {
                this.retryWithDefaultVoice(text, options);
            }
            
            if (options.onError) options.onError(e);
        };
        
        // 某些浏览器需要恢复 audio context
        if (this.audioContext && this.audioContext.state === 'suspended') {
            this.audioContext.resume();
        }
        
        // 尝试播放
        try {
            window.speechSynthesis.speak(utterance);

            // Chrome 兼容性处理：定期调用 resume()
            this.speechResumeInterval = setInterval(() => {
                if (window.speechSynthesis.paused) {
                    window.speechSynthesis.resume();
                }
                // 如果语音队列中有语音但长时间未开始，可能是卡住了
                if (!hasStarted && window.speechSynthesis.pending) {
                    window.speechSynthesis.resume();
                }
            }, 100);

            // 设置超时，如果语音长时间未开始播放，自动清理
            setTimeout(() => {
                if (!hasStarted) {
                    clearInterval(this.speechResumeInterval);
                }
            }, 5000);

            // 兜底保护：Chrome 已知 bug——语音开始后 onend 可能不触发，
            // 此时 resume interval 会永久运行（每 100ms 一次）。
            // 按文本长度估算最长播放时长（中文约 4 字/秒），超时强制清理。
            const maxMs = Math.min((text.length / 4) * 1000 / (utterance.rate || 1) + 5000, 30000);
            setTimeout(() => {
                if (this.speechResumeInterval) {
                    clearInterval(this.speechResumeInterval);
                    this.speechResumeInterval = null;
                }
            }, maxMs);

        } catch (err) {
            clearInterval(this.speechResumeInterval);
        }
    }
    
    /**
     * 使用系统默认声音重试
     */
    retryWithDefaultVoice(text, options) {
        setTimeout(() => {
            const utterance = new SpeechSynthesisUtterance(text);
            utterance.rate = options.rate || this.voiceRate;
            utterance.pitch = options.pitch || this.voicePitch;
            utterance.volume = options.volume || this.voiceVolume;
            utterance.lang = 'zh-CN';
            // 不设置 voice，使用系统默认
            
            utterance.onend = () => {
                if (options.onEnd) options.onEnd();
            };
            
            utterance.onerror = (e) => {
                if (options.onError) options.onError(e);
            };
            
            window.speechSynthesis.speak(utterance);
        }, 100);
    }
    
    /**
     * 注册新的卡牌语音
     * @param {string} cardKey - 卡牌key
     * @param {string} voiceText - 对应的语音文本
     */
    registerCardVoice(cardKey, voiceText) {
        this.cardVoiceMap[cardKey] = voiceText;
    }
    
    /**
     * 批量注册卡牌语音
     * @param {Object} voiceMap - { cardKey: voiceText, ... }
     */
    registerCardVoices(voiceMap) {
        Object.assign(this.cardVoiceMap, voiceMap);
    }
    
    /**
     * 设置语音开关
     * @param {boolean} enabled - 是否启用
     */
    setVoiceEnabled(enabled) {
        this.voiceEnabled = enabled;
        this._persistSettings();
    }

    /**
     * 切换语音开关状态
     * @returns {boolean} 切换后的状态
     */
    toggleVoice() {
        this.voiceEnabled = !this.voiceEnabled;
        this._persistSettings();
        return this.voiceEnabled;
    }

    // ========== 音效控制接口（设置面板入口） ==========

    /**
     * 设置音效开关（Web Audio 合成音效）
     * @param {boolean} enabled - 是否启用
     */
    setEnabled(enabled) {
        this.enabled = enabled;
        this._persistSettings();
    }

    /**
     * 切换音效开关状态
     * @returns {boolean} 切换后的状态
     */
    toggleEffects() {
        this.enabled = !this.enabled;
        this._persistSettings();
        return this.enabled;
    }

    /**
     * 设置主音量（同时影响合成音效与语音）
     * @param {number} v - 0~1
     */
    setMasterVolume(v) {
        this.masterVolume = Math.max(0, Math.min(1, Number(v) || 0));
        this._persistSettings();
    }

    /**
     * 获取主音量
     * @returns {number} 0~1
     */
    getMasterVolume() {
        return this.masterVolume;
    }
    
    // ========== 原有音效方法 ==========
    
    playCardUse() {
        this.playChord([523, 659, 784], 0.2, 'triangle', 0.2);
    }
    
    playSha() {
        this.playTone(200, 0.1, 'sawtooth', 0.4);
        setTimeout(() => this.playTone(150, 0.15, 'sawtooth', 0.3), 100);
    }
    
    playShan() {
        this.playChord([880, 1175], 0.15, 'sine', 0.25);
    }
    
    playTao() {
        this.playChord([523, 659, 784, 1047], 0.3, 'sine', 0.2);
    }
    
    playTrick() {
        this.playChord([392, 523, 659], 0.25, 'triangle', 0.25);
    }
    
    playEquip() {
        this.playTone(440, 0.15, 'square', 0.15);
        setTimeout(() => this.playTone(554, 0.15, 'square', 0.15), 100);
        setTimeout(() => this.playTone(659, 0.2, 'square', 0.15), 200);
    }
    
    playDamage() {
        this.playTone(100, 0.2, 'sawtooth', 0.5);
        setTimeout(() => this.playTone(80, 0.25, 'sawtooth', 0.4), 100);
    }

    playLoseHp() {
        this.playTone(150, 0.15, 'sine', 0.3);
        setTimeout(() => this.playTone(120, 0.2, 'sine', 0.25), 80);
    }

    playHeal() {
        if (!this.enabled || !this.audioContext) return;
        
        const now = this.audioContext.currentTime;
        const masterVol = this.masterVolume * 0.3;
        
        const notes = [
            { freq: 392, start: 0, dur: 0.25 },
            { freq: 494, start: 0.1, dur: 0.25 },
            { freq: 587, start: 0.2, dur: 0.3 },
            { freq: 784, start: 0.35, dur: 0.4 }
        ];
        
        notes.forEach(note => {
            const osc = this.audioContext.createOscillator();
            const gain = this.audioContext.createGain();
            
            osc.type = 'sine';
            osc.frequency.value = note.freq;
            
            gain.gain.setValueAtTime(0, now + note.start);
            gain.gain.linearRampToValueAtTime(masterVol * 0.7, now + note.start + 0.05);
            gain.gain.exponentialRampToValueAtTime(0.01, now + note.start + note.dur);
            
            osc.connect(gain);
            gain.connect(this.audioContext.destination);
            
            osc.start(now + note.start);
            osc.stop(now + note.start + note.dur);
        });
        
        setTimeout(() => {
            const osc = this.audioContext.createOscillator();
            const gain = this.audioContext.createGain();
            
            osc.type = 'sine';
            osc.frequency.value = 196;
            
            gain.gain.setValueAtTime(masterVol * 0.4, this.audioContext.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.01, this.audioContext.currentTime + 0.6);
            
            osc.connect(gain);
            gain.connect(this.audioContext.destination);
            
            osc.start();
            osc.stop(this.audioContext.currentTime + 0.6);
        }, 50);
    }
    
    playDeath() {
        this.playChord([200, 150, 100], 0.5, 'sawtooth', 0.3);
    }
    
    playSkill() {
        this.playChord([392, 523, 659, 784], 0.3, 'triangle', 0.3);
    }
    
    playVictory() {
        this.playChord([523, 659, 784, 1047], 0.5, 'sine', 0.35);
        setTimeout(() => this.playChord([659, 784, 1047], 0.5, 'sine', 0.3), 500);
    }
    
    playDefeat() {
        this.playChord([300, 250, 200], 0.6, 'sawtooth', 0.3);
    }
    
    playSelect() {
        this.playTone(660, 0.08, 'sine', 0.15);
    }
    
    playConfirm() {
        this.playTone(880, 0.1, 'sine', 0.2);
    }
    
    playCancel() {
        this.playTone(330, 0.1, 'sine', 0.15);
    }
}

const soundManager = new SoundManager();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SoundManager, soundManager };
}
