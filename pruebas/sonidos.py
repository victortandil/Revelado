# Baja efectos de sonido libres para el editor de video (en GitHub Actions).
# Fuentes autorizadas por el usuario: OpenGameArt (CC0) y Wikimedia Commons.
import os, re, json, time, subprocess, traceback, urllib.parse, zipfile, io
exec(open('pruebas/musica2.py').read().split('\nPLAN = [')[0].replace("OUT = 'salida/musica2'", "OUT = 'salida/sonidos'"))
def conv(raw, ext, name, cat, author, lic, url, maxd=25):
    if COUNT.get(cat, 0) >= CAP.get(cat, 8): return False
    key = slug(name) + slug(author)
    if key in seen: return False
    src = f'/tmp/s_{len(meta)}{ext}'; open(src, 'wb').write(raw); dst = f'{OUT}/{slug(cat)}-{slug(name)}.m4a'
    r = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', src, '-t', str(maxd), '-af', 'silenceremove=start_periods=1:start_threshold=-50dB,loudnorm=I=-16:TP=-1.5', '-vn', '-ac', '2', '-ar', '44100', '-c:a', 'aac', '-b:a', '128k', dst])
    if r.returncode: return False
    d = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', dst], capture_output=True, text=True).stdout.strip() or 0)
    if d < .15: os.remove(dst); return False
    seen.add(key); COUNT[cat] = COUNT.get(cat, 0) + 1
    meta.append({'f': os.path.basename(dst), 'n': name[:40], 'c': cat, 'a': author[:40], 'l': lic, 'u': url, 'd': round(d, 2)})
    json.dump(meta, open(f'{OUT}/lista.json', 'w'), ensure_ascii=False, indent=0); L('  +', cat, '|', name, '|', author, '|', lic, '|', round(d, 1)); return True
CAP = {}
# ---- Wikimedia Commons: búsquedas puntuales (pocas, con pausas para no molestar) ----
def cm(q, cat, cap, maxd=25):
    CAP[cat] = max(CAP.get(cat, 0), cap)
    u = 'https://commons.wikimedia.org/w/api.php?' + urllib.parse.urlencode({'action': 'query', 'generator': 'search', 'gsrsearch': q + ' filetype:audio', 'gsrnamespace': 6, 'gsrlimit': 15, 'prop': 'imageinfo', 'iiprop': 'url|extmetadata|size', 'format': 'json'})
    try: R = js(u).get('query', {}).get('pages', {})
    except Exception as e: L('Commons', q, e); return
    for pg in sorted(R.values(), key=lambda x: x.get('index', 0)):
        if COUNT.get(cat, 0) >= cap: return
        ii = (pg.get('imageinfo') or [{}])[0]; em = ii.get('extmetadata', {})
        lic = em.get('LicenseShortName', {}).get('value', '') + ' ' + em.get('LicenseUrl', {}).get('value', '')
        if not lic_ok(lic) or ii.get('size', 0) > 8e6: continue
        name = re.sub(r'^File:|\.(ogg|oga|mp3|wav|flac|opus|webm)$', '', pg['title'], flags=re.I).replace('_', ' ')
        au = re.sub('<[^>]+>', '', em.get('Artist', {}).get('value', 'Wikimedia Commons')).strip()
        time.sleep(3)
        try: conv(get(ii['url']), os.path.splitext(ii['url'])[1], name, cat, au or 'Wikimedia Commons', lic_name(lic), ii.get('descriptionurl', ''), maxd)
        except Exception as e: L('  Commons archivo', e); time.sleep(20)
# ---- OpenGameArt: paquetes CC0 de efectos ----
def ogapack(page, picks, author):
    try:
        h = get(page).decode('utf-8', 'ignore')
        if 'CC0' not in h: L('no es CC0', page); return
        zips = re.findall(r'href="(https://opengameart\.org/sites/default/files/[^"]+\.zip)"', h)
        if not zips: L('sin zip', page); return
        z = zipfile.ZipFile(io.BytesIO(get(zips[0])))
        names = [n for n in z.namelist() if re.search(r'\.(wav|ogg|mp3)$', n, re.I) and '__MACOSX' not in n]
        L(page, len(names), 'archivos')
        for pat, cat, nm, cap in picks:
            CAP[cat] = max(CAP.get(cat, 0), cap)
            for n in [x for x in names if re.search(pat, x, re.I)][:2]:
                conv(z.read(n), os.path.splitext(n)[1], nm if nm else re.sub(r'[_-]+', ' ', os.path.splitext(os.path.basename(n))[0]), cat, author, 'CC0', page)
    except Exception as e: L('OGA', page, traceback.format_exc()[-300:])

ogapack('https://opengameart.org/content/512-sound-effects-8-bit-style', [
    (r'coin', 'Juego', '', 3), (r'jump', 'Juego', '', 5), (r'power', 'Juego', '', 7), (r'explosion', 'Golpes y explosiones', '', 3), (r'hit', 'Golpes y explosiones', '', 5),
    (r'shoot', 'Juego', '', 9), (r'pickup', 'Juego', '', 11), (r'fanfare|jingle', 'Festejo', '', 3), (r'alarm', 'Alarmas', '', 3)], 'Juhani Junkala')
ogapack('https://opengameart.org/content/interface-sounds', [(r'click', 'Interfaz', '', 3), (r'confirm', 'Interfaz', '', 5), (r'error', 'Interfaz', '', 7), (r'switch', 'Interfaz', '', 8)], 'Kenney')
ogapack('https://opengameart.org/content/impact-sounds', [(r'punch', 'Golpes y explosiones', '', 7), (r'metal', 'Golpes y explosiones', '', 9), (r'wood', 'Golpes y explosiones', '', 10)], 'Kenney')
for q, cat, cap in [('applause', 'Público', 3), ('cheering crowd', 'Público', 5), ('laughter', 'Risas', 3), ('laugh child', 'Risas', 4),
                    ('police siren', 'Sirenas y bocinas', 3), ('ambulance siren', 'Sirenas y bocinas', 4), ('car horn', 'Sirenas y bocinas', 6), ('whistle referee', 'Sirenas y bocinas', 7),
                    ('drum roll', 'Festejo', 5), ('fireworks', 'Festejo', 7), ('church bell', 'Campanas y timbres', 2), ('doorbell', 'Campanas y timbres', 3), ('bicycle bell', 'Campanas y timbres', 4),
                    ('dog barking', 'Animales', 2), ('cat meow', 'Animales', 3), ('rooster', 'Animales', 4), ('cow moo', 'Animales', 5), ('horse neigh', 'Animales', 6), ('birds singing', 'Animales', 7),
                    ('thunder', 'Clima y ambiente', 2), ('rain', 'Clima y ambiente', 3), ('wind', 'Clima y ambiente', 4), ('sea waves', 'Clima y ambiente', 5), ('traffic street', 'Clima y ambiente', 6),
                    ('camera shutter', 'Interfaz', 9), ('heartbeat', 'Suspenso', 2), ('clock ticking', 'Suspenso', 3), ('gunshot', 'Golpes y explosiones', 11), ('glass breaking', 'Golpes y explosiones', 12)]:
    L('==', q, '→', cat)
    try: cm(q, cat, cap)
    except Exception as e: L('ERROR', e)
L('total', len(meta), json.dumps(COUNT, ensure_ascii=False))
open(f'{OUT}/registro.txt', 'w').write('\n'.join(log))
