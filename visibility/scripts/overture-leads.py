"""Automatic-leads pull (see LEAD_AUTOFILL in src/config.js).

Reads the newest Overture Maps places release (free open data on public S3, overturemaps.org), keeps
complete, open US businesses (name, phone, website, city, state) whose category belongs to a niche,
one per phone number, and syncs them into the Worker's lead pool through /api/leads-sync:

  1. asks the pool which businesses it already holds (id + fingerprint); daily runs reuse the list the last
     run saved (--state), so they do not read the whole pool every day,
  2. sends only new or changed ones, nearest to LEAD_AUTOFILL.area.home first,
  3. removes the ones the new pull no longer lists (closed or moved; the Worker keeps any already handed out),
     with 2 and 3 together touching at most LEAD_AUTOFILL.maxPerDay businesses a UTC day (the Worker counts; the rest wait for the next run)
     and stopping before the database reaches maxDbMB,
  4. says done, so the Worker tops up callers (and, with --full, recounts the pool).

Run by .github/workflows/visibility-leads.yml.

  node scripts/autofill-config.mjs > /tmp/autofill.json
  python3 scripts/overture-leads.py /tmp/autofill.json --dry-run          # counts only
  python3 scripts/overture-leads.py /tmp/autofill.json --site https://gleydemarketing.com [--state FILE] [--full] [--allow-shrink]
    --full   ask the pool what it holds (ignore --state) and recount it: the monthly run
    --state  where the list of what the pool holds is kept between runs
  (in GitHub Actions it signs in with the job's OIDC token; elsewhere set LEADS_SYNC_TOKEN)
"""
import hashlib, json, math, os, re, sys, time, urllib.request
import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as pafs

