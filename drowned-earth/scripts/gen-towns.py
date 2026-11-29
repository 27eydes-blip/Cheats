#!/usr/bin/env python3
"""Generates src/data/towns.json: what makes each raft town itself — new platforms and structures, a lamp colour,
ambient sound, residents (Living NPCs: npcs.json + people.json fields), shops and three hidden things each.
data/index.js merges it into rafts / npcs / people / trade at boot. Edit here and rerun:
  python3 scripts/gen-towns.py
"""
import json, os, hashlib
ROOT = os.path.join(os.path.dirname(__file__), '..')

def sched(work, work2=None, eat=None, social=None, bed=None, night='sleep', soc_do='talk'):
    """a day: work (do, x, z) 6-12, eat 12-13, work2 13-18, social 18-22, night 22-6"""
    w2 = work2 or work
    e = eat or (('sit',) + tuple(work[1:]))
    s = social or ((soc_do,) + tuple(work[1:]))
    b = bed or ('sleep',) + tuple(work[1:])
    return [
        {"from": 6, "to": 12, "do": work[0], "pos": [work[1], work[2]]},
        {"from": 12, "to": 13, "do": e[0], "pos": [e[1], e[2]]},
        {"from": 13, "to": 18, "do": w2[0], "pos": [w2[1], w2[2]]},
        {"from": 18, "to": 22, "do": s[0], "pos": [s[1], s[2]]},
        {"from": 22, "to": 6, "do": night if night != 'sleep' else 'sleep', "pos": [b[1], b[2]]},
    ]

def traits(seed, **over):
    h = hashlib.md5(seed.encode()).digest()
    keys = ['caution', 'curiosity', 'industry', 'warmth', 'greed', 'courage', 'talk', 'superstition', 'honesty', 'temper']
    t = {k: round(0.1 + (h[i] / 255) * 0.8, 2) for i, k in enumerate(keys)}
    t.update(over)
    return t

def resident(town, rid, name, sex, age, role, raft, work, job, habit, fear, want, secret, speech, lines, **kw):
    d = {
        "id": rid, "name": name, "presents": sex, "age": age, "role": role, "raft": raft, "town": town,
        "spawn": [work[1], work[2]],
        "schedule": sched(work, kw.get('work2'), kw.get('eat'), kw.get('social'), kw.get('bed'), kw.get('night', 'sleep')),
        "talk": [{"text": t} for t in lines],
        "people": {"traits": traits(rid, **kw.get('tr', {})), "job": job, "bunk": raft, "habit": habit, "fear": fear, "want": want, "secret": secret, "speech": speech},
    }
    if kw.get('shop'): d['shop'] = kw['shop']
    if kw.get('slow'): d['slow'] = True
    return d

