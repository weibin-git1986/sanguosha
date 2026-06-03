(function() {
const _SHARED_HERO_DATABASE = {
    'liubei': {
        id: 'liubei',
        name: '刘备',
        faction: 'shu',
        gender: 'male',
        hp: 4,
        avatar: 'images/heroes/liubei.jpg',
        skillIds: ['rende', 'jijiang']
    },
    'guanyu': {
        id: 'guanyu',
        name: '关羽',
        faction: 'shu',
        gender: 'male',
        hp: 4,
        avatar: 'images/heroes/guanyu.jpg',
        skillIds: ['wusheng']
    },
    'zhangfei': {
        id: 'zhangfei',
        name: '张飞',
        faction: 'shu',
        gender: 'male',
        hp: 4,
        avatar: 'images/heroes/zhangfei.jpg',
        skillIds: ['paoxiao']
    },
    'zhaoyun': {
        id: 'zhaoyun',
        name: '赵云',
        faction: 'shu',
        gender: 'male',
        hp: 4,
        avatar: 'images/heroes/zhaoyun.jpg',
        skillIds: ['longdan']
    },
    'caocao': {
        id: 'caocao',
        name: '曹操',
        faction: 'wei',
        gender: 'male',
        hp: 4,
        avatar: 'images/heroes/caocao.jpg',
        skillIds: ['jianxiong', 'hujia']
    },
    'simayi': {
        id: 'simayi',
        name: '司马懿',
        faction: 'wei',
        gender: 'male',
        hp: 3,
        avatar: 'images/heroes/simayi.jpg',
        skillIds: ['fankui', 'guicai']
    },
    'sunquan': {
        id: 'sunquan',
        name: '孙权',
        faction: 'wu',
        gender: 'male',
        hp: 4,
        avatar: 'images/heroes/sunquan.jpg',
        skillIds: ['zhiheng', 'jiuyuan']
    },
    'zhouyu': {
        id: 'zhouyu',
        name: '周瑜',
        faction: 'wu',
        gender: 'male',
        hp: 3,
        avatar: 'images/heroes/zhouyu.jpg',
        skillIds: ['yingzi', 'fanjian']
    },
    'lvbu': {
        id: 'lvbu',
        name: '吕布',
        faction: 'qun',
        gender: 'male',
        hp: 4,
        avatar: 'images/heroes/lvbu.jpg',
        skillIds: ['wushuang']
    },
    'diaochan': {
        id: 'diaochan',
        name: '貂蝉',
        faction: 'qun',
        gender: 'female',
        hp: 3,
        avatar: 'images/heroes/diaochan.jpg',
        skillIds: ['lijian', 'biyue']
    },
    'zhugeliang': {
        id: 'zhugeliang',
        name: '诸葛亮',
        faction: 'shu',
        gender: 'male',
        hp: 3,
        avatar: 'images/heroes/zhugeliang.jpg',
        skillIds: ['guanxing', 'kongcheng']
    },
    'huangyueying': {
        id: 'huangyueying',
        name: '黄月英',
        faction: 'shu',
        gender: 'female',
        hp: 3,
        avatar: 'images/heroes/huangyueying.jpg',
        skillIds: ['jizhi', 'qicai']
    },
    'machao': {
        id: 'machao',
        name: '马超',
        faction: 'shu',
        gender: 'male',
        hp: 4,
        avatar: 'images/heroes/machao.jpg',
        skillIds: ['mashu', 'tieji']
    },
    'xuchu': {
        id: 'xuchu',
        name: '许褚',
        faction: 'wei',
        gender: 'male',
        hp: 4,
        avatar: 'images/heroes/xuchu.jpg',
        skillIds: ['luoyi']
    },
    'guojia': {
        id: 'guojia',
        name: '郭嘉',
        faction: 'wei',
        gender: 'male',
        hp: 3,
        avatar: 'images/heroes/guojia.jpg',
        skillIds: ['tiandu', 'yiji']
    },
    'xiahouyuan': {
        id: 'xiahouyuan',
        name: '夏侯惇',
        faction: 'wei',
        gender: 'male',
        hp: 4,
        avatar: 'images/heroes/xiahouchun.jpg',
        skillIds: ['ganglie']
    },
    'zhangliao': {
        id: 'zhangliao',
        name: '张辽',
        faction: 'wei',
        gender: 'male',
        hp: 4,
        avatar: 'images/heroes/zhangliao.jpg',
        skillIds: ['tuxi']
    },
    'luxun': {
        id: 'luxun',
        name: '陆逊',
        faction: 'wu',
        gender: 'male',
        hp: 3,
        avatar: 'images/heroes/luxun.jpg',
        skillIds: ['qianxun', 'lianying']
    },
    'ganning': {
        id: 'ganning',
        name: '甘宁',
        faction: 'wu',
        gender: 'male',
        hp: 4,
        avatar: 'images/heroes/ganning.jpg',
        skillIds: ['qixi']
    },
    'huanggai': {
        id: 'huanggai',
        name: '黄盖',
        faction: 'wu',
        gender: 'male',
        hp: 4,
        avatar: 'images/heroes/huanggai.jpg',
        skillIds: ['kurou']
    },
    'daqiao': {
        id: 'daqiao',
        name: '大乔',
        faction: 'wu',
        gender: 'female',
        hp: 3,
        avatar: 'images/heroes/daqiao.jpg',
        skillIds: ['guose', 'liuli']
    },
    'huatuo': {
        id: 'huatuo',
        name: '华佗',
        faction: 'qun',
        gender: 'male',
        hp: 3,
        avatar: 'images/heroes/huatuo.jpg',
        skillIds: ['qingnang', 'jijiu']
    },
    'zhangjiao': {
        id: 'zhangjiao',
        name: '张角',
        faction: 'qun',
        gender: 'male',
        hp: 3,
        avatar: 'images/heroes/zhangjiao.jpg',
        skillIds: ['leiji', 'guidao', 'huangtian']
    },
    'yuanshao': {
        id: 'yuanshao',
        name: '袁绍',
        faction: 'qun',
        gender: 'male',
        hp: 4,
        avatar: 'images/heroes/yuanshao.jpg',
        skillIds: ['luanji']
    },
    'caimao': {
        id: 'caimao',
        name: '蔡文姬',
        faction: 'qun',
        gender: 'female',
        hp: 3,
        avatar: 'images/heroes/caiwenji.jpg',
        skillIds: ['beige', 'duanchang']
    },
    'caopi': {
        id: 'caopi',
        name: '曹丕',
        faction: 'wei',
        gender: 'male',
        hp: 3,
        avatar: 'images/heroes/caopi.jpg',
        skillIds: ['hangshang', 'fangzhu', 'songwei']
    },
    'caozhi': {
        id: 'caozhi',
        name: '曹植',
        faction: 'wei',
        gender: 'male',
        hp: 3,
        avatar: 'images/heroes/caozhi.jpg',
        skillIds: ['luoying', 'jiushi']
    },
    'taishici': {
        id: 'taishici',
        name: '太史慈',
        faction: 'wu',
        gender: 'male',
        hp: 4,
        avatar: 'images/heroes/taishici.jpg',
        skillIds: ['tianyi']
    },
    'sunshangxiang': {
        id: 'sunshangxiang',
        name: '孙尚香',
        faction: 'wu',
        gender: 'female',
        hp: 3,
        avatar: 'images/heroes/sunshangxiang.jpg',
        skillIds: ['xiaoji', 'jieyin']
    },
    'madai': {
        id: 'madai',
        name: '马岱',
        faction: 'shu',
        gender: 'male',
        hp: 4,
        avatar: 'images/heroes/madai.jpg',
        skillIds: ['mashu', 'qianxi']
    },
    'guohuai': {
        id: 'guohuai',
        name: '郭淮',
        faction: 'wei',
        gender: 'male',
        hp: 4,
        avatar: 'images/heroes/guohuai.jpg',
        skillIds: ['jingce']
    },
    'chenqun': {
        id: 'chenqun',
        name: '陈群',
        faction: 'wei',
        gender: 'male',
        hp: 3,
        avatar: 'images/heroes/chenqun.jpg',
        skillIds: ['dingpin', 'faen']
    },
    'pangtong': {
        id: 'pangtong',
        name: '庞统',
        faction: 'shu',
        gender: 'male',
        hp: 3,
        avatar: 'images/heroes/pangtong.jpg',
        skillIds: ['lianhuan', 'niepan']
    },
    'jiaxu': {
        id: 'jiaxu',
        name: '贾诩',
        faction: 'qun',
        gender: 'male',
        hp: 3,
        avatar: 'images/heroes/jiaxu.jpg',
        skillIds: ['wansha', 'luanwu', 'weimu']
    },
    'pangde': {
        id: 'pangde',
        name: '庞德',
        faction: 'qun',
        gender: 'male',
        hp: 4,
        avatar: 'images/heroes/pangde.jpg',
        skillIds: ['mashu', 'mengjin']
    },
    'liru': {
        id: 'liru',
        name: '李儒',
        faction: 'qun',
        gender: 'male',
        hp: 3,
        avatar: 'images/heroes/liru.jpg',
        skillIds: ['juece', 'mieji', 'fencheng']
    }
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { HERO_DATABASE: _SHARED_HERO_DATABASE };
}

if (typeof window !== 'undefined') {
    window.SharedHeroes = { HERO_DATABASE: _SHARED_HERO_DATABASE };
}
if (typeof globalThis !== 'undefined') {
    globalThis._sharedHeroesData = { HERO_DATABASE: _SHARED_HERO_DATABASE };
}
})();
