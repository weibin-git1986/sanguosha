/**
 * 视觉特效层（FxLayer）
 *
 * 背景：移动端"强制横屏"模式会给 body 加 rotate(90deg) transform（js/main.js）。
 * transform 会让 body 成为所有后代 fixed 元素的 containing block，其坐标系是
 * 旋转前的 body 布局空间；而动画元素的定位坐标来自 getBoundingClientRect()，
 * 属于旋转后的视觉坐标系。两者相差一次旋转，直接赋值会导致技能箭头、飞牌、
 * 目标连线、卡牌预览等位置错乱。
 *
 * 本层挂在 documentElement 下（body 的兄弟节点），没有任何 transform 祖先，
 * 其内 fixed 元素的坐标系与 getBoundingClientRect() 完全一致，动画坐标可
 * 零转换直接使用。本层 pointer-events: none，仅收纳纯视觉、无需交互的动画
 * 元素；层叠上靠 DOM 顺序位于游戏界面之上，层内子元素沿用自身 z-index，
 * 与旧挂载方式（document.body）的层叠关系保持一致。
 *
 * 使用方式：将原来 document.body.appendChild(动画元素) 改为
 * FxLayer.get().appendChild(动画元素)。桌面（body 无 transform）下二者
 * 坐标系等价，行为不变。
 */
const FxLayer = (() => {
    // 既有纯视觉动画层：内部元素同样用 getBoundingClientRect 定位，统一收养
    const OWNED_LAYER_IDS = ['card-animation-layer', 'target-lines-layer'];
    let layer = null;

    function ensureLayer() {
        if (!layer || !layer.isConnected) {
            layer = document.getElementById('fx-layer');
            if (!layer) {
                layer = document.createElement('div');
                layer.id = 'fx-layer';
            }
            // 不用 width/height:100%（会跟随 html 的强制横屏尺寸），
            // inset:0 拉伸到包含块 = 初始包含块，覆盖全部视觉坐标区域
            layer.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;pointer-events:none;';
            if (layer.parentNode !== document.documentElement) {
                document.documentElement.appendChild(layer);
            }
        }
        OWNED_LAYER_IDS.forEach((id) => {
            const el = document.getElementById(id);
            if (el && el.parentNode !== layer) {
                layer.appendChild(el);
            }
        });
        return layer;
    }

    /**
     * 朝向敏感元素的 transform 修正（强制横屏专用）
     *
     * 强制横屏时 body 旋转了 90deg，而 fx 层挂在 body 外不随之旋转，
     * 层内"竖版内容"（卡牌正面、技能横幅等）相对界面差 90°（用户看到横躺的牌/横幅）。
     * 激活态统一补一次 rotate(90deg)（绕元素中心，不影响 left/top 定位），
     * 非激活态原样返回，桌面行为不变。
     * @param {string} base 元素原有的 transform（可为空）；调用方把返回值写入 style
     */
    function orientTransform(base) {
        if (!document.documentElement.classList.contains('force-landscape')) {
            return base || '';
        }
        return (base ? base + ' ' : '') + 'rotate(90deg)';
    }

    return { get: ensureLayer, orientTransform };
})();