BUCKET = 'overturemaps-us-west-2'
BATCH = 500
STATES = set('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split())
US_BOX = {'west': -180, 'east': -60, 'south': 17, 'north': 72}  # 50 states and DC; country is checked per row


def latest_release():
    url = f'https://{BUCKET}.s3.us-west-2.amazonaws.com/?list-type=2&prefix=release/&delimiter=/'
    xml = urllib.request.urlopen(url, timeout=60).read().decode()
    rels = sorted(re.findall(r'<Prefix>release/([0-9][^<]*)/</Prefix>', xml))
    if not rels:
        sys.exit('No Overture release found')
    return rels[-1]


def miles(lat1, lon1, lat2, lon2):
    p = math.pi / 180
    a = math.sin((lat2 - lat1) * p / 2) ** 2 + math.cos(lat1 * p) * math.cos(lat2 * p) * math.sin((lon2 - lon1) * p / 2) ** 2
    return 3958.8 * 2 * math.asin(math.sqrt(a))


def phone_key(p):
    d = re.sub(r'\D', '', p or '')
    if len(d) == 11 and d.startswith('1'):
        d = d[1:]
    return d if len(d) == 10 else None


def fingerprint(r):
    keys = ('niche', 'category', 'business', 'phone', 'website', 'city', 'state', 'miles', 'confidence')
    return hashlib.sha1(json.dumps([r[k] for k in keys], ensure_ascii=False).encode()).hexdigest()[:16]


def pull(cfg, release):
    area = cfg['area']
    states = set(s.upper() for s in area['states']) if area.get('states') else STATES
    home = area['home']
    cat_to_niche = {c: n['name'] for n in cfg['niches'] for c in n['categories']}
    s3 = pafs.S3FileSystem(anonymous=True, region='us-west-2')
    d = ds.dataset(f'{BUCKET}/release/{release}/theme=places/type=place/', filesystem=s3, format='parquet')
    box = area.get('bbox') or US_BOX
    f = ((pc.field('bbox', 'xmin') > box['west']) & (pc.field('bbox', 'xmax') < box['east'])
         & (pc.field('bbox', 'ymin') > box['south']) & (pc.field('bbox', 'ymax') < box['north'])
         & (pc.field('confidence') >= cfg['minConfidence'])
         & pc.field('taxonomy', 'primary').isin(list(cat_to_niche)))
    cols = ['id', 'names', 'taxonomy', 'phones', 'websites', 'addresses', 'confidence', 'operating_status', 'bbox']
    best = {}  # phone -> business: one business per number, the best listing wins
    for batch in d.to_batches(columns=cols, filter=f, batch_size=50_000):
        for r in batch.to_pylist():
            if r.get('operating_status') in ('permanently_closed', 'temporarily_closed'):
                continue
            addr = (r.get('addresses') or [{}])[0] or {}
            state = (addr.get('region') or '').upper().removeprefix('US-')
            if addr.get('country') != 'US' or state not in states:
                continue
            name = ((r.get('names') or {}).get('primary') or '').strip()
            phone = next((p for p in (r.get('phones') or []) if phone_key(p)), None)
            website = next((w for w in (r.get('websites') or []) if w and re.match(r'^https?://', w, re.I)), None)
            city = (addr.get('locality') or '').strip()
            if not (name and phone and website and city):  # complete leads only (Tristan's rule): callers get nothing else
                continue
            b = r['bbox']
            cat = r['taxonomy']['primary']
            row = {'id': r['id'], 'niche': cat_to_niche[cat], 'category': cat, 'business': name[:160], 'phone': phone,
                   'website': website[:300], 'city': city[:80], 'state': state, 'confidence': round(r.get('confidence') or 0, 3),
                   'miles': round(miles(home['lat'], home['lon'], (b['ymin'] + b['ymax']) / 2, (b['xmin'] + b['xmax']) / 2))}
            k = phone_key(phone)
            if k not in best or row['confidence'] > best[k]['confidence']:
                best[k] = row
    ring = max(1, cfg.get('ringMiles') or 10)
    out = sorted(best.values(), key=lambda r: (r['miles'] // ring, -r['confidence'], r['id']))  # the Worker's rank order
    for r in out:
        r['h'] = fingerprint(r)
    return out


_token = {'value': None, 'at': 0}


def bearer(cfg):
    """In GitHub Actions: a fresh GitHub sign-in token for this workflow (reused for 4 minutes). Elsewhere: LEADS_SYNC_TOKEN."""
    url, req_token = os.environ.get('ACTIONS_ID_TOKEN_REQUEST_URL'), os.environ.get('ACTIONS_ID_TOKEN_REQUEST_TOKEN')
    if url and req_token:
        if not _token['value'] or time.time() - _token['at'] > 240:
            q = urllib.request.Request(f"{url}&audience={cfg['github']['audience']}", headers={'authorization': f'bearer {req_token}'})
            _token.update(value=json.loads(urllib.request.urlopen(q, timeout=30).read())['value'], at=time.time())
        return _token['value']
    return os.environ.get('LEADS_SYNC_TOKEN')


def post(site, cfg, body, attempts=4):
    for attempt in range(attempts):
        req = urllib.request.Request(site.rstrip('/') + '/api/leads-sync', data=json.dumps(body).encode(), method='POST',
                                     headers={'content-type': 'application/json', 'authorization': f'Bearer {bearer(cfg)}',
                                              'user-agent': 'gleyde-leads-sync'})
        try:
            return json.loads(urllib.request.urlopen(req, timeout=120).read())
        except Exception as e:  # retry hiccups (and, on the first call, a deploy still rolling out), then fail loudly
            if attempt == attempts - 1:
                raise
            print('retrying after', e, file=sys.stderr)
            time.sleep(min(60, 5 * (attempt + 1)))


def pool_now(site, cfg):
    """{ext_id: fingerprint} for everything in the pool, a page at a time."""
    have, after, first = {}, '', True
    while True:
        page = post(site, cfg, {'list': True, 'after': after}, attempts=15 if first else 4)
        first = False
        for ext_id, h in page['rows']:
            have[ext_id] = h
        if not page.get('more') or not page['rows']:
            return have
        after = page['rows'][-1][0]


def arg(name):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else None


def main():
    cfg = json.load(open(sys.argv[1]))
    dry = '--dry-run' in sys.argv
    full = '--full' in sys.argv
    site, state_file = arg('--site'), arg('--state')
    if not dry and site and bearer(cfg):
        q = post(site, cfg, {'quota': True}, attempts=15)
        if q.get('finished'):
            print(f"the pool holds {q.get('total', 0):,}, its ceiling (poolCap): the job is done and no longer looks for or adds businesses")
            return
        if not full and min(q['left'], q.get('room', q['left'])) <= 0:
            print(f"nothing to do until tomorrow (UTC): today's limit (maxPerDay) or ceiling (poolCapByDay) is reached; pool holds {q.get('total', 0):,}")
            return
    release = latest_release()
    t0 = time.time()
    rows = pull(cfg, release)
    counts = {}
    for r in rows:
        counts[r['niche']] = counts.get(r['niche'], 0) + 1
    print(f'Overture {release}: {len(rows):,} complete businesses in {cfg["area"]["name"]} ({time.time() - t0:.0f}s)')
    for k in sorted(counts):
        print(f'  {k}: {counts[k]:,}')
    if dry:
        return
    if not site or not bearer(cfg):  # checked up front so a missing sign-in fails fast
        sys.exit('Need --site and a GitHub Actions sign-in or LEADS_SYNC_TOKEN (or --dry-run)')
    if len(rows) < 1000:
        sys.exit('Fewer than 1,000 businesses: refusing to sync (the pull probably failed)')

    if not full and state_file and os.path.exists(state_file):
        have = json.load(open(state_file))
        print(f'using the saved pool list ({len(have):,})')
    else:
        have = pool_now(site, cfg)
    want = {'overture:' + r['id']: r for r in rows}
    send = [r for r in rows if have.get('overture:' + r['id']) != r['h']]  # new or changed, already nearest first
    gone = [k for k in have if k not in want]
    print(f'pool holds {len(have):,}: {len(send):,} new or changed, {len(gone):,} no longer listed')
    if len(rows) < 0.8 * len(have) and '--allow-shrink' not in sys.argv:
        sys.exit('The new pull is over 20% smaller than the pool: refusing (rerun with --allow-shrink if the area was cut on purpose)')

    budget = post(site, cfg, {'quota': True})['left']  # what is left of today's maxPerDay
    print(f'today this run may touch {budget:,}')
    max_bytes = int(cfg.get('maxDbMB') or 10 ** 6) * 1_000_000
    saved = removed = 0
    # closed businesses first (they free room), then the nearest new or changed ones
    for i in range(0, min(len(gone), budget), 1000):
        part = gone[i:min(i + 1000, budget)]
        removed += post(site, cfg, {'remove': part})['removed']
        for k in part:
            have.pop(k, None)
    # ask again after the removals: today's limit for changes, and the room left under the pool's ceiling
    # (poolCap / poolCapByDay) for new ones, so a day's ceiling lands exactly
    q = post(site, cfg, {'quota': True})
    budget, room = q['left'], q.get('room', q['left'])
    picked = []
    for r in send:
        if len(picked) >= budget:
            break
        if ('overture:' + r['id']) not in have:
            if room <= 0:
                continue
            room -= 1
        picked.append(r)
    send = picked
    print(f'after removals: pool holds {q.get("total", 0):,}; sending {len(send):,}')
    full_db = False
    for i in range(0, len(send), BATCH):
        part = send[i:i + BATCH]
        res = post(site, cfg, {'businesses': part})
        saved += res['saved']
        if res.get('full'):  # some of this batch were not saved: leave it out of the list, the next run sorts it out
            print("the pool reached today's ceiling (poolCap / poolCapByDay): stopping here")
            break
        for r in part:
            have['overture:' + r['id']] = r['h']
        if res.get('dbBytes') and res['dbBytes'] > max_bytes:
            full_db = True
            print(f'database is {res["dbBytes"] / 1e6:.0f} MB, over maxDbMB: stopping here')
            break
        if i // BATCH % 20 == 19:
            print(f'  {saved:,} saved ({time.time() - t0:.0f}s)')
    if state_file:
        with open(state_file, 'w') as fh:
            json.dump(have, fh)
    left = len([r for r in rows if have.get('overture:' + r['id']) != r['h']]) + len([k for k in have if k not in want])
    print(f'saved {saved:,} | removed {removed:,} | still to do {left:,}{" (database full)" if full_db else ""} | finish:',
          post(site, cfg, {'done': True, 'recount': full}), f'| {time.time() - t0:.0f}s')


if __name__ == '__main__':
    main()
