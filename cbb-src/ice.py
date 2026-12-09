# Generates the "Ice Cold" light theme as a scoped override of the dark stylesheet.
# Every rule that sets a color gets a body.ice twin with the colors remapped.
import re, colorsys, sys

KEEP_DARK = ['.fp', '.toast', '.wboard', '.ws', '.wsc', '.wmid', '.wclk', '.wdd', '.wn', '.scorebug', '.sb-', '.cere', '.gfx', '.ovl', '.court', '.teamband', '.tb-',
             '.hx', '.sel-hero', '.hero', '.busy', '.champ', '.cele', '.storm', '.confetti', '.film', '.poster', '.credits', '.cr-roll', '.epi-top',
             '.moresheet', '.ms-', '.fab', '.lg-', '.mag', '.cover', '.tkr', '.ticker', '.tk-', '.crowd', '.cr-', '.hat', '.dn', '.ring', '.band', '.phead',
             '.selshow', '.sel-', '.wpbar', '.wpc', '.livefeed', '.bn', '.bench', '.halftime', '.ht-', '.props', '.pp-', '.pr-', '.momo', '.mbar', '.booth',
             '.huddle', '.hd-', '.townsvg', '.cere-',  '.gd-', '.gameday', '.hub-head', '#busy', '.gh-lvl', '.logo', '.badge', '.yb', '.mt', '.nets']

def parse_color(tok):
    tok = tok.strip()
    m = re.fullmatch(r'#([0-9a-fA-F]{3,8})', tok)
    if m:
        h = m.group(1)
        if len(h) in (3, 4): h = ''.join(c*2 for c in h)
        r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
        a = int(h[6:8], 16)/255 if len(h) == 8 else 1
        return r, g, b, a
    m = re.fullmatch(r'rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+%?)\s*)?\)', tok)
    if m:
        a = m.group(4)
        a = 1 if a is None else (float(a[:-1])/100 if a.endswith('%') else float(a))
        return float(m.group(1)), float(m.group(2)), float(m.group(3)), a
    return None

def lum(r, g, b):
    f = lambda v: (v/255/12.92) if v/255 <= .03928 else ((v/255+.055)/1.055)**2.4
    return .2126*f(r)+.7152*f(g)+.0722*f(b)

def hls(r, g, b):
    return colorsys.rgb_to_hls(r/255, g/255, b/255)

def rgba(r, g, b, a):
    a = round(max(0, min(1, a)), 3)
    return f'rgba({int(r)},{int(g)},{int(b)},{a})' if a < 1 else '#%02x%02x%02x' % (int(r), int(g), int(b))

def from_hls(h, l, s, a=1):
    r, g, b = colorsys.hls_to_rgb(h, l, s)
    return rgba(r*255, g*255, b*255, a)

def is_accent(h, s):  # gold/amber or cyan/blue neon: these become the team color
    deg = h*360
    return s > .45 and ((30 <= deg <= 58) or (185 <= deg <= 225))

INK = (13, 34, 54)

def map_color(c, kind):
    r, g, b, a = c
    h, l, s = hls(r, g, b)
    L = lum(r, g, b)
    if kind == 'text':
        if L <= .3: return None
        if is_accent(h, s): return 'var(--ta-d)'
        if s > .35 and L < .9: return from_hls(h, .32, min(1, s), a)
        if L > .75: return rgba(*INK, a)
        if L > .45: return rgba(61, 86, 110, a)
        return rgba(93, 120, 145, a)
    if kind == 'bg':
        if r == 255 and g == 255 and b == 255: return rgba(*INK, a*.55)
        if r == 0 and g == 0 and b == 0: return rgba(*INK, a*.12)
        if L < .2:
            if s > .35 and l > .06: return from_hls(h, .955, min(1, s*.8), max(a, .9))
            return rgba(255, 255, 255, max(a, .86) if a > .3 else a*1.4)
        if is_accent(h, s) and a >= .6: return 'var(--ta)'
        if is_accent(h, s): return f'color-mix(in srgb,var(--ta) {int(a*100)}%,transparent)'
        return None
    if kind == 'border':
        if r == 255 and g == 255 and b == 255: return rgba(*INK, min(.25, a*.9+.04))
        if L < .2: return rgba(190, 212, 230, max(a, .9))
        if is_accent(h, s): return f'color-mix(in srgb,var(--ta) {int(min(1,a)*100)}%,transparent)'
        return None
    if kind == 'shadow':
        if L < .2: return rgba(16, 42, 67, a*.35)
        if is_accent(h, s): return f'color-mix(in srgb,var(--ta) {int(a*45)}%,transparent)'
        if r == 255 and g == 255 and b == 255: return rgba(255, 255, 255, a)
        return rgba(r, g, b, a*.4)
    return None