def link(rs):
    """friends: the two neighbours in the list, rival: someone across it"""
    n = len(rs)
    for i, r in enumerate(rs):
        r['people']['friends'] = [rs[(i + 1) % n]['id'], rs[(i - 1) % n]['id']]
        r['people']['rival'] = rs[(i + n // 2) % n]['id']
    return rs

# ====================================================================== GREENTIDE — the growers
G = 'greentide_barge'
greentide = link([
    resident(G, 'gt_moss', 'Moss Ferreira', 'f', 52, 'grower', 'gt_glass', ('garden', -3, 3.6), 'grow', 'tending', 'blight in the glasshouse', 'a strain of rice that grows in brine', 'She has been feeding the compost something she will not name.', 'warm', ["Mind the beds. They mind you back.", "Brine rice, that's the dream. Salt in, grain out."], work2=('garden', 3, -4.2), social=('talk', -5, -4)),
    resident(G, 'gt_hale', 'Hale Okonkwo', 'm', 37, 'brewer', 'gt_fermentary', ('stir', -7.5, 1.0), 'brew', 'cooking', 'the jars going bad all at once', 'to name a wine after his mother', 'He watered the Greenwater for a month and nobody noticed.', 'blunt', ["Don't touch the jars. They're thinking.", "Sorrel pours. I brew. We both drink less than you'd think."], work2=('stir', 7.5, 1.0), social=('talk', 3, 3.3)),
    resident(G, 'gt_wren', 'Wren Achterberg', 'f', 68, 'seed-keeper', 'gt_plots', ('garden', -1.5, 4.6), 'keep seeds', 'reading', 'fire, any fire', 'one more seed from before the Rise', 'The seed vault has a second drawer. The second drawer has a lock.', 'formal', ["Every seed here has a name and a date. Some have a debt.", "We keep what the world forgets. That's all a seed-keeper is."], shop='gt_seeds', work2=('garden', 4.5, 4.6), social=('sit', -5.5, -4.5)),
    resident(G, 'gt_tobi', 'Tobi Lindqvist', 'm', 29, 'pond keeper', 'gt_ponds', ('fish', -1.6, 1.9), 'fish', 'night fishing', 'the eels getting into the ponds', 'to see a lake with no salt in it', 'He sells pond carp to the Hollows at Rusthold Gate.', 'casual', ["Carp, tilapia, one very old catfish. Don't feed him.", "Ponds clean the water, water feeds the beds. Circle of life, roughly."], work2=('fish', 1.5, 1.9), social=('talk', 2.5, -1.6)),
    resident(G, 'gt_imke', 'Imke Sato', 'f', 44, 'glasswright', 'gt_glass', ('repair', 5.5, -4.2), 'mend glass', 'tinkering', 'a storm through the big glasshouse', 'proper panes, not plastic', 'Half the panes are from a church window. She knows which church.', 'formal', ["Glass, plastic, glass, plastic. Whatever lets light in and keeps salt out.", "That big house took four years. Don't lean on it."], work2=('repair', -5.5, -4.2), social=('talk', 5, 4.4)),
    resident(G, 'gt_ruel', 'Bram Oduya', 'm', 58, 'composter', 'gt_hydro', ('garden', -1.8, 2.3), 'turn compost', 'gossip', 'drowning, still, after all this', 'his daughter back from Highmark', 'He signed the papers that sent her there.', 'blunt', ["Everything rots. That's the good news.", "You want food? Respect the heap."], work2=('garden', 1.8, 2.3), social=('talk', 0, -2.4)),
    resident(G, 'gt_lio', 'Lio Varga', 'm', 24, 'farmhand', 'gt_plots', ('garden', 3.5, -4.4), 'farmhand', 'running', 'being sent to Highmark for labour', 'a boat of his own', 'He runs Lowlight packages in the seed sacks.', 'casual', ["Long rows, short pay. Still better than Rusthold.", "If you see Tamsin, I'm working. Very hard."], work2=('haul', -5.5, 2), social=('talk', 3.2, 4.4)),
    resident(G, 'gt_sana', 'Sana Mbeki', 'f', 33, 'beekeeper', 'gt_glass', ('garden', 0, 3.6), 'keep the bees', 'reading', 'the bees dying in the cold', 'a second hive', 'The bees are mostly wasps. Nobody has checked.', 'warm', ["Hum back at them. They like it.", "Honey's for trade, not tasting. Mostly."], work2=('garden', -3, -4.3), social=('sit', 2.5, -4.4)),
    resident(G, 'gt_pell', 'Ossian Pell', 'm', 47, 'water-boiler', 'gt_still', ('stir', 0.5, -2.4), 'boil water', 'cooking', 'the still going dry in a drought', 'a copper coil that does not leak', 'He drinks what he is meant to sell.', 'formal', ["Rain in the barrels, steam in the coil, water in your cup. Two scrap.", "Boil it twice. The Rise is in everything."], work2=('stir', -2.2, 2.4), social=('sit', 2.3, 0.2), shop='gt_water'),
    resident(G, 'gt_amara', 'Amara Quist', 'f', 61, 'herbalist', 'gt_ponds', ('garden', 2.5, -1.6), 'grow herbs', 'tending', 'forgetting the names of plants', 'to teach someone everything she knows', 'She once poisoned a Hollow captain. A little.', 'warm', ["Feverfew, comfrey, salt-sage. Take this for the cough.", "I don't sell remedies. I sell good advice with leaves in it."], work2=('garden', -2.5, -1.6), social=('sit', 1, 1.8), shop='gt_herbs'),
    resident(G, 'gt_dov', 'Dov Haldane', 'm', 40, 'trellis-builder', 'gt_plots', ('repair', 1.5, 10.5), 'build trellis', 'tinkering', 'heights', 'a ladder that goes all the way up the big glasshouse', 'He is afraid of the bees too.', 'casual', ["Beans want to climb. I give them somewhere to go.", "Every knot on that trellis is mine."], work2=('repair', -1.5, 10.5), social=('talk', 2, 6)),
    resident(G, 'gt_nell', 'Nell Abara', 'f', 35, 'brewer', 'gt_fermentary', ('stir', 7.5, -3.0), 'brew', 'gossip', 'the Hollows tasting the wrong jar', 'a bar on Portage', 'She keeps a ledger of who owes Sorrel.', 'warm', ["Sour Tide's mine. You're welcome.", "Hale talks to the jars. I talk to the customers."], work2=('stir', -7.5, -3.0), social=('talk', 5, 3.3)),
    resident(G, 'gt_jory', 'Jory Brandt', 'm', 50, 'night watch', 'gt_hydro', ('watch', 2, -2.2), 'watch', 'night fishing', 'fog with sounds in it', 'one night that ends without anything in the water', 'He has seen the Net-Weaver. He told nobody.', 'blunt', ["Quiet tonight. Quiet's fine.", "If you hear clicking under the barge, walk. Don't run."], work2=('watch', -2, -2.2), social=('watch', 2.2, 2), night='watch'),
])

# ====================================================================== RUSTHOLD — the metalworkers
R = 'rusthold_tender'
rusthold = link([
    resident(R, 'rh_holt', 'Ada Holt', 'f', 49, 'foreman', 'rh_forge', ('watch', 0, -3.2), 'run the yard', 'tinkering', 'the forge cold for a week', 'a contract with Highmark that does not crush them', 'She already signed one.', 'blunt', ["Hats on, sleeves down, eyes open.", "You want something welded, you talk to me first."], work2=('watch', 4, 3.2), social=('talk', -2, 3.2)),
    resident(R, 'rh_vasco', 'Vasco Reyes', 'm', 34, 'smith', 'rh_forge', ('hammer', -0.6, 1.5), 'smith', 'tinkering', 'losing an eye to a spark', 'his own forge', 'He makes gun parts at night for Lowlight.', 'casual', ["Hammer's mine. Anvil's the yard's. Sparks are free.", "Heat, hit, quench. Then do it four hundred more times."], work2=('hammer', 2.4, 1.5), social=('talk', 6, 3.2)),
    resident(R, 'rh_greet', 'Greet Bakker', 'f', 41, 'welder', 'rh_scrap', ('repair', 0, 0.8), 'weld', 'gambling', 'her lungs', 'a mask that actually seals', 'She welded the Hollow checkpoint buoys.', 'blunt', ["Don't look at the arc. I mean it.", "Seams hold or they don't. Mine hold."], work2=('repair', -5, 4.2), social=('talk', 5, -4.4)),
    resident(R, 'rh_ivo', 'Ivo Szabo', 'm', 56, 'scrap dealer', 'rh_scrap', ('sell', 5, 4.4), 'deal scrap', 'gossip', 'being robbed in his sleep', 'a pile of copper as tall as himself', 'Some of his scrap was a ferry with people still aboard.', 'formal', ["Copper, brass, aluminium, in that order. Steel I've got.", "Everything here was something. Now it's a price."], shop='rh_scrap', work2=('sell', 5, 4.4), social=('sit', 6, -4.4)),
    resident(R, 'rh_dara', 'Dara Novak', 'f', 27, 'crane operator', 'rh_rig', ('watch', 0, 6.0), 'run the crane', 'running', 'the cable snapping', 'to work a Highmark dockside crane', 'She has a Highmark pass she did not earn.', 'casual', ["Stand clear of the hook. Always.", "From up there you can see Lowlight's lamps. They blink."], work2=('watch', -4, 11), social=('talk', 3, 11)),
    resident(R, 'rh_osei', 'Kwame Osei', 'm', 45, 'blacksmith', 'rh_forge', ('hammer', -2.4, 1.5), 'smith', 'cooking', 'the yard closing', 'his son apprenticed', 'He cannot read the contracts he signs for Ada.', 'warm', ["Iron's honest. It tells you when you've hit it wrong.", "Come back at shift change, there's stew."], work2=('hammer', 0.6, 2.8), social=('sit', -6, 3.2)),
    resident(R, 'rh_frey', 'Frey Lund', 'm', 38, 'furnace tender', 'rh_forge', ('stir', -3.0, 2.5), 'tend the furnace', 'gossip', 'the furnace going out in a storm', 'a night of real sleep', 'He fell asleep on watch the night the furnace cracked.', 'blunt', ["Feed her coke, feed her air, she'll feed you heat.", "Out of the way. She's hungry."], work2=('stir', -6.8, 3.4), social=('talk', 2, -3.4)),
    resident(R, 'rh_mira', 'Mira Castell', 'f', 31, 'rivet girl', 'rh_rig', ('repair', -2, 11.5), 'rivet', 'gossip', 'heights', 'a dance hall on Rusthold', 'She is seeing someone from the Hollows.', 'casual', ["Bang, bang, bang. That's my whole day.", "Ask me about the Hot Rivet's back room. Actually, don't."], work2=('repair', 2, 6.2), social=('talk', 5, 12)),
    resident(R, 'rh_teo', 'Teodor Brask', 'm', 63, 'toolmaker', 'rh_rig', ('repair', -2, -1.5), 'make tools', 'reading', 'his hands shaking', 'to make one perfect plane', 'He keeps a Hollow badge in his tool roll.', 'formal', ["A good tool outlives its owner. Choose yours carefully.", "Chisels, files, a wrench that fits nothing standard. What do you need?"], shop='rh_tools', work2=('repair', -2, -1.5), social=('sit', 0, 8)),
    resident(R, 'rh_ana', 'Ana Wilk', 'f', 36, 'grinder', 'rh_scrap', ('repair', -1.5, -1), 'grind plate', 'gambling', 'the grinder catching her sleeve', 'a week without sparks in her hair', 'She owes Ivo more than she earns.', 'blunt', ["If you can smell hot metal you're too close.", "Bones at the Rivet tonight? I'm feeling lucky. I'm never lucky."], work2=('repair', 2, -1), social=('talk', -4, 4)),
    resident(R, 'rh_cyr', 'Cyril Mott', 'm', 52, 'chainman', 'rh_scrap', ('haul', 3, -4.2), 'rig chain', 'tinkering', 'a load falling on someone', 'to retire somewhere dry', 'He let a load fall once. On purpose.', 'formal', ["Chain, hook, shackle, pin. In that order.", "Never stand under it. Not even for a second."], work2=('haul', -3, -4.2), social=('sit', 6, 0)),
    resident(R, 'rh_jun', 'Jun Halloran', 'f', 23, 'apprentice', 'rh_forge', ('sweep', 5.5, -3.2), 'apprentice', 'running', 'never being trusted with the hammer', 'her own mark on a blade', 'She has already forged a blade with her own mark.', 'casual', ["I sweep. I fetch. One day I hit things.", "Kwame says I've got the arms for it. Ada says I've got the mouth for it."], work2=('hammer', 3.0, 1.8), social=('talk', -4, 3.3)),
    resident(R, 'rh_bors', 'Bors Engel', 'm', 47, 'steam fitter', 'rh_rig', ('repair', 3.5, 0), 'fit pipes', 'cooking', 'the boiler', 'a pipe run with no leaks', 'The boiler has been over pressure since spring.', 'blunt', ["Hear that hiss? That's money leaving.", "Everything leaks. Fitting's just deciding where."], work2=('repair', 6, 10), social=('sit', 4, 12)),
])

# ====================================================================== THE VIGIL — the faithful (dread, never gore)
V = 'vigil'
VIG = dict(slow=True)
vigil = link([
    resident(V, 'vg_keeper', 'Mother Ysolde', 'f', 71, 'keeper', 'vg_bell', ('pray', 0, 3.4), 'keep the vigil', 'praying', 'the bell ringing on its own', 'to be there when the sea gives them back', 'She knows the name of everyone who has drowned within sight of the tower.', 'formal', ["You came by water. Everyone does, in the end.", "Sit, if you like. The tea is for whoever comes."], work2=('pray', -2, 3.4), social=('pray', 2.5, 3.4), night='pray', **VIG),
    resident(V, 'vg_bede', 'Brother Bede', 'm', 54, 'bell-ringer', 'vg_bell', ('watch', 4.5, 3.2), 'ring the bell', 'praying', 'silence when the bell should ring', 'to hear the bell answered', 'He rings it at hours nobody else counts.', 'formal', ["The bell rings for the ones below. They are many.", "Do you hear it? No? You will."], work2=('watch', -4.5, 3.2), social=('pray', 4, -1), **VIG),
    resident(V, 'vg_hester', 'Hester Vane', 'f', 46, 'tea-keeper', 'vg_cup', ('sell', -7.0, 2.3), 'pour tea', 'cooking', 'an empty cup left out overnight', 'that nobody leaves the Vigil thirsty', 'She pours one cup more than there are people.', 'warm', ["Tea? It's warm. That's most of what it is.", "Bitterleaf for the cold. Still Water for the rest."], shop='vg_tea', work2=('sell', -7.0, 2.3), social=('sit', -5.5, 2.4), **VIG),
    resident(V, 'vg_orrin', 'Orrin Gale', 'm', 39, 'candle-maker', 'vg_shrine', ('stir', -1.4, -1.6), 'make candles', 'tinkering', 'the dark between candles', 'a candle that burns a full year', 'The wax is not all tallow.', 'formal', ["Wick, wax, patience.", "Each candle is someone. I don't choose who."], shop='vg_candles', work2=('pray', 1.6, -1.4), social=('pray', -1.6, 1.6), **VIG),
    resident(V, 'vg_ada', 'Sister Agathe', 'f', 33, 'shroud-washer', 'vg_hall', ('laundry', -1.5, -1.0), 'wash shrouds', 'praying', 'a shroud with nobody to wear it', 'to be allowed into the inner chapel', 'She has been into the inner chapel. She does not talk about it.', 'formal', ["White is for waiting.", "The cloths are washed in rain, never sea. Never sea."], work2=('laundry', 1.5, -1.0), social=('pray', 0, 1.6), **VIG),
    resident(V, 'vg_tam', 'Tamsin Rook', 'f', 58, 'carver', 'vg_bell', ('repair', -4.5, -3.8), 'carve names', 'reading', 'running out of planks', 'to carve her own name last', 'Some of the names are of people still alive.', 'formal', ["Every name is cut where the water can read it.", "Would you like yours added? It doesn't hurt. Not yet."], work2=('repair', 2, -3.8), social=('sit', -5, 3.6), **VIG),
    resident(V, 'vg_luc', 'Lucan Morrow', 'm', 27, 'acolyte', 'vg_chapels', ('pray', -4, 2.3), 'tend the chapels', 'praying', 'being asked to go inside', 'to be told what the inner chapel is for', 'He has heard someone humming behind the door with no handle.', 'formal', ["The doors don't have handles. That's not a question.", "Walk softly. They sleep lightly here. All of them."], work2=('pray', 4, 2.3), social=('pray', 0, -1.5), **VIG),
    resident(V, 'vg_mab', 'Mab Corwen', 'f', 64, 'widow', 'vg_still', ('sit', -1.4, 1.0), 'keep the chair', 'praying', 'the chair being taken', 'for him to sit in it', 'He drowned forty years ago. She lays a plate every night.', 'warm', ["That chair's taken. He's late. He's always late.", "You have a kind face. Wet, though. Everyone's wet."], work2=('sit', -1.4, 1.0), social=('sit', -1.4, 1.0), night='sit', **VIG),
    resident(V, 'vg_ewan', 'Ewan Leask', 'm', 45, 'ferryman', 'vg_cup', ('watch', 6.5, 3.6), 'row the dead out', 'night fishing', 'a body that floats back', 'one crossing without a passenger', 'Not all his passengers were dead when he took them out.', 'blunt', ["I row them out past the shrine. Then I row back. That's the job.", "You're asking a lot of questions for someone with a boat."], work2=('watch', 8.5, -3.8), social=('sit', 5.5, 2.4), **VIG),
    resident(V, 'vg_ilse', 'Ilse Varn', 'f', 22, 'singer', 'vg_hall', ('pray', -5.5, -1.8), 'sing', 'praying', 'her voice going', 'to sing with the choir she hears at night', 'She is the only one who admits she hears it.', 'warm', ["Do you hear them at night? Low, under the planks?", "I sing so they know someone's listening."], work2=('pray', 5.5, 1.8), social=('pray', 0, -1.5), **VIG),
    resident(V, 'vg_corm', 'Cormac Dunne', 'm', 61, 'lamp-keeper', 'vg_still', ('watch', 2.2, 1.0), 'keep the lamps', 'reading', 'the lamp that is never lit', 'to be the one who lights it', 'He knows why it is never lit, and he is afraid of the day it is.', 'formal', ["Every lamp is lit but that one. Don't ask me to.", "Oil's dear. Darkness is free. We buy what we can."], work2=('watch', 1.5, -2.2), social=('sit', 0.5, 2.3), **VIG),
    resident(V, 'vg_pia', 'Pia Thorne', 'f', 40, 'confessor', 'vg_chapels', ('pray', 4, -1.6), 'hear confessions', 'praying', 'a confession she cannot forget', 'to be told one true thing', 'She remembers every confession. Word for word.', 'formal', ["Kneel if you like. Or don't. The booth hears either way.", "You've done something on another raft. It's on you like salt."], work2=('pray', -4, -1.6), social=('pray', 4, 1.6), **VIG),
    resident(V, 'vg_sol', 'Solene Abbot', 'f', 49, 'tide-reader', 'vg_shrine', ('watch', 1.8, 1.8), 'read the tides', 'reading', 'the tide not turning', 'to read the day the Rise ends', 'Her tide tables are always right. She does not know why.', 'formal', ["High water at four, and something with it.", "The marks on the shrine are tides. And something else."], work2=('watch', -1.8, 1.8), social=('pray', 0, 2.3), **VIG),
])

# ====================================================================== LOWLIGHT — the smugglers
L = 'lowlight'
lowlight = link([
    resident(L, 'll_vix', 'Vix Calder', 'f', 35, 'fence', 'll_alley', ('sell', -2.5, 1.2), 'fence goods', 'gambling', 'a Hollow informant in the alley', 'to retire to a raft nobody can find', 'She informs on rival fences to the Hollows.', 'casual', ["Stolen? I don't know that word. Show me.", "Fair price, no questions. Well — fewer questions."], shop='ll_fence', work2=('sell', -2.5, 1.2), social=('talk', 3, 3.6)),
    resident(L, 'll_kade', 'Kade Morrell', 'm', 42, 'smuggler', 'll_dock', ('haul', 2.5, 3.8), 'run cargo', 'running', 'a searchlight finding him', 'one run big enough to stop', 'He has already made that run, and spent it.', 'blunt', ["You didn't see me. I didn't see you. Lovely.", "Engine off past the buoys. Paddle the last bit."], work2=('haul', -2.5, 5.2), social=('talk', -3, 4.8)),
    resident(L, 'll_noor', 'Noor Halim', 'f', 29, 'lookout', 'll_signal', ('watch', -1.5, 2.0), 'watch the fog', 'night fishing', 'missing a patrol', 'a pair of real binoculars', 'She signals the Hollows too, when they pay.', 'casual', ["Two long, one short means a patrol. Learn it.", "If the lamp's dark, you weren't here."], work2=('watch', 1.5, -2.0), social=('watch', -1.5, -2.0), night='watch'),
    resident(L, 'll_sil', 'Silas Wren', 'm', 51, 'forger', 'll_alley', ('repair', 3.5, -0.5), 'forge papers', 'reading', 'his hands', 'one perfect Highmark seal', 'He forged his own Standing tag years ago and still wears it.', 'formal', ["Tags, permits, a letter from your mother. Paper's paper.", "Hold still. Faces are the hard part."], shop='ll_forger', work2=('repair', 3.5, -0.5), social=('sit', -4, -4)),
    resident(L, 'll_pip', 'Pip Saunders', 'm', 19, 'runner', 'll_huts', ('haul', -3.2, 2.3), 'run packages', 'running', 'getting caught with a package', 'a boat that outruns the Hollows', 'He opened one package. He is still thinking about it.', 'casual', ["Package for you? No? Shame.", "Fastest legs in Lowlight. Don't test it."], work2=('haul', 3.2, 2.3), social=('talk', 0, 1)),
    resident(L, 'll_gret', 'Gretchen Moss', 'f', 47, 'stash-keeper', 'll_back', ('watch', -2.5, -1.2), 'keep stashes', 'gossip', 'someone finding the false walls', 'to remember where every stash is', 'She has lost two. She blames Pip.', 'blunt', ["Walls are walls. Mostly.", "If you find something here, you didn't."], work2=('watch', 2.5, 1.2), social=('talk', 0, 1.2)),
    resident(L, 'll_jem', 'Jem Halloway', 'm', 33, 'informant', 'll_rat', ('sit', 6.5, 3.4), 'listen', 'gossip', 'being found out', 'to get out of Lowlight alive', 'He reports to a Hollow sergeant once a week. The Rat knows.', 'nervous', ["Don't — don't sit too close. People see.", "I don't know anything. Who said I know anything?"], work2=('sit', -6.5, 3.4), social=('sit', 6.5, 3.4), tr={'caution': 0.9, 'courage': 0.15, 'honesty': 0.3}),
    resident(L, 'll_rosa', 'Rosa Ibarra', 'f', 40, 'boat mechanic', 'll_dock', ('repair', -2.5, 3.8), 'fix engines', 'tinkering', 'an engine dying mid-run', 'a quiet engine that is also fast', 'She tunes the Hollow interceptors too. Badly, on purpose.', 'blunt', ["Quiet or fast. Pick one. I'll give you both for double.", "Baffles help. Paddles help more."], work2=('repair', 2.5, 5.0), social=('talk', 2, 5.4)),
    resident(L, 'll_otto', 'Otto Brann', 'm', 58, 'black marketeer', 'll_alley', ('sell', 1, 1.2), 'sell what Highmark keeps', 'gambling', 'Highmark seals going bad', 'one crate of real medicine', 'His sealed tins are refilled.', 'formal', ["Sealed Highmark tins. Antibiotics, some days. Ask nicely.", "Prices are what they are because the Hollows are what they are."], shop='ll_black', work2=('sell', 1, 1.2), social=('sit', 5, 3.6)),
    resident(L, 'll_wen', 'Wen Ashby', 'f', 26, 'signaller', 'll_signal', ('watch', 1.5, 2.0), 'work the lamp', 'reading', 'sending the wrong code', 'to teach the code to someone worth it', 'She made up half the code.', 'casual', ["Short short long. That's 'come in'. Don't use it.", "The lamp talks. Most people don't listen."], work2=('watch', -1.5, -2.0), social=('watch', 1.5, -2.0), night='watch'),
    resident(L, 'll_hugh', 'Hugh Garrow', 'm', 45, 'den keeper', 'll_alley', ('sit', -4.5, 4.4), 'keep the den', 'gossip', 'a raid', 'one quiet year', 'The den has a second exit. Only he knows where.', 'blunt', ["Den's for members. You're not one. Yet.", "Mind your head. Mind your business."], work2=('sit', -4.5, 4.4), social=('talk', -2, 4.4)),
    resident(L, 'll_bea', 'Bea Lorne', 'f', 63, 'net-mender', 'll_huts', ('mend', 2.5, -2.3), 'mend nets', 'gossip', 'the fog lifting', 'her grandson back from the Hollows', 'She hides runners under the nets.', 'warm', ["Fog's a blanket. Without it we'd all be in Highmark's books.", "Sit. Hold this end. You've got the hands for it."], work2=('mend', -2.5, -2.3), social=('sit', 0, -2.3)),
    resident(L, 'll_cass', 'Cass Dunmore', 'm', 37, 'gangway guard', 'll_back', ('watch', 3.4, -1.0), 'guard the back door', 'gambling', 'letting the wrong boat in', 'a share instead of a wage', 'He takes a cut of every crate.', 'blunt', ["Back door's closed. Unless it isn't.", "Name? Never mind. Faces I remember."], work2=('watch', -3.4, 1.0), social=('talk', 0, -1.2)),
])

# ====================================================================== town structure
towns = {
    "_doc": "Raft towns: generated by scripts/gen-towns.py (edit there). Merged into rafts / npcs / people / trade by data/index.js. platforms: new rafts, or {extend: id} to add structures to an existing one; bridges like rafts.json; lamp = lantern colour; crowd = crowd murmur gain; ambient = sound emitters at the town centre; residents = npcs.json + people.json fields; hidden = three things to find (Towns.js).",
    "habits": {"tending": {"hour": 19.5, "risky": False, "desc": "walks the beds with a lamp, talking to the plants"}},
    "towns": {
        "portage": {
            "lamp": [1, 0.62, 0.3], "crowd": 1,
            "ambient": [{"type": "gulls", "x": 0, "z": 0}, {"type": "hammer", "x": 24, "z": -12, "rate": 1.4}],
            "platforms": [
                {"extend": "repair", "structures": [{"type": "crane", "x": 2.5, "z": 7.5, "h": 13, "jib": 9, "ry": 0}]},
                {"extend": "market", "structures": [{"type": "scales", "x": 2.6, "z": 5.0}, {"type": "priceboard", "x": -8.4, "z": -3.3}]},
                {"extend": "chapel", "structures": [{"type": "bellpost", "x": -2.5, "z": 6}]},
                {"id": "lanes", "name": "Lantern Lane", "pos": [8, 44], "ry": -0.12, "pieces": [{"piece": "barge", "x": 0, "z": 0}],
                 "structures": [{"type": "awninglane", "x": 0, "z": 0, "len": 14, "n": 5}, {"type": "priceboard", "x": -7.4, "z": -3.3}, {"type": "scales", "x": 6.2, "z": 2.9}, {"type": "laundry", "x": -2, "z": 3.3}, {"type": "lantern", "x": 8, "z": -3}]},
            ],
            "bridges": [["sleep2", [3, 3.9], "lanes", [-6, -3.9]]],
            "residents": [],
            "hidden": [
                {"id": "pt_coin_tin", "raft": "lanes", "x": 8.2, "z": 3.4, "kind": "stash", "name": "a tin wedged under the lane decking", "loot": {"scrap": 14, "battery": 1}},
                {"id": "pt_crane_note", "raft": "repair", "x": 3.8, "z": 8.6, "kind": "note", "name": "a note tied to the crane hook", "text": "Crane log, in a hurry: 'Lifted the last Highmark crate at 2am. It was heavier than the manifest. It knocked from inside. We put it back in the water.'"},
                {"id": "pt_scale_weights", "raft": "market", "x": 3.3, "z": 5.6, "kind": "stash", "name": "Odile's other weights (lighter than they say)", "loot": {"scrap": 6}},
            ],
            "shops": {},
        },
        "greentide_barge": {
            "lamp": [1, 0.9, 0.55], "crowd": 0.2,
            "ambient": [{"type": "insects", "x": -20, "z": 4, "seed": 3}, {"type": "chimes", "x": -18, "z": 8}, {"type": "drip", "x": 0, "z": 0}],
            "platforms": [
                {"id": "gt_glass", "name": "The Glasshouse", "pos": [-20, 4], "ry": 0, "pieces": [{"piece": "cardeck", "x": 0, "z": 0}],
                 "structures": [{"type": "greenhouse", "x": 0, "z": -0.6, "w": 9, "d": 5.6, "h": 6.5}, {"type": "barrels", "x": 5.6, "z": 3.0, "n": 4}, {"type": "planters", "x": -1.5, "z": 4.4}, {"type": "lantern", "x": -6.2, "z": 4.2}]},
                {"id": "gt_ponds", "name": "Carp Ponds", "pos": [16, 12], "ry": 0.3, "pieces": [{"piece": "plankdeck", "x": 0, "z": 0}],
                 "structures": [{"type": "pond", "x": -1.6, "z": 0}, {"type": "barrels", "x": 2.4, "z": -0.9, "n": 3}]},
                {"id": "gt_hydro", "name": "The Troughs", "pos": [-14, -12], "ry": -0.2, "pieces": [{"piece": "pontoon", "x": 0, "z": 0}],
                 "structures": [{"type": "hydro", "x": -0.3, "z": 0}]},
                {"extend": "gt_plots", "structures": [{"type": "trellis", "x": 0, "z": 10.6}]},
                {"extend": "gt_still", "structures": [{"type": "barrels", "x": -1.8, "z": 2.0, "n": 2}]},
            ],
            "bridges": [["gt_plots", [-6.8, 1], "gt_glass", [6.8, 0]], ["gt_plots", [6.8, 4], "gt_ponds", [-3.8, -1]], ["gt_fermentary", [-8.8, 3], "gt_hydro", [2.8, -1]]],
            "residents": greentide,
            "hidden": [
                {"id": "gt_seed_drawer", "raft": "gt_plots", "x": -6.2, "z": 4.6, "kind": "stash", "name": "the seed vault's second drawer", "locked": 0.5, "loot": {"seed_packet": 3, "old_book": 1}},
                {"id": "gt_compost_note", "raft": "gt_hydro", "x": 2.4, "z": 2.4, "kind": "note", "name": "a waxed note in the compost", "text": "Bram's hand: 'Highmark took her for the glass plant. Papers say voluntary. My signature, her face. Turn the heap, Bram. Turn the heap.'"},
                {"id": "gt_glass_key", "raft": "gt_glass", "x": -6.2, "z": -4.4, "kind": "stash", "name": "a jar of glass offcuts with a key in it", "loot": {"glass_jar": 1, "scrap": 5}},
            ],
            "shops": {
                "gt_seeds": {"name": "Wren's seed drawer", "raft": "greentide_barge", "buyRate": 0.7, "sells": {"seed_packet": {"price": 3, "stock": 6}, "kelp": {"price": 2, "stock": 6}, "tea": {"price": 2, "stock": 4}}, "buys": ["food", "material"]},
                "gt_water": {"name": "Pell's still", "raft": "greentide_barge", "buyRate": 0.6, "sells": {"clean_water": {"price": 2, "stock": 8}, "tea": {"price": 2, "stock": 3}}, "buys": ["material"]},
                "gt_herbs": {"name": "Amara's herbs", "raft": "greentide_barge", "buyRate": 0.7, "sells": {"bandage": {"price": 4, "stock": 3}, "tea": {"price": 2, "stock": 5}}, "buys": ["food", "medical"]},
            },
        },
        "rusthold_tender": {
            "lamp": [1, 0.46, 0.18], "crowd": 0.35,
            "ambient": [{"type": "hammer", "x": -4, "z": -12, "rate": 0.8}, {"type": "steam", "x": 0, "z": 0}, {"type": "generator", "x": -22, "z": 4}],
            "platforms": [
                {"id": "rh_forge", "name": "The Forge Deck", "pos": [-4, -12], "ry": 0.1, "pieces": [{"piece": "barge", "x": 0, "z": 0}],
                 "structures": [{"type": "furnace", "x": -5, "z": -1.2}, {"type": "anvil", "x": -1.5, "z": 1.5}, {"type": "anvil", "x": 1.5, "z": 1.5}, {"type": "shutters", "x": 5, "z": 0}, {"type": "chimney", "x": -7.6, "z": 2.6, "h": 17}]},
                {"id": "rh_scrap", "name": "Scrap Hill", "pos": [-22, 4], "ry": -0.15, "pieces": [{"piece": "cardeck", "x": 0, "z": 0}],
                 "structures": [{"type": "scrapheap", "x": -3.2, "z": 1.4, "n": 24}, {"type": "scrapheap", "x": 3.6, "z": 1.8, "n": 14}, {"type": "gantry", "x": 0, "z": -3.0, "w": 8, "h": 6.5}]},
                {"extend": "rh_rig", "structures": [{"type": "walkway", "x": 0, "z": 12.2, "len": 10, "h": 2.6}]},
            ],
            "bridges": [["rh_rig", [-4.8, 1], "rh_forge", [3, 3.9]], ["rh_rig", [-5, 9], "rh_scrap", [6.8, 0]]],
            "residents": rusthold,
            "hidden": [
                {"id": "rh_furnace_cache", "raft": "rh_forge", "x": -7.8, "z": -3.4, "kind": "stash", "name": "a cache behind the cold side of the furnace", "loot": {"round": 6, "scrap": 10}},
                {"id": "rh_contract", "raft": "rh_rig", "x": -4.2, "z": -4.2, "kind": "note", "name": "a contract folded into a toolbox", "text": "Highmark Works Contract, Rusthold Tender: 'All steel produced is the property of the Concord until paid for. Payment on delivery of all steel produced.' Signed, A. Holt. Under it, in pencil: 'all of it. forever.'"},
                {"id": "rh_mark", "raft": "rh_scrap", "x": 5.8, "z": -4.2, "kind": "stash", "name": "a blade wrapped in oilcloth with Jun's mark on it", "loot": {"scrap_machete": 1}},
            ],
            "shops": {
                "rh_scrap": {"name": "Ivo's scrap", "raft": "rusthold_tender", "buyRate": 0.9, "sells": {"scrap": {"price": 2, "stock": 20}, "copper": {"price": 3, "stock": 6}, "tape": {"price": 4, "stock": 3}}, "buys": ["salvage", "material"]},
                "rh_tools": {"name": "Brask's tools", "raft": "rusthold_tender", "buyRate": 0.7, "sells": {"lockpick": {"price": 12, "stock": 2}, "tape": {"price": 4, "stock": 3}, "battery": {"price": 6, "stock": 2}}, "buys": ["material", "salvage"]},
            },
        },
        "vigil": {
            "lamp": [0.7, 0.42, 0.22], "crowd": 0, "fog": 0.55,
            "ambient": [{"type": "deepHum", "x": 0, "z": 8, "gain": 0.45}, {"type": "choir", "x": 0, "z": 30, "gain": 0.7}, {"type": "whisper", "x": 0, "z": 12}, {"type": "lap", "x": 0, "z": 0}, {"type": "whistle", "x": 0, "z": 16, "seed": 300}],
            "platforms": [
                {"id": "vg_bell", "name": "The Drowned Bell", "pos": [-18, 10], "ry": 0.2, "pieces": [{"piece": "cardeck", "x": 0, "z": 0}],
                 "structures": [{"type": "belltower", "x": 0, "z": 0, "h": 17}, {"type": "candlerail", "x": 0, "z": 4.6, "len": 12}, {"type": "names", "x": 0, "z": -3.2, "rows": 5}, {"type": "spiral", "x": 4.8, "z": -3.4}]},
                {"id": "vg_shrine", "name": "The Tide-Shrine", "pos": [19, 8], "ry": -0.3, "pieces": [{"piece": "pontoon", "x": 0, "z": 0}],
                 "structures": [{"type": "shrine", "x": 0, "z": 0, "h": 7}, {"type": "candlerail", "x": 0, "z": -2.6, "len": 5}]},
                {"id": "vg_chapels", "name": "The Narrow Chapels", "pos": [0, 32], "ry": 0, "pieces": [{"piece": "plankdeck", "x": -4, "z": 0}, {"piece": "plankdeck", "x": 4, "z": 0}],
                 "structures": [{"type": "chapel", "x": -4, "z": -0.4, "d": 3.8}, {"type": "chapel", "x": 4, "z": -0.4, "d": 3.8}, {"type": "spiral", "x": 0, "z": 1.6}]},
                {"id": "vg_still", "name": "The Empty Chair", "pos": [-14, -12], "ry": 0.4, "pieces": [{"piece": "pontoon", "x": 0, "z": 0}],
                 "structures": [{"type": "emptychair", "x": -0.6, "z": -0.2}, {"type": "unlitlamp", "x": 2.2, "z": 2.2}, {"type": "spiral", "x": 0.8, "z": -2.0}]},
                {"extend": "vg_hall", "structures": [{"type": "shrouds", "x": 0, "z": -2.0, "n": 6}, {"type": "handbells", "x": -4, "z": 2.0}, {"type": "names", "x": 4.5, "z": 0.6, "rows": 3}]},
                {"extend": "vg_cup", "structures": [{"type": "candlerail", "x": 0, "z": 3.7, "len": 14}]},
            ],
            "bridges": [["vg_cup", [-8.8, 2], "vg_bell", [6.8, -3]], ["vg_cup", [8.8, 2], "vg_shrine", [-2.8, -2]], ["vg_hall", [0, 2.4], "vg_chapels", [0, -2.4]], ["vg_cup", [-6, -3.9], "vg_still", [2.8, 2]]],
            "residents": vigil,
            "hidden": [
                {"id": "vg_inner", "raft": "vg_chapels", "x": 4, "z": 1.9, "kind": "stash", "name": "the inner chapel (no handle; a keyhole low down)", "locked": 0.85, "loot": {"old_book": 1, "candle": 2}, "onOpen": "Inside: a long table, candles burned to nothing, and a chair at the end turned to face the wall. Names are cut into the table. The newest is still pale wood. You don't recognise it. You're glad."},
                {"id": "vg_confession", "raft": "vg_chapels", "x": -4, "z": 1.9, "kind": "confession", "name": "the confession booth"},
                {"id": "vg_spiral_rubbing", "raft": "vg_bell", "x": 4.8, "z": -3.4, "kind": "clue", "name": "a charcoal rubbing of the spiral, left on the deck", "text": "A rubbing of the carved spiral, done on Portage chart paper. Someone has drawn a line from the spiral's centre out to a raft at the east edge of Portage, and written: 'He takes them from the edge. Always the edge. The water tells us where.' The handwriting slopes like a ledger-keeper's.", "flag": "vigil_killer_clue"},
            ],
            "shops": {
                "vg_tea": {"name": "Hester's tea", "raft": "vigil", "buyRate": 0.5, "sells": {"tea": {"price": 1, "stock": 9}, "clean_water": {"price": 1, "stock": 5}}, "buys": ["food"]},
                "vg_candles": {"name": "Orrin's candles", "raft": "vigil", "buyRate": 0.5, "sells": {"candle": {"price": 2, "stock": 8}, "festival_lantern": {"price": 2, "stock": 3}}, "buys": ["material"]},
            },
        },
        "lowlight": {
            "lamp": [1, 0.48, 0.2], "crowd": 0.12,
            "ambient": [{"type": "drip", "x": 20, "z": 6}, {"type": "creak", "x": 0, "z": 10}, {"type": "hum", "x": -40, "z": 0, "freq": 31}, {"type": "lap", "x": 0, "z": 0}],
            "platforms": [
                {"id": "ll_alley", "name": "Tarp Alley", "pos": [20, 6], "ry": 0.1, "pieces": [{"piece": "cardeck", "x": 0, "z": 0}],
                 "structures": [{"type": "tarpalley", "x": 0, "z": -1.6, "len": 11}, {"type": "den", "x": -3.6, "z": 3.0}, {"type": "falsewall", "x": 4.2, "z": 3.4}]},
                {"id": "ll_signal", "name": "Signal Post", "pos": [-10, -16], "ry": -0.2, "pieces": [{"piece": "pontoon", "x": 0, "z": 0}],
                 "structures": [{"type": "signalmast", "x": 0, "z": 0, "h": 11}, {"type": "ropeladder", "x": 2.9, "z": 0}]},
                {"id": "ll_back", "name": "The Back Door", "pos": [-22, -8], "ry": 0.25, "pieces": [{"piece": "hulldeck", "x": 0, "z": 0}],
                 "structures": [{"type": "gangway", "x": 0, "z": 0, "len": 7}, {"type": "falsewall", "x": 0, "z": -1.7}],
                 "mooring": {"x": 5.4, "z": 0, "facing": 1.5708, "stepX": 3.8, "stepZ": 0, "standingMax": 7, "name": "the back door"}},
            ],
            "bridges": [["ll_rat", [8.8, 0], "ll_alley", [-6.8, 0]], ["ll_rat", [-4, -3.9], "ll_signal", [2.8, 2]], ["ll_dock", [3, -1.9], "ll_back", [0, 1.9]]],
            "residents": lowlight,
            "hidden": [
                {"id": "ll_falsewall", "raft": "ll_alley", "x": 4.2, "z": 3.8, "kind": "stash", "name": "a stash behind the false wall", "loot": {"round": 8, "lockpick": 1, "scrap": 20}},
                {"id": "ll_ledger", "raft": "ll_back", "x": 0, "z": -1.3, "kind": "note", "name": "a ledger page behind the back-door wall", "text": "Payments, Lowlight to 'the Sergeant', every seventh day. Next to the last three: 'J.H. — he talks, we pay less.' Someone has underlined J.H. twice."},
                {"id": "ll_code", "raft": "ll_signal", "x": -2.2, "z": -2.2, "kind": "note", "name": "the signal code, scratched inside a lamp hood", "text": "Short-short-long: come in. Long-long: patrol. Long-short-long: Hollows in the fog. Three short: run. (Under it, newer: 'four short: they know.')"},
            ],
            "shops": {
                "ll_fence": {"name": "Vix's fence", "raft": "lowlight", "buyRate": 0.75, "fence": True, "sells": {"lockpick": {"price": 10, "stock": 3}, "tape": {"price": 3, "stock": 4}}, "buys": ["salvage", "valuable", "contraband", "material", "food"]},
                "ll_forger": {"name": "Silas's papers", "raft": "lowlight", "buyRate": 0.5, "sells": {"old_book": {"price": 8, "stock": 1}}, "buys": ["valuable"]},
                "ll_black": {"name": "Otto's sealed goods", "raft": "lowlight", "buyRate": 0.6, "sells": {"canned_fish": {"price": 6, "stock": 4}, "bandage": {"price": 6, "stock": 3}, "battery": {"price": 8, "stock": 3}}, "buys": ["valuable", "contraband"]},
            },
        },
    },
}
out = os.path.join(ROOT, 'src', 'data', 'towns.json')
json.dump(towns, open(out, 'w'), indent=1)
print('wrote', out, sum(len(t['residents']) for t in towns['towns'].values() if isinstance(t, dict)), 'residents')
