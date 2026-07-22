import re
from collections import defaultdict, Counter

path = r'e:\WB\CODE\kimi_sanguosha\server\tests\test_output\e2e_40game_audit_1784619940969.txt'
with open(path, 'r', encoding='utf-8') as f:
    lines = f.readlines()

# Determine game boundaries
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

print('=== 1. 无法叠加 ===')
cnt = 0
for i, line in enumerate(lines):
    if '无法叠加' in line:
        cnt += 1
        print(f'  场次{get_game_no(i)} 行{i+1}: {line.strip()}')
print(f'  总计: {cnt}')

print('\n=== 2. 决斗失败 分类统计 ===')
# First collect all duel uses per game/turn
duel_uses = defaultdict(list)  # (game, turn) -> [(user, target, line_no)]
for i, line in enumerate(lines):
    m = re.search(r'\[card\] T(\d+) (.+?) 使用了.*【决斗】，目标：(.+?)\(距离', line)
    if m:
        u = re.sub(r'\(.+?\)$', '', m.group(2).strip())
        t = re.sub(r'\(.+?\)$', '', m.group(3).strip())
        duel_uses[(get_game_no(i), int(m.group(1)))].append((u, t, i+1))
# Also collect 离间 duels
lijian = defaultdict(list)
for i, line in enumerate(lines):
    m = re.search(r'\[skill\] T(\d+) .*?发动【离间】.*?让 (.+?) 对 (.+?) 发起决斗', line)
    if m:
        u = re.sub(r'\(.+?\)$', '', m.group(2).strip())
        t = re.sub(r'\(.+?\)$', '', m.group(3).strip())
        lijian[(get_game_no(i), int(m.group(1)))].append((u, t, i+1))

cnt_total = 0
user_lost = 0
target_lost = 0
lijian_lost = 0
other = 0
for i, line in enumerate(lines):
    m = re.search(r'\[damage\] T(\d+) (.+?) 未打出足够的【杀】.*决斗失败', line)
    if not m:
        continue
    cnt_total += 1
    turn = int(m.group(1))
    loser = re.sub(r'\(.+?\)$', '', m.group(2).strip())
    g = get_game_no(i)
    kind = '未知'
    # try direct duel use
    uses = duel_uses.get((g, turn), [])
    matched = None
    for u, t, ln in uses:
        if loser == u or loser == t:
            matched = (u, t, ln)
            break
    if matched:
        u, t, ln = matched
        if loser == u:
            kind = '使用者自己没杀(自伤)'
            user_lost += 1
        else:
            kind = '目标没杀(正常决斗命中)'
            target_lost += 1
    else:
        # try 离间
        ljs = lijian.get((g, turn), [])
        for u, t, ln in ljs:
            if loser == u or loser == t:
                kind = '离间导致的决斗失败'
                lijian_lost += 1
                matched = (u, t, ln)
                break
    if not matched:
        other += 1
    if cnt_total <= 20 or kind.startswith('使用者') or kind.startswith('离间') or kind == '未知':
        detail = ''
        if matched:
            detail = f' (决斗双方: {matched[0]} vs {matched[1]}, 行{matched[2]})'
        print(f'  场次{g} T{turn} {loser} -> {kind}{detail}')
print(f'  总计: {cnt_total} | 使用者自伤: {user_lost} | 目标命中: {target_lost} | 离间: {lijian_lost} | 未分类: {other}')

print('\n=== 3. 酒的使用 ===')
wine_usage = defaultdict(list)
for i, line in enumerate(lines):
    m = re.search(r'\[card\] T(\d+) (.+?) 使用了.*【酒】', line)
    if m:
        turn, user = m.group(1), m.group(2)
        effect = '救援' if '救援' in line else '伤害+1(待确认)'
        wine_usage[(get_game_no(i), int(turn), user)].append((i+1, 'use', effect, line.strip()))
    m2 = re.search(r'\[skill\] T(\d+) (.+?) 的【酒】效果生效，伤害\+1', line)
    if m2:
        turn, user = m2.group(1), m2.group(2)
        wine_usage[(get_game_no(i), int(turn), user)].append((i+1, 'effect', '伤害+1', line.strip()))

multi_wine = []
for key, events in wine_usage.items():
    effects = [e for e in events if e[1] == 'effect']
    if len(effects) > 1:
        multi_wine.append((key, events))

print(f'  酒使用记录数: {sum(1 for v in wine_usage.values() for e in v if e[1]=="use")}')
print(f'  酒伤害生效记录数: {sum(1 for v in wine_usage.values() for e in v if e[1]=="effect")}')
print(f'  同角色同回合多次伤害生效数: {len(multi_wine)}')
for key, events in multi_wine:
    print(f'  场次{key[0]} T{key[1]} {key[2]}:')
    for e in events:
        print(f'    行{e[0]} [{e[1]}] {e[3]}')