COLOR_RE = re.compile(r'#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)')

def kind_of(prop):
    p = prop.strip().lower()
    if p in ('color', 'fill', 'caret-color', '-webkit-text-fill-color'): return 'text'
    if p.startswith('background'): return 'bg'
    if p.startswith('border') or p.startswith('outline'): return 'border'
    if p in ('box-shadow', 'text-shadow', 'filter'): return 'shadow'
    if p == 'stroke': return 'border'
    return None

def remap_value(val, kind):
    changed = False
    def sub(m):
        nonlocal changed
        c = parse_color(m.group(0))
        if not c: return m.group(0)
        out = map_color(c, kind)
        if out is None: return m.group(0)
        changed = True
        return out
    nv = COLOR_RE.sub(sub, val)
    return nv, changed

def split_rules(css):
    """Yield (prelude_stack, selector, body) for each style rule, handling @media nesting."""
    i, n, stack, out = 0, len(css), [], []
    buf = ''
    while i < n:
        ch = css[i]
        if css.startswith('/*', i):
            j = css.find('*/', i+2); i = n if j < 0 else j+2; continue
        if ch == '{':
            pre = buf.strip(); buf = ''
            if pre.startswith('@media') or pre.startswith('@supports'):
                stack.append(pre); i += 1; continue
            depth, j = 1, i+1
            while j < n and depth:
                if css[j] == '{': depth += 1
                elif css[j] == '}': depth -= 1
                j += 1
            body = css[i+1:j-1]
            if not pre.startswith('@'): out.append((list(stack), pre, body))
            i = j; continue
        if ch == '}':
            if stack: stack.pop()
            buf = ''; i += 1; continue
        buf += ch; i += 1
    return out

def scope(sel):
    parts = []
    for s in sel.split(','):
        s = s.strip()
        if not s: continue
        if s.startswith(':root'): s = s.replace(':root', '', 1).strip()
        if s.startswith('body.tt'): s = s.replace('body.tt', '', 1).strip()
        elif s.startswith('body'): s = s[4:].strip()
        if s.startswith('html'): continue
        parts.append(('body.ice ' + s).strip())
    return ','.join(parts)

def main(src, dst):
    page = open(src).read()
    css = page[page.index('<style>')+7:page.rindex('</style>')]
    rules = split_rules(css)
    out = []
    for stack, sel, body in rules:
        if any(k in sel for k in KEEP_DARK): continue
        if '@keyframes' in sel: continue
        decls = []
        for d in body.split(';'):
            if ':' not in d: continue
            prop, val = d.split(':', 1)
            k = kind_of(prop)
            if not k: continue
            nv, ch = remap_value(val, k)
            if prop.strip() == 'text-shadow' and not ch: continue
            if ch: decls.append(f'{prop.strip()}:{nv.strip()}')
        if not decls: continue
        sc = scope(sel)
        if not sc: continue
        rule = sc + '{' + ';'.join(decls) + '}'
        for pre in reversed(stack): rule = pre + '{' + rule + '}'
        out.append(rule)
    open(dst, 'w').write('\n'.join(out))
    print('ice rules', len(out))

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
