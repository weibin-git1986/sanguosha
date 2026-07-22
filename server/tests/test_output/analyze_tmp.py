import re
from collections import defaultdict

LOG = r'E:\WB\CODE\kimi_sanguosha\server\tests\test_output\e2e_40game_audit_1784619940969.txt'

role_team = {'主公':'lord', '忠臣':'lord', '反贼':'rebel', '内奸':'spy'}

high_value = {'桃','无懈可击','闪','酒','顺手牵羊','过河拆桥','南蛮入侵','万箭齐发','桃园结义','无中生有','五谷丰登','诸葛连弩','丈八蛇矛','青龙偃月刀','贯石斧','雌雄双股剑','古锭刀','朱雀羽扇','麒麟弓','白银狮子','八卦阵','藤甲','仁王盾','骅骝','紫骍','爪黄飞电','大宛','的卢'}

lines = open(LOG, 'r', encoding='utf-8').read().splitlines()

game = 0
lord = ''
health = {}
maxhp = {}

aoe_list = []
peach_misuse = []
shun_guo_misuse = []
zhiheng_issues = []
jiu_misuse = []
juedou_issues = []
jijiu_fail = []

# debug: list game headers seen
headers = []

i=0
n=len(lines)
while i<n:
    line = lines[i]
    m = re.search(r'Game (\d+)/40', line)
    if m:
        game = int(m.group(1))
        headers.append((i, line.strip()))
        health={}; maxhp={}
        mm = re.search(r'主公=([^ ]+)', line)
        if mm: lord=mm.group(1)
        i+=1
        continue
    m = re.search(r'\[system\] T(\d+) (\S+)\(([^)]+)\) 的回合开始 \[体力(\d+)/(\d+)\]', line)
    if m:
        turn, player, role, cur, mx = m.groups()
        health[player]=int(cur); maxhp[player]=int(mx)
        i+=1
        continue
    # 修复（2026-07-21 Bug 12）：跟踪回合内 hp 变化（damage/heal/hpLost）
    #   原实现只在"回合开始"时更新 health[player]，不跟踪回合内的 hp 变化
    #   导致"满血自用桃"误报：回合开始满血 → 回合内掉血（铁索传导/苦肉/闪电等） → 用桃回血
    #   被审计脚本误判为"满血自用"
    #   修复：解析 [damage]/[hpLost] 行的"剩余体力X" + [heal] 行的"体力Y->X" 实时更新 health
    m = re.search(r'^\[(?:damage|hpLost)\] T\d+ (\S+)\([^)]+\) .*剩余体力(\d+)', line)
    if m:
        player, hp = m.groups()
        health[player] = int(hp)
        i+=1
        continue
    m = re.search(r'^\[heal\] T\d+ (\S+)\([^)]+\) .*体力(\d+)->(\d+)', line)
    if m:
        player, _, hp = m.groups()
        health[player] = int(hp)
        i+=1
        continue
    # AOE: 南蛮/万箭
    m = re.search(r'\[card\] T(\d+) (\S+)\(([^)]+)\) 使用了（[^）]+）【(南蛮入侵|万箭齐发)】', line)
    if m:
        turn, user, user_role, aoe_type = m.groups()
        turn=int(turn)
        j=i+1; hits=[]
        def aoe_stop(l2):
            if l2.startswith('======'): return True
            if re.search(rf'\[card\] T{turn} {user}\([^)]+\) 使用了', l2): return True
            if re.search(rf'\[system\] T{turn} {user}\([^)]+\) 的(?:出牌|弃牌)阶段结束', l2): return True
            if re.search(rf'\[system\] T{turn} {user}\([^)]+\) 的回合结束', l2): return True
            if re.search(r'\[system\] T\d+ \S+\([^)]+\) 的回合开始', l2): return True
            return False
        while j<n:
            l2=lines[j]
            if aoe_stop(l2): break
            dm=re.search(rf'\[damage\] T{turn} (\S+)\(([^)]+)\) 受到来自{user}\([^)]+\)的', l2)
            if dm:
                hits.append((dm.group(1), dm.group(2))); j+=1; continue
            j+=1
        friends=sum(1 for _,r in hits if r==user_role and r!='内奸')
        enemies=sum(1 for _,r in hits if r!=user_role)
        aoe_list.append((game,turn,user,user_role,aoe_type,hits,friends,enemies,i))
        i=j
        continue
    # skill AOE 乱击/焚城
    m = re.search(r'\[skill\] T(\d+) (\S+)\(([^)]+)\) 发动【(乱击|焚城)】', line)
    if m:
        turn,user,user_role,skill=m.groups(); turn=int(turn); aoe_type=skill
        def aoe_stop2(l2):
            if l2.startswith('======'): return True
            if re.search(rf'\[card\] T{turn} {user}\([^)]+\) 使用了', l2): return True
            if re.search(rf'\[system\] T{turn} {user}\([^)]+\) 的(?:出牌|弃牌)阶段结束', l2): return True
            if re.search(rf'\[system\] T{turn} {user}\([^)]+\) 的回合结束', l2): return True
            if re.search(r'\[system\] T\d+ \S+\([^)]+\) 的回合开始', l2): return True
            return False
        j=i+1; hits=[]
        while j<n:
            l2=lines[j]
            if aoe_stop2(l2): break
            dm=re.search(rf'\[damage\] T{turn} (\S+)\(([^)]+)\) 受到来自{user}\([^)]+\)的', l2)
            if dm:
                hits.append((dm.group(1), dm.group(2))); j+=1; continue
            j+=1
        friends=sum(1 for _,r in hits if r==user_role and r!='内奸')
        enemies=sum(1 for _,r in hits if r!=user_role)
        aoe_list.append((game,turn,user,user_role,aoe_type,hits,friends,enemies,i))
        i=j
        continue
    # 乱武
    m = re.search(r'\[skill\] T(\d+) (\S+)\(([^)]+)\) 发动限定技【乱武】', line)
    if m:
        turn,user,user_role=m.groups(); turn=int(turn); aoe_type='乱武'
        def aoe_stop3(l2):
            if l2.startswith('======'): return True
            if re.search(rf'\[card\] T{turn} {user}\([^)]+\) 使用了', l2): return True
            if re.search(rf'\[system\] T{turn} {user}\([^)]+\) 的(?:出牌|弃牌)阶段结束', l2): return True
            if re.search(rf'\[system\] T{turn} {user}\([^)]+\) 的回合结束', l2): return True
            if re.search(r'\[system\] T\d+ \S+\([^)]+\) 的回合开始', l2): return True
            return False
        j=i+1; hits=[]
        while j<n:
            l2=lines[j]
            if aoe_stop3(l2): break
            dm=re.search(r'\[damage\] T(\d+) (\S+)\(([^)]+)\) 受到来自'+re.escape(user)+r'\([^)]+\)的', l2)
            if dm:
                if int(dm.group(1))==turn:
                    hits.append((dm.group(2), dm.group(3))); j+=1; continue
            j+=1
        friends=sum(1 for _,r in hits if r==user_role and r!='内奸')
        enemies=sum(1 for _,r in hits if r!=user_role)
        aoe_list.append((game,turn,user,user_role,aoe_type,hits,friends,enemies,i))
        i=j
        continue
    # Peach
    m = re.search(r'\[card\] T(\d+) (\S+)\(([^)]+)\) 使用了（[^）]+）【桃】(?:救援(\S+)\(([^)]+)\))?', line)
    if m:
        turn,user,urole,target,trole=m.groups(); turn=int(turn)
        if target:
            misuse=False
            if urole in ('主公','忠臣') and trole=='反贼': misuse=True
            elif urole=='反贼' and trole in ('主公','忠臣'): misuse=True
            if misuse:
                peach_misuse.append((game,turn,user,urole,'救援敌方',target,trole))
        else:
            cur=health.get(user,0); mx=maxhp.get(user,0)
            if cur>=mx and mx>0:
                peach_misuse.append((game,turn,user,urole,'满血自用',None,None,f'体力{cur}/{mx}'))
        i+=1
        continue
    # 顺手/过河 target
    m = re.search(r'\[card\] T(\d+) (\S+)\(([^)]+)\) 使用了（[^）]+）【(顺手牵羊|过河拆桥)】，目标：(\S+)\(([^)]+)\)', line)
    if m:
        turn,user,urole,card,target,trole=m.groups(); turn=int(turn)
        j=i+1; result_zone=None; result_card=None
        if j<n:
            res=lines[j]
            rm=re.search(rf'对 {re.escape(target)}\([^)]+\) 使用【{card}】(?:弃置了|获得了)(手牌|装备|判定牌)（[^）]+）【([^】]+)】', res)
            if rm:
                result_zone, _, result_card = rm.groups()
        if result_zone:
            same = (urole==trole and urole!='内奸')
            beneficial = same and result_zone=='判定牌' and result_card in ('闪电','乐不思蜀','兵粮寸断')
            if same and not beneficial:
                shun_guo_misuse.append((game,turn,user,urole,card,target,trole,result_zone,result_card))
        i+=1
        continue
    # 制衡
    m = re.search(r'\[skill\] T(\d+) (\S+)\(([^)]+)\) 发动【制衡】，弃置 (\d+)张牌：(.+)', line)
    if m:
        turn,user,urole,num,cards_str=m.groups(); turn=int(turn)
        discarded=re.findall(r'【([^】]+)】', cards_str)
        hv=[c for c in discarded if c in high_value]
        if hv:
            zhiheng_issues.append((game,turn,user,urole,discarded,hv))
        i+=1
        continue
    # 酒
    m = re.search(r'\[card\] T(\d+) (\S+)\(([^)]+)\) 使用了（[^）]+）【酒】', line)
    if m:
        turn,user,urole=m.groups(); turn=int(turn)
        rescue = '救援' in line
        paired=False
        for k in range(i+1, min(n, i+12)):
            la=lines[k]
            if re.search(rf'\[system\] T{turn} {user}\([^)]+\) 的(?:出牌|弃牌|回合)结束', la):
                break
            if re.search(rf'\[skill\] T{turn} {user}\([^)]+\) 的【酒】效果生效', la):
                paired=True; break
            if re.search(rf'\[card\] T{turn} {user}\([^)]+\) 使用了（[^）]+）【(?:杀|雷杀|火杀)】', la):
                paired=True; break
        if not rescue and not paired:
            jiu_misuse.append((game,turn,user,urole,'使用酒但未配合杀/效果未生效'))
        i+=1
        continue
    # 决斗
    m = re.search(r'\[card\] T(\d+) (\S+)\(([^)]+)\) 使用了（[^）]+）【决斗】，目标：(\S+)\(([^)]+)\)', line)
    if m:
        turn,user,urole,target,trole=m.groups(); turn=int(turn)
        same = (urole==trole and urole!='内奸')
        if same:
            juedou_issues.append((game,turn,user,urole,target,trole,'目标为同阵营'))
        i+=1
        continue
    # 急救失败
    m = re.search(r'\[skill\] T(\d+) (\S+)\(([^)]+)\) 发动【急救】失败：(.*?)\s*$', line)
    if m:
        turn,user,urole,reason=m.groups()
        jijiu_fail.append((game,int(turn),user,urole,reason.strip()))
        i+=1
        continue
    i+=1

