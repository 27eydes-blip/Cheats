"""Monthly automatic-leads pull (see LEAD_AUTOFILL in src/config.js).

Reads the newest Overture Maps places release (free open data on public S3, overturemaps.org),
keeps businesses inside LEAD_AUTOFILL.area whose category belongs to a niche, and sends them to
the Worker's /api/leads-sync in batches. Run by .github/workflows/visibility-leads.yml.

  node scripts/autofill-config.mjs > /tmp/autofill.json
  python3 scripts/overture-leads.py /tmp/autofill.json --dry-run          # counts only
  LEADS_SYNC_TOKEN=... python3 scripts/overture-leads.py /tmp/autofill.json --site https://gleydemarketing.com
"""
import json, os, re, sys, time, urllib.request
import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as pafs

BUCKET = 'overturemaps-us-west-2'
BATCH = 500


def latest_release():
    url = f'https://{BUCKET}.s3.us-west-2.amazonaws.com/?list-type=2&prefix=release/&delimiter=/'
    xml = urllib.request.urlopen(url, timeout=60).read().decode()
    rels = sorted(re.findall(r'<Prefix>release/([0-9][^<]*)/</Prefix>', xml))
    if not rels:
        sys.exit('No Overture release found')
    return rels[-1]


def pull(cfg, release):
    box = cfg['area']['bbox']
    cat_to_niche = {c: n['name'] for n in cfg['niches'] for c in n['categories']}
    s3 = pafs.S3FileSystem(anonymous=True, region='us-west-2')
    d = ds.dataset(f'{BUCKET}/release/{release}/theme=places/type=place/', filesystem=s3, format='parquet')
    f = ((pc.field('bbox', 'xmin') > box['west']) & (pc.field('bbox', 'xmax') < box['east'])
         & (pc.field('bbox', 'ymin') > box['south']) & (pc.field('bbox', 'ymax') < box['north'])
         & (pc.field('confidence') >= cfg['minConfidence']))
    cols = ['id', 'names', 'taxonomy', 'phones', 'websites', 'addresses', 'confidence', 'operating_status']
    out = []
    for r in d.to_table(columns=cols, filter=f).to_pylist():
        cat = (r.get('taxonomy') or {}).get('primary')
        niche = cat_to_niche.get(cat)
        if not niche or r.get('operating_status') in ('permanently_closed', 'temporarily_closed'):
            continue
        addr = (r.get('addresses') or [{}])[0] or {}
        region = (addr.get('region') or cfg['area']['state']).upper().removeprefix('US-')
        if addr.get('country') != 'US' or region != cfg['area']['state']:
            continue
        phone = next((p for p in (r.get('phones') or []) if p), None)
        name = (r.get('names') or {}).get('primary')
        if not phone or not name:
            continue
        out.append({'id': r['id'], 'niche': niche, 'category': cat, 'business': name, 'phone': phone,
                    'website': next(iter(r.get('websites') or []), None), 'city': addr.get('locality'),
                    'state': cfg['area']['state'], 'confidence': round(r.get('confidence') or 0, 3)})
    return out


def post(site, token, body):
    req = urllib.request.Request(site.rstrip('/') + '/api/leads-sync', data=json.dumps(body).encode(), method='POST',
                                 headers={'content-type': 'application/json', 'authorization': f'Bearer {token}',
                                          'user-agent': 'gleyde-leads-sync'})
    for attempt in range(4):
        try:
            return json.loads(urllib.request.urlopen(req, timeout=120).read())
        except Exception as e:  # retry network hiccups, then give up loudly
            if attempt == 3:
                raise
            print('retrying after', e, file=sys.stderr)
            time.sleep(5 * (attempt + 1))


def main():
    cfg = json.load(open(sys.argv[1]))
    dry = '--dry-run' in sys.argv
    site = sys.argv[sys.argv.index('--site') + 1] if '--site' in sys.argv else None
    release = latest_release()
    rows = pull(cfg, release)
    counts = {}
    for r in rows:
        counts[r['niche']] = counts.get(r['niche'], 0) + 1
    print(f'Overture {release}: {len(rows)} businesses in {cfg["area"]["name"]}')
    for k in sorted(counts):
        print(f'  {k}: {counts[k]}')
    if dry:
        return
    token = os.environ.get('LEADS_SYNC_TOKEN')
    if not site or not token:
        sys.exit('Need --site and LEADS_SYNC_TOKEN (or --dry-run)')
    if len(rows) < 1000:
        sys.exit('Fewer than 1,000 businesses: refusing to sync (the pull probably failed)')
    started = int(time.time() * 1000)
    saved = 0
    for i in range(0, len(rows), BATCH):
        saved += post(site, token, {'businesses': rows[i:i + BATCH]})['saved']
    print('saved', saved, '| finish:', post(site, token, {'done': True, 'startedAt': started}))


if __name__ == '__main__':
    main()
