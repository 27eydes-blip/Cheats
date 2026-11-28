# Renames the enforcer force across the repo (text + data + code ids). Used to turn "the Tide Ward" into "the Hollows".
# To rename again: change the replacement strings below (and the explicit id list), run with python3, then node scripts/rename-check.mjs.
import re, os, subprocess
ROOT=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
files=subprocess.check_output(['git','ls-files'],cwd=ROOT,text=True).split()
files=[f for f in files if not f.startswith('public/') and f.endswith(('.js','.mjs','.json','.md','.html','.cjs','.css','.txt','.sh'))]
NOUNS='launch|launches|clerk|clerks|officer|officers|informer|informers|captain|captains|notice|notices|interceptor|interceptors|crew|crews|boat|boats|harbour|ledger|band|divers|diver|vessel|vessels|station|stations|service|patrol|patrols|hulk|locker|lockers|cutter|cutters|checkpoint|checkpoints|uniform|uniforms|tag|tags|man|men|sergeant|sergeants|marshal|cell|cells|coat|coats|sweep|sweeps|whistle|whistles|searchlight|searchlights|drone|drones|frequency|channel|radio|response|pressure|interest|raid|raids|ships|ship|hook-pole|hook|sergeant\'s|post|posts|stop|cordon|blockade|net|nets|ID|papers|record|records|warrant|warrants|scan|scanner'
VERBS={'is':'are','was':'were','has':'have','says':'say','does':'do','doesn':'don','takes':'take','loses':'lose','holds':'hold','tolerates':'tolerate','stops':'stop','sees':'see','cares':'care','wants':'want','knows':'know','asks':'ask','puts':'put','counts':'count','watches':'watch','keeps':'keep','sends':'send','comes':'come','gets':'get','needs':'need','pays':'pay','finds':'find','calls':'call','looks':'look','likes':'like','makes':'make','thinks':'think','isn':'aren','hasn':'haven','wasn':'weren','denies':'deny','claims':'claim','buries':'bury','cuts':'cut','runs':'run','owns':'own','hates':'hate','pulls':'pull','fines':'fine','boards':'board','searches':'search','follows':'follow','sweeps':'sweep','checks':'check','closes':'close','treats':'treat','uses':'use','tells':'tell','means':'mean','writes':'write','reads':'read'}
ID=[ ('assault_ward','assault_hollow'),('ram_ward','ram_hollow'),('tide_wardens','hollows'),('wardRadius','hollowsRadius'),('wardDef','hollowDef'),('wardNear','hollowsNear'),
     ("ctx.ward","ctx.hollows"),("this.ctx.ward","this.ctx.hollows"),("c.ward","c.hollows"),('k4-ward-chase','k4-hollows-chase'),
     ("data-tell=\"ward\"","data-tell=\"hollows\""),("c.told.ward","c.told.hollows"),("whom === 'ward'","whom === 'hollows'"),
     ("from './crime/Ward.js'","from './crime/Hollows.js'"),("from '../crime/Ward.js'","from '../crime/Hollows.js'"),("crime/Ward.js","crime/Hollows.js"),
     ("import { Ward }","import { Hollows }"),("new Ward(ctx)","new Hollows(ctx)"),("export class Ward","export class Hollows"),
     ("types?.ward","types?.hollow"),('"style": "ward"','"style": "hollow"'),('  "ward": {','  "hollow": {'),('    "ward": { "name": "Ward interceptor"','    "hollow": { "name": "Hollow interceptor"'),
     ("  ward: [[0.1, 0.12, 0.2]","  hollow: [[0.1, 0.12, 0.2]"),('    "ward"\n','    "hollows"\n'),("'ward'","'hollows'")]
changed=[]
for f in files:
    p=os.path.join(ROOT,f); s=open(p,encoding='utf-8').read(); o=s
    if f.endswith('hospital.js'): continue
    for a,b in ID:
        if a=="'ward'" and not f.endswith(('Killers.js','UI.js')): continue
        if a=='    "ward"\n' and not f.endswith('life_core.json'): continue
        s=s.replace(a,b)
    # phrases
    s=re.sub(r'\bTide Wardens\b','Hollows',s); s=re.sub(r'\bTide Ward\b','Hollows',s)
    s=re.sub(r"\bthe Ward's\b","the Hollows'",s); s=re.sub(r"\bThe Ward's\b","The Hollows'",s); s=re.sub(r"\bWard's\b","Hollows'",s)
    s=re.sub(r'\bWard (%s)\b'%NOUNS, r'Hollow \1', s)
    s=re.sub(r'(?<!Lantern )\bWard\b(?! of)','Hollows',s)
    s=re.sub(r'\bWardens\b','Hollows',s); s=re.sub(r'\bWarden\b(?! of the Cathedral)','Hollow',s)
    s=re.sub(r'\bHollows Hollows\b','Hollows',s)
    def fix(m): return m.group(1)+'Hollows '+VERBS[m.group(2)]
    s=re.sub(r'(\b[Tt]he )Hollows (%s)\b'%'|'.join(map(re.escape,VERBS)), fix, s)
    s=re.sub(r'(\b[Tt]he )Hollows\' (s)\b', r'\1Hollows\' \2', s)
    if s!=o: open(p,'w',encoding='utf-8').write(s); changed.append(f)
print(len(changed)); print(changed)