print('=== AOE汇总 (友军伤>0 或 友军伤>=敌军伤) ===')
for g,t,u,ur,at,hits,fr,en,idx in aoe_list:
    if fr>0 or fr>=en:
        hitstr=','.join(f'{p}({r})' for p,r in hits) if hits else '无'
        print(f'L{idx} Game {g} T{t} {u}({ur}) {at} 友伤={fr} 敌伤={en} 命中:{hitstr}')
print('Headers seen count:', len(headers))
for idx,h in headers[:40]:
    print(idx, h)
print(f'总AOE次数={len(aoe_list)}')
print()
print('=== 桃滥用 (满血自用/救援敌方) ===')
for item in peach_misuse:
    if len(item)==8:
        g,t,u,ur,typ,target,trole,hp=item
        print(f'Game {g} T{t} {u}({ur}) {typ} {target}({trole}) {hp}')
    else:
        g,t,u,ur,typ,target,trole=item
        print(f'Game {g} T{t} {u}({ur}) {typ} {target}({trole})')
print(f'总滥用次数={len(peach_misuse)}')
print()
print('=== 顺手/过河目标己方（非去延时） ===')
for item in shun_guo_misuse:
    g,t,u,ur,card,target,trole,zone,cardname=item
    print(f'Game {g} T{t} {u}({ur}) {card} -> {target}({trole}) {zone}[{cardname}]')
print(f'总次数={len(shun_guo_misuse)}')
print()
print('=== 制衡弃高价值牌 ===')
for g,t,u,ur,disc,hv in zhiheng_issues:
    print(f'Game {g} T{t} {u}({ur}) 弃牌={disc} 高价值={hv}')
print(f'总次数={len(zhiheng_issues)}')
print()
print('=== 酒未配合杀 ===')
for g,t,u,urole,reason in jiu_misuse:
    print(f'Game {g} T{t} {u}({urole}) {reason}')
print(f'总次数={len(jiu_misuse)}')
print()
print('=== 决斗目标同阵营 ===')
for g,t,u,ur,target,trole,reason in juedou_issues:
    print(f'Game {g} T{t} {u}({ur}) 决斗 -> {target}({trole})')
print(f'总次数={len(juedou_issues)}')
print()
print('=== 急救发动失败 ===')
for g,t,u,ur,reason in jijiu_fail:
    print(f'Game {g} T{t} {u}({ur}) {reason}')
print(f'总次数={len(jijiu_fail)}')
