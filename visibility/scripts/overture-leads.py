"""Monthly automatic-leads pull (see LEAD_AUTOFILL in src/config.js).

Reads the newest Overture Maps places release (free open data on public S3, overturemaps.org),
keeps businesses inside LEAD_AUTOFILL.area whose category belongs to a niche, and sends them to
the Worker's /api/leads-sync in batches. Run by .github/workflows/visibility-leads.yml.

  node scripts/autofill-config.mjs > /tmp/autofill.json
  python3 scripts/overture-leads.py /tmp/autofill.json --dry-run          # counts only
  python3 scripts/overture-leads.py   # in GitHub Actions (or with LEADS_SYNC_TOKEN set):
  python3 scripts/overture-leads.py /tmp/autofill.json --site https://gleydemarketing.com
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


def bearer(cfg):
    """In GitHub Actions: a fresh GitHub sign-in token for this workflow. Elsewhere: LEADS_SYNC_TOKEN."""
    url, req_token = os.environ.get('ACTIONS_ID_TOKEN_REQUEST_URL'), os.environ.get('ACTIONS_ID_TOKEN_REQUEST_TOKEN')
    if url and req_token:
        q = urllib.request.Request(f"{url}&audience={cfg['github']['audience']}", headers={'authorization': f'bearer {req_token}'})
        return json.loads(urllib.request.urlopen(q, timeout=30).read())['value']
    return os.environ.get('LEADS_SYNC_TOKEN')


def post(site, cfg, body, attempts=4):
    for attempt in range(attempts):
        req = urllib.request.Request(site.rstrip('/') + '/api/leads-sync', data=json.dumps(body).encode(), method='POST',
                                     headers={'content-type': 'application/json', 'authorization': f'Bearer {bearer(cfg)}',
                                              'user-agent': 'gleyde-leads-sync'})
        try:
            return json.loads(urllib.request.urlopen(req, timeout=120).read())
        except Exception as e:  # retry hiccups (and, on the first batch, a deploy still rolling out), then fail loudly
            if attempt == attempts - 1:
                raise
            print('retrying after', e, file=sys.stderr)
            time.sleep(min(60, 5 * (attempt + 1)))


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
    if not site or not bearer(cfg):  # noqa: checked up front so a missing sign-in fails fast
        sys.exit('Need --site and a GitHub Actions sign-in or LEADS_SYNC_TOKEN (or --dry-run)')
    if len(rows) < 1000:
        sys.exit('Fewer than 1,000 businesses: refusing to sync (the pull probably failed)')
    started = int(time.time() * 1000)
    saved = 0
    for i in range(0, len(rows), BATCH):
        saved += post(site, cfg, {'businesses': rows[i:i + BATCH]}, attempts=15 if i == 0 else 4)['saved']
    print('saved', saved, '| finish:', post(site, cfg, {'done': True, 'startedAt': started}))


if __name__ == '__main__':
    main()
