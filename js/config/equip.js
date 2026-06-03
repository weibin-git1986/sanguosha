// 装备图标数据库 - 用于联机模式装备效果动画
// 图片资源请放入 images/equip/ 目录
const EQUIP_DATABASE = {
    '诸葛连弩': { name: '诸葛连弩', icon: 'images/equip/guangnur.jpg' },
    '青釭剑': { name: '青釭剑', icon: 'images/equip/qinggangjian.jpg' },
    '青龙偃月刀': { name: '青龙偃月刀', icon: 'images/equip/qinglongyanyuedao.jpg' },
    '丈八蛇矛': { name: '丈八蛇矛', icon: 'images/equip/zhangbasheimao.jpg' },
    '贯石斧': { name: '贯石斧', icon: 'images/equip/guanshiphu.jpg' },
    '麒麟弓': { name: '麒麟弓', icon: 'images/equip/qilingong.jpg' },
    '八卦阵': { name: '八卦阵', icon: 'images/equip/baguazhen.jpg' },
    '仁王盾': { name: '仁王盾', icon: 'images/equip/renwangdun.jpg' },
    '藤甲': { name: '藤甲', icon: 'images/equip/tengjia.jpg' },
    '寒冰剑': { name: '寒冰剑', icon: 'images/equip/hanbingjian.jpg' },
    '古锭刀': { name: '古锭刀', icon: 'images/equip/guandao.jpg' },
    '赤兔': { name: '赤兔', icon: 'images/equip/zhutou.jpg' },
    '大宛': { name: '大宛', icon: 'images/equip/dawu.jpg' },
    '紫骍': { name: '紫骍', icon: 'images/equip/zhiyin.jpg' },
    '的卢': { name: '的卢', icon: 'images/equip/dolu.jpg' },
    '爪黄飞电': { name: '爪黄飞电', icon: 'images/equip/jiaohuangfeidian.jpg' },
    '绝影': { name: '绝影', icon: 'images/equip/jieshui.jpg' },
    '白银狮子': { name: '白银狮子', icon: 'images/equip/baiyinshizi.jpg' },
    '方天画戟': { name: '方天画戟', icon: 'images/equip/fangtianhuaji.jpg' },
    '朱雀羽扇': { name: '朱雀羽扇', icon: 'images/equip/zhuqueyushan.jpg' },
    '雌雄双股剑': { name: '雌雄双股剑', icon: 'images/equip/zhengxiongdang.jpg' }
};

// 兼容 equipNames 列表中的名称变体
EQUIP_DATABASE['青钢剑'] = EQUIP_DATABASE['青釭剑'];