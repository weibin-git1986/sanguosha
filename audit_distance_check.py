import re
from collections import defaultdict

path = r'e:\WB\CODE\kimi_sanguosha\server\tests\test_output\e2e_40game_audit_1784619940969.txt'
with open(path, 'r', encoding='utf-8') as f:
    lines = f.readlines()

# Game boundaries
game_start_lines = {}
for i, line in enumerate(lines):
    m = re.match(r'={0,}\s*Game (\d+)/40', line)
    if m:
        game_start_lines[int(m.group(1))] = i

def get_game_no(line_idx):
    g = 1
    for no, start in sorted(game_start_lines.items()):
        if line_idx >= start:
            g = no
    return g

# Parse player states: equipment per player per game
# We'll track equipment changes within a game by scanning linearly.
# Reset at each game boundary.
equips = defaultdict(dict)  # (game, name) -> {'weapon': (name, range), 'horse_minus': bool, 'horse_plus': bool}
current_game = 1

def parse_equip_line(line, g):
    # match: 装备了（♠ 6）【青釭剑】  or  替换装备（♦ 5）【贯石斧】为（♠ A）【古锭刀】
    # We only care about weapon range and -1 horse.
    m = re.search(r'装备了（[^）]+）【([^】]+)】', line)
    if m and m.lastindex >= 2:
        card = m.group(2)
        return card
    m = re.search(r'替换装备（[^）]+）【([^】]+)】为（[^）]+）【([^】]+)】', line)
    if m and m.lastindex >= 4:
        old, new = m.group(2), m.group(4)
        return ('replace', old, new)
    return None

weapon_range = {
    '诸葛连弩': 1, '雌雄双股剑': 2, '青釭剑': 2, '丈八蛇矛': 3,
    '贯石斧': 3, '青龙偃月刀': 3, '朱雀羽扇': 4, '方天画戟': 4,
    '麒麟弓': 5, '寒冰剑': 2, '古锭刀': 2, '偃月刀': 3, '银月枪': 3,
    '吴六剑': 2, '三尖两刃刀': 3,
}
# Horses
minus_horses = {'的卢', '绝影', '爪黄飞电', '骅骝', '紫骍'}
plus_horses = {'赤兔', '大宛', '爪黄飞电'}

checks = []
for i, line in enumerate(lines):
    m = re.match(r'={0,}\s*Game (\d+)/40', line)
    if m:
        current_game = int(m.group(1))
        # reset equipment for new game? We use game-scoped keys, so no need to clear, but start fresh
        for k in list(equips.keys()):
            if k[0] == current_game:
                del equips[k]
        continue

    # update equipment
    eq = parse_equip_line(line, current_game)
    if eq:
        # find whose turn / who equipped
        # line format: [card] T8 许褚(主公) 装备了（♠ 6）【青釭剑】
        m2 = re.search(r'\[card\] T\d+ (.+?) (?:装备了|替换装备)', line)
        if m2:
            name = re.sub(r'\(.+?\)$', '', m2.group(1).strip())
            key = (current_game, name)
            if key not in equips:
                equips[key] = {}
            if isinstance(eq, tuple) and eq[0] == 'replace':
                old, new = eq[1], eq[2]
                if old in weapon_range:
                    equips[key].pop('weapon', None)
                if old in minus_horses:
                    equips[key].pop('horse_minus', None)
                if old in plus_horses:
                    equips[key].pop('horse_plus', None)
                eq = new
            if eq in weapon_range:
                equips[key]['weapon'] = eq
                if name == '许褚':
                    print(f'[DEBUG] {name} equipped {eq} at game {current_game}, key={key}, state={equips[key]}')
            if eq in minus_horses:
                equips[key]['horse_minus'] = True
            if eq in plus_horses:
                equips[key]['horse_plus'] = True

    # check duel and shunshou distance
    for card_type, pattern in [('决斗', r'\[card\] T(\d+) (.+?) 使用了.*【决斗】，目标：(.+?)\(距离(\d+)\)'),
                               ('顺手牵羊', r'\[card\] T(\d+) (.+?) 使用了.*【顺手牵羊】，目标：(.+?)\(距离(\d+)\)')]:
        m3 = re.search(pattern, line)
        if not m3:
            continue
        turn, user, target, dist = m3.group(1), m3.group(2), m3.group(3), int(m3.group(4))
        user_clean = re.sub(r'\(.+?\)$', '', user.strip())
        target_clean = re.sub(r'\(.+?\)$', '', target.strip())
        g = get_game_no(i)
        key = (g, user_clean)
        info = equips.get(key, {})
        weapon = info.get('weapon')
        has_minus = info.get('horse_minus', False)
        w_range = weapon_range.get(weapon, 0) if weapon else 0
        # max legal distance for duel = max(1 + has_minus, weapon_range)
        # Actually: with -1 horse, distance to target decreases by 1, so effective max range = weapon_range (if any) OR 1, but -1 horse lets you reach 2 with no weapon.
        if card_type == '决斗':
            max_legal = max(1 + (1 if has_minus else 0), w_range)
        else:
            # 顺手牵羊: no weapon help, only -1 horse
            max_legal = 1 + (1 if has_minus else 0)
        if dist > max_legal:
            checks.append((g, turn, user_clean, card_type, target_clean, dist, weapon, has_minus, i+1))

print('=== 距离疑似异常的决斗/顺手牵羊 ===')
print(f'  总次数: {len(checks)}')
for c in checks[:50]:
    print(f'  场次{c[0]} T{c[1]} {c[2]} {c[3]} -> {c[4]} 距离{c[5]} 武器={c[6]} -1马={c[7]} 行{c[8]}')
