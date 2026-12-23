# Segunda tanda de efectos: sirenas, aplausos y risas (los que Wikimedia cortó por pedir muy seguido).
# Fuentes autorizadas: Wikimedia Commons y OpenGameArt. Despacio: una descarga cada 12 s y espera larga si el sitio pide calma.
import os, re, json, time, urllib.parse, traceback
src = open('pruebas/sonidos.py').read().replace("OUT = 'salida/musica2'", "OUT = 'salida/sonidos2'")
exec(src.split('\nogapack(')[0].replace("'salida/sonidos'", "'salida/sonidos2'"))
_get = get
def get(u, tries=4):  # noqa: F811  (más paciente con Wikimedia)
    for i in range(tries):
        try: return _get(u, 1)
        except Exception as e:
            if '429' in str(e) and i < tries - 1: L('  429: espero', 60 * (i + 1), 's'); time.sleep(60 * (i + 1)); continue
            raise
def cm2(q, cat, cap, maxd=20):
    CAP[cat] = max(CAP.get(cat, 0), cap)
    u = 'https://commons.wikimedia.org/w/api.php?' + urllib.parse.urlencode({'action': 'query', 'generator': 'search', 'gsrsearch': q + ' filetype:audio', 'gsrnamespace': 6, 'gsrlimit': 12, 'prop': 'imageinfo', 'iiprop': 'url|extmetadata|size', 'format': 'json'})
    try: R = json.loads(get(u).decode())['query']['pages']
    except Exception as e: L('Commons', q, e); return
    for pg in sorted(R.values(), key=lambda x: x.get('index', 0)):
        if COUNT.get(cat, 0) >= cap: return
        ii = (pg.get('imageinfo') or [{}])[0]; em = ii.get('extmetadata', {})
        lic = em.get('LicenseShortName', {}).get('value', '') + ' ' + em.get('LicenseUrl', {}).get('value', '')
        if not lic_ok(lic) or ii.get('size', 0) > 6e6: continue
        name = re.sub(r'^File:|\.(ogg|oga|mp3|wav|flac|opus|webm)$', '', pg['title'], flags=re.I).replace('_', ' ')
        au = re.sub('<[^>]+>', '', em.get('Artist', {}).get('value', 'Wikimedia Commons')).strip()
        time.sleep(12)
        try: conv(get(ii['url']), os.path.splitext(ii['url'])[1], name, cat, au or 'Wikimedia Commons', lic_name(lic), ii.get('descriptionurl', ''), maxd)
        except Exception as e: L('  archivo', e)
def oga_sfx(keys, cat, cap):
    CAP[cat] = max(CAP.get(cat, 0), cap)
    q = 'https://opengameart.org/art-search-advanced?' + urllib.parse.urlencode({'keys': keys, 'field_art_type_tid[]': 13, 'field_art_licenses_tid[]': 4, 'sort_by': 'count', 'sort_order': 'DESC', 'items_per_page': 24})
    try: h = get(q).decode('utf-8', 'ignore')
    except Exception as e: L('OGA', keys, e); return
    nodes = []
    for m in re.findall(r'href="(/content/[^"#?]+)"', h):
        if m not in nodes and '/content/faq' not in m: nodes.append(m)
    for n in nodes[:12]:
        if COUNT.get(cat, 0) >= cap: return
        try:
            p = get('https://opengameart.org' + n).decode('utf-8', 'ignore')
            if 'CC0' not in p: continue
            t = re.search(r'property="dc:title"[^>]*>\s*<h2>([^<]+)', p); title = H.unescape(t.group(1)).strip() if t else n
            if not re.search(keys.split()[0][:5], title + n, re.I): continue
            au = re.search(r'href="/users/[^"]+"[^>]*>([^<]+)</a>', p); author = H.unescape(au.group(1)).strip() if au else 'OpenGameArt'
            fs = re.findall(r'href="(https://opengameart\.org/sites/default/files/[^"]+\.(?:ogg|mp3|wav|flac))"', p)
            for f in fs[:2]: conv(get(f), os.path.splitext(f)[1], title, cat, author, 'CC0', 'https://opengameart.org' + n)
        except Exception as e: L('OGA', n, e)
for fn, q, cat, cap in [(cm2, 'police siren', 'Sirenas y bocinas', 3), (cm2, 'siren', 'Sirenas y bocinas', 5), (oga_sfx, 'siren', 'Sirenas y bocinas', 7), (cm2, 'ambulance', 'Sirenas y bocinas', 8), (cm2, 'car horn', 'Sirenas y bocinas', 10),
                        (cm2, 'applause', 'Público', 3), (oga_sfx, 'applause', 'Público', 5), (cm2, 'cheering', 'Público', 6), (oga_sfx, 'crowd cheer', 'Público', 8),
                        (cm2, 'laughter', 'Risas', 3), (cm2, 'laughing', 'Risas', 5), (oga_sfx, 'laugh', 'Risas', 8)]:
    L('==', q, '→', cat)
    try: fn(q, cat, cap)
    except Exception: L('ERROR', traceback.format_exc()[-300:])
L('total', len(meta), json.dumps(COUNT, ensure_ascii=False))
open(f'{OUT}/registro.txt', 'w').write('\n'.join(log))