print('\n=== 4. 转化牌统计 ===')
trans = Counter()
for line in lines:
    m = re.search(r'当【(.+?)】使用', line)
    if m:
        trans[m.group(1)] += 1
for k, v in trans.most_common():
    print(f'  【{k}】: {v}')
print(f'  转化牌总次数: {sum(trans.values())}')

print('\n=== 5. 帷幕/黑色锦囊对贾诩 ===')
weimu = []
for i, line in enumerate(lines):
    if '帷幕' in line or 'weimu' in line:
        weimu.append((i+1, get_game_no(i), line.strip()))
print(f'  帷幕相关记录数: {len(weimu)}')
for item in weimu[:40]:
    print(f'  场次{item[1]} 行{item[0]}: {item[2]}')

print('\n=== 6. 顺手牵羊/过河拆桥 目标己方/去延时 ===')
print('\n=== 顺手牵羊距离检查 ===')
shun_dist_err = []
for i, line in enumerate(lines):
    m = re.search(r'\[card\] T(\d+) (.+?) 使用了.*【顺手牵羊】，目标：(.+?)\(距离(\d+)\)', line)
    if m:
        turn, user, target, dist = m.group(1), m.group(2), m.group(3), int(m.group(4))
        g = get_game_no(i)
        user_clean = re.sub(r'\(.+?\)$', '', user.strip())
        target_clean = re.sub(r'\(.+?\)$', '', target.strip())
        if dist > 1:
            shun_dist_err.append((g, turn, user_clean, target_clean, dist, i+1))
print(f'  顺手牵羊距离>1的次数: {len(shun_dist_err)}')
for x in shun_dist_err[:20]:
    print(f'    场次{x[0]} T{x[1]} {x[2]} -> {x[3]} 距离{x[4]} 行{x[5]}')

roles = {}
current_game = 1
for i, line in enumerate(lines):
    m = re.match(r'={0,}\s*Game (\d+)/40', line)
    if m:
        current_game = int(m.group(1))
    if '存活(' in line or '死亡(' in line:
        for mm in re.finditer(r'([^，,\(\):]+?)\(([^，,\(\):]+?)\)', line):
            name, role = mm.group(1).strip(), mm.group(2).strip()
            roles[(current_game, name)] = role

# Debug: print some roles
sample_roles = list(roles.items())[:10]
print(f'  角色解析样本(共{len(roles)}条): {sample_roles}')

self_target = []
ally_target = []
remove_delay = []
for i, line in enumerate(lines):
    m = re.search(r'\[card\] T(\d+) (.+?) 使用了.*【(顺手牵羊|过河拆桥)】，目标：(.+?)\(距离', line)
    if not m:
        continue
    turn = m.group(1)
    user = re.sub(r'\(.+?\)$', '', m.group(2).strip())
    card = m.group(3)
    target = re.sub(r'\(.+?\)$', '', m.group(4).strip())
    g = get_game_no(i)
    user_role = roles.get((g, user), '?')
    target_role = roles.get((g, target), '?')
    if user == target:
        self_target.append((g, turn, user, card, target, i+1))
    ally = False
    if user_role == target_role:
        ally = True
    elif (user_role in ('主公','忠臣') and target_role in ('主公','忠臣')):
        ally = True
    elif (user_role == '反贼' and target_role == '反贼'):
        ally = True
    if ally and user != target:
        ally_target.append((g, turn, user, user_role, card, target, target_role, i+1))
    next_lines = ''.join(lines[i+1:i+3])
    if '判定牌' in next_lines or '判定区' in next_lines:
        for nl in lines[i+1:i+3]:
            if '判定牌' in nl or '判定区' in nl:
                remove_delay.append((g, turn, user, card, target, nl.strip(), i+1))
                break

print(f'  以自己为目标: {len(self_target)}')
for x in self_target:
    print(f'    场次{x[0]} T{x[1]} {x[2]} {x[3]} -> {x[4]} 行{x[5]}')
print(f'  以同阵营为目标: {len(ally_target)}')
for x in ally_target[:30]:
    print(f'    场次{x[0]} T{x[1]} {x[2]}({x[3]}) {x[4]} -> {x[5]}({x[6]}) 行{x[7]}')
print(f'  去延时/判定区操作: {len(remove_delay)}')
for x in remove_delay[:30]:
    print(f'    场次{x[0]} T{x[1]} {x[2]} {x[3]} -> {x[4]}: {x[5]}')
