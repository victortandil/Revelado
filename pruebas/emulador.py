"""Prueba la app real en un emulador, por el protocolo de depuración del WebView."""
import json, os, re, subprocess, sys, time, traceback, urllib.request
import websocket
PKG = 'com.victortandil.revelado'; OUT = 'salida'; os.makedirs(OUT, exist_ok=True); LOG = []
def log(*a): s = ' '.join(map(str, a)); print(s, flush=True); LOG.append(s)
def adb(*a, **k): return subprocess.run(['adb', *a], capture_output=True, timeout=k.get('t', 120)).stdout
def sh(c, **k): return adb('shell', c, **k).decode(errors='replace')
def shot(n): open(f'{OUT}/{n}.png', 'wb').write(adb('exec-out', 'screencap', '-p'))
class Web:
    def __init__(s):
        for i in range(60):
            m = re.findall(r'@(webview_devtools_remote_\d+)', sh('cat /proc/net/unix'))
            if m:
                adb('forward', 'tcp:9222', 'localabstract:' + m[-1])
                try:
                    t = [x for x in json.load(urllib.request.urlopen('http://127.0.0.1:9222/json', timeout=5)) if x['type'] == 'page']
                    if t: s.w = websocket.create_connection(t[0]['webSocketDebuggerUrl'], timeout=600, suppress_origin=True); s.n = 0; return
                except Exception as e: log('espera', e)
            time.sleep(2)
        raise SystemExit('no apareció el WebView')
    def js(s, code):
        s.n += 1; s.w.send(json.dumps(dict(id=s.n, method='Runtime.evaluate', params=dict(expression='(async()=>{' + code + '})()', awaitPromise=True, returnByValue=True))))
        while True:
            r = json.loads(s.w.recv())
            if r.get('id') == s.n:
                q = r['result']
                if 'exceptionDetails' in q: raise RuntimeError(json.dumps(q['exceptionDetails'])[:900])
                return q['result'].get('value')
def nodos():
    x = sh('uiautomator dump /sdcard/u.xml >/dev/null; cat /sdcard/u.xml'); L = []
    for n in re.findall(r'<node [^>]*>', x):
        d = dict(re.findall(r'([\w-]+)="([^"]*)"', n)); b = list(map(int, re.findall(r'\d+', d.get('bounds', ''))))
        if len(b) == 4: d['c'] = ((b[0] + b[2]) // 2, (b[1] + b[3]) // 2); L.append(d)
    return L
def elegir(w):
    """Elige varias fotos con el selector real de Android y arma un collage."""
    w.js('window.__s=__ui.COL.open()'); time.sleep(7); shot('12_selector'); L = nodos(); log('selector', sorted({d.get('package', '') for d in L}))
    F = [d for d in L if re.match(r'(Photo|Foto) ', d.get('content-desc', '')) or re.search(r'icon_thumb|icon_mime_lg|item_root', d.get('resource-id', ''))]
    vistos = []; [vistos.append(d['c']) for d in F if all(abs(d['c'][0] - v[0]) + abs(d['c'][1] - v[1]) > 150 for v in vistos)]; log('fotos a la vista', len(vistos))
    if len(vistos) < 2: log([(d.get('text'), d.get('content-desc'), d.get('resource-id')) for d in L][:60])
    docs = any('documentsui' in d.get('package', '') for d in L)
    for i, (x, y) in enumerate(vistos[:4]): sh(f'input swipe {x} {y} {x} {y} 1200' if docs and i == 0 else f'input tap {x} {y}'); time.sleep(1.5)
    shot('12b_elegidas'); B = [d for d in nodos() if re.match(r'(Add|Select|Open|Done|Agregar|Abrir|Listo)\b', d.get('text', '') or d.get('content-desc', '')) and d.get('text', '') != 'Select all']
    if B: x, y = B[-1]['c']; sh(f'input tap {x} {y}')
    time.sleep(10); n = w.js('return __ui.COL.st?__ui.COL.st.ph.filter(Boolean).length:0'); log('fotos recibidas', n); shot('13_collage')
    if not n: sh('input keyevent 4'); time.sleep(2); w.js('const L=[];for(const c of ["#e55","#5b7","#57d"]){const v=document.createElement("canvas");v.width=900;v.height=600;const x=v.getContext("2d");x.fillStyle=c;x.fillRect(0,0,900,600);L.push(v)}await __ui.COL.test(L)'); time.sleep(2)
    w.js('__ui.COL.st.num=true;__ui.COL.st.ph[0].bn=true;__ui.COL.st.ph[0].cap="Prueba";__ui.COL.st.ratio=210/297;__ui.COL.redraw()'); time.sleep(2); shot('13b_collage_a4')
    w.js('document.querySelector("#cok").click()'); time.sleep(8); log('collage abierto', w.js('return [__E.W,__E.H]')); shot('13c_editor')
    log('collage a PDF', w.js('const n=await import("/js/native.js");const c=await __E.exportCanvas(__E.W,__E.H,false);const b=await n.encode(c,"pdf",.92,"fit");return [b.size,await n.save(b,"collage.pdf","gallery")]'))
    log('errores collage', w.js('return I.all().filter(e=>e.t=="error").map(e=>e.m+" | "+e.x.slice(0,200))'))
    w.js('__back()'); time.sleep(1); w.js('const b=[...document.querySelectorAll("#sheet button")].find(b=>/Salir|Descartar|sin guardar/i.test(b.textContent));b&&b.click()'); time.sleep(1)
    sh(f'am start -a android.intent.action.VIEW -t image/jpeg -d content://media/external/images/media/{FOTO[0]} --grant-read-uri-permission -n {PKG}/.MainActivity'); time.sleep(7); log('vuelve a la foto', w.js('return [__E.W,__E.H]'))
FOTO = []
def preparar():  # instala, abre la app y una foto; devuelve la conexión con la página
    adb('install', '-r', '-g', 'app/build/outputs/apk/debug/app-debug.apk', t=300)
    log(sh('dumpsys webviewupdate | grep -i "current webview"').strip())
    sh('mkdir -p /sdcard/Pictures'); adb('push', 'pruebas/foto.jpg', '/sdcard/Pictures/foto.jpg'); sh('content call --uri content://media --method scan_volume --arg external_primary'); time.sleep(4)
    m = re.search(r'_id=(\d+)', sh('content query --uri content://media/external/images/media --projection _id:_display_name'))
    sh(f'am start -n {PKG}/.MainActivity'); w = Web(); time.sleep(4); shot('1_inicio')
    log('inicio', w.js('return {gl:!!window.__E,ver:Nativo.version(),max:__E&&__E.maxSide,st:getComputedStyle(document.documentElement).getPropertyValue("--st"),ua:navigator.userAgent}'))
    log('media', m and m.group(1)); FOTO.append(m.group(1))
    sh(f'am start -a android.intent.action.VIEW -t image/jpeg -d content://media/external/images/media/{m.group(1)} --grant-read-uri-permission -n {PKG}/.MainActivity'); time.sleep(6); shot('2_abierta')
    log('abierta', w.js('return [__E.W,__E.H]'))
    log('equipo', w.js('return Nativo.device()'))
    w.js('window.I=await import("/js/log.js")')
    try: log('primera vez (lista de recursos)', w.js('await new Promise(r=>setTimeout(r,1500));const c=document.getElementById("pkcard");const t=c?c.innerText.replace(/\\s+/g," ").slice(0,420):null;return t')); shot('1b_primera_vez'); w.js('const c=document.getElementById("pkcard");c&&c.remove()')
    except Exception as e: log('primera vez FALLÓ', str(e)[:300])
    # recursos que la app baja una sola vez: se bajan acá (como haría la persona la primera vez) y se comprueba que la app los sirve
    try: log('recursos', w.js('const P=await import("/js/packs.js");const a=await P.list();const t=performance.now();const v=await P.fetchPack("voz");const i=await P.fetchPack("ia");const r=await fetch("/ai/whisper/whisper-base_timestamped/onnx/encoder_model_quantized.onnx");const b=await r.arrayBuffer();const r2=await fetch("/ai/caras.onnx");return {antes:a.map(p=>p.id+":"+p.ok+":"+Math.round(p.size/1048576)),voz:v,ia:i,s:Math.round((performance.now()-t)/1000),servido:[r.status,b.byteLength,r2.status],despues:(await P.list()).map(p=>p.id+":"+p.ok)}'))
    except Exception as e: log('recursos FALLÓ', str(e)[:500])
    return w
def basico():  # lo que frena la publicación: abrir, herramientas livianas, guardar, compartir, collage y editor de video
    w = preparar()
    try: # música del teléfono: una canción en la carpeta Música de la raíz, listada y escuchada desde la app
        import wave, struct, math
        with wave.open('/tmp/tema.wav', 'wb') as f: f.setnchannels(1); f.setsampwidth(2); f.setframerate(22050); f.writeframes(b''.join(struct.pack('<h', int(9000 * math.sin(i * .12))) for i in range(22050 * 20)))
        sh("mkdir -p '/sdcard/Música/Pruebas'"); adb('push', '/tmp/tema.wav', '/sdcard/Música/Pruebas/Mi tema.wav'); sh('content call --uri content://media --method scan_volume --arg external_primary'); time.sleep(4)
        log('canciones del teléfono', w.js('const N=await import("/js/native.js");const L=[];const e=await new Promise(r=>{setTimeout(()=>r("tiempo"),15000);N.songs((k,v)=>{if(k=="part")L.push(...JSON.parse(v));else r(k+":"+v)})});const q=L.find(x=>/Mi tema/.test(x[5]));if(!q)return {e,n:L.length,L:L.slice(0,5)};const u=N.songURL(q[0]);const b=await N.loadUrl(u);const a=new Audio(u);const d=await new Promise(r=>{a.onloadedmetadata=()=>r(a.duration);a.onerror=()=>r("error "+(a.error&&a.error.message));setTimeout(()=>r("sin datos"),8000)});a.currentTime=12;await new Promise(r=>setTimeout(r,1200));return {e,n:L.length,q,bytes:b.size,dur:d,salto:a.currentTime}'))
    except Exception as e: log('canciones FALLÓ', str(e)[:400])
    w.js('__E.setMask(null);__ui.openTool("curvas")'); time.sleep(4); shot('5_curvas'); w.js('__back()')
    w.js('__ui.openTool("filtro")'); time.sleep(12); shot('6_filtros'); w.js('__back()')
    w.js('__ui.openTool("texto")'); time.sleep(3); shot('6a_texto'); w.js('document.querySelector("[aria-label=Aplicar]").click()'); time.sleep(2); w.js('__back()'); time.sleep(1)
    log('grilla de stickers (ms, visibles)', w.js('const t=performance.now();__ui.openTool("emojis");let n=0;while(performance.now()-t<40000){await new Promise(r=>setTimeout(r,100));n=[...document.querySelectorAll(".st img")].filter(i=>i.complete&&i.naturalWidth).length;if(n>=24)break}return [Math.round(performance.now()-t),n,document.querySelectorAll(".st").length]')); time.sleep(3); shot('6b_stickers'); w.js('document.querySelectorAll(".st")[6].click()'); time.sleep(3); log('capas', w.js('return __E.state.layers.map(l=>l.name)')); w.js('__back()'); time.sleep(1)
    w.js('__ui.openTool("marcos")'); time.sleep(8); w.js('document.querySelector(".th1").click()'); time.sleep(3); shot('6c_marcos'); w.js('document.querySelector("[aria-label=Aplicar]").click()'); time.sleep(4); log('marco', w.js('return [__E.W,__E.H,__E.state.layers.length]')); w.js('__ui.theme("caramelo")'); time.sleep(1); shot('6d_tema'); w.js('__ui.theme("vidrio");await __E.undo();await __E.undo();await __E.undo()')
    for f in ('jpg', 'png', 'webp', 'pdf', 'tiff'):
        log('guardar', f, w.js(f'const n=await import("/js/native.js");const c=await __E.exportCanvas(__E.W,__E.H,!!n.FORMATS.{f}[3]);const b=await n.encode(c,"{f}",.92,"fit");return [b.size,await n.save(b,"prueba.{f}","gallery")]'))
    log(sh('ls -la /sdcard/Pictures/Revelado /sdcard/Download/Revelado'))
    w.js('window.__s=(async()=>{const n=await import("/js/native.js");const c=await __E.exportCanvas(200,200,true);await n.save(await n.encode(c,"jpg",.9),"c.jpg","share")})()'); 
    for i in range(12):
        time.sleep(3); act = sh('dumpsys activity activities | grep -E "ResumedActivity"')
        if re.search('hooser|esolver|ntentresolver', act): break
    log('compartir', act.strip()[:300]); shot('7_compartir'); sh('input keyevent 4'); time.sleep(2)
    w.js('window.Nativo.shareApp("apk");return 1'); act = ''
    for i in range(8):
        time.sleep(3); act = sh('dumpsys activity activities | grep -E "ResumedActivity"')
        if re.search('hooser|esolver|ntentresolver', act): break
    log('compartir app', act.strip()[:200], sh('logcat -d -s Revelado:E | grep -i "compartir app" | tail -2').strip()[:300]); shot('7b_compartir_app'); sh('input keyevent 4'); time.sleep(2)
    log('buscar', w.js('const n=await import("/js/native.js");try{const u=await n.checkUpdate();return u||"al día"}catch(e){return "error "+e}'))
    sh('input keyevent 3'); time.sleep(4); sh(f'am start -n {PKG}/.MainActivity'); time.sleep(3); log('vuelve', w.js('return [__E.W,!!(await (await import("/js/native.js")).kv("get","draft"))]')); shot('8_vuelve')
    w.js('window.__s=__ui.openTool("formas")'); time.sleep(2); w.js('document.querySelectorAll("#panel .sh")[11].click();await new Promise(r=>setTimeout(r,300));[...document.querySelectorAll("#panel .cp")].find(b=>b.textContent=="Relleno").click()'); time.sleep(2); shot('6f_formas'); w.js('document.querySelector("[aria-label=Aplicar]").click()'); time.sleep(2); log('forma', w.js('return [__E.layer.name,!!__E.layer.shp]')); w.js('__back();await __E.undo()')
    elegir(w)
    log('pixelar y sombra', w.js('__ui.openTool("pixelar");await new Promise(r=>setTimeout(r,300));const ok=!!__ui.tool;__back();return [ok, !!__E.shPasses]'))
    log('video', w.js('if(typeof VideoEncoder==="undefined")return "sin VideoEncoder";const o=[];for(const c of ["avc1.640028","avc1.42e028","vp09.00.10.08"]){try{o.push(c+":"+(await VideoEncoder.isConfigSupported({codec:c,width:1920,height:1080,bitrate:8e6,framerate:30})).supported)}catch(e){o.push(c+":error")}}return o.join(" ")'))
    log('stickers whatsapp', w.js('const n=await import("/js/native.js");const o=[];for(let i=0;i<3;i++){const c=document.createElement("canvas");c.width=c.height=512;const g=c.getContext("2d");g.fillStyle=["#f00","#0f0","#00f"][i];g.beginPath();g.arc(256,256,200,0,7);g.fill();const b=await new Promise(r=>c.toBlob(r,"image/webp",.9));o.push(await n.waAdd(b,"😀"))}const P=n.waPacks();return [o.map(x=>x.count),P.map(p=>p.stickers.length),n.waApp()]'))
    try: log('proveedor de stickers', sh(f'content query --uri content://{PKG}.stickers/metadata')[:600])
    except Exception as e: log('proveedor de stickers (sin permiso desde adb, esperable)', str(e)[:200])
    log('nube sin cuenta (tiene que pedir la cuenta)', w.js('const n=await import("/js/native.js");try{await n.net("POST","https://api.cloudflare.com/client/v4/accounts/{CUENTA}/ai/run/@cf/black-forest-labs/flux-2-klein-4b",{body:"x"});return "no frenó"}catch(e){return e.message}'))
    log('red no permitida (tiene que frenar)', w.js('const n=await import("/js/native.js");try{await n.net("GET","https://example.com/");return "no frenó"}catch(e){return e.message}'))
    try:
        log('horde modelos', w.js('const x=await import("/js/nube.js");const t=performance.now();const m=await x.hordeModel(/inpaint/i);return [m,Math.round(performance.now()-t)]'))
    except Exception as e: log('horde: sin respuesta (red de voluntarios, no es falla de la app)', str(e)[:400])
    w.js('__ui.openTool("perspectiva")'); time.sleep(2); w.js('[...document.querySelectorAll("#panel .cp")].find(b=>b.textContent=="Pared izquierda").click()'); time.sleep(2); shot('6i_perspectiva'); w.js('document.querySelector("[aria-label=Aplicar]").click()'); time.sleep(3); log('perspectiva', w.js('const r=[__E.W,__E.H,__E.state.label];await __E.undo();return r'))
    # ---- editor de video: el video llega por Compartir, como desde la galería ----
    try:
        adb('push', 'pruebas/video.mp4', '/sdcard/Movies/prueba.mp4'); sh('content call --uri content://media --method scan_volume --arg external_primary'); time.sleep(5)
        kv = [re.search(r'_id=(\d+)', l).group(1) for l in sh('content query --uri content://media/external/video/media --projection _id:_display_name').splitlines() if 'prueba.mp4' in l][0]
        sh(f'am start -a android.intent.action.SEND -t video/mp4 -d content://media/external/video/media/{kv} --eu android.intent.extra.STREAM content://media/external/video/media/{kv} --grant-read-uri-permission -n {PKG}/.MainActivity'); time.sleep(14)
        log('video abierto', w.js('const V=__VID;return [V.shown,V.P&&V.P.clips.length,V.P&&V.P.clips[0].src.meta.video.codec,V.P&&V.P.clips[0].src.meta.video.rot,document.querySelector("#vtime").textContent]')); shot('14_video')
        log('cuadro como foto', w.js('const x=await __VID.frameCanvas({});return [x.width,x.height]'))
        log('voz en off', w.js('const n=await import("/js/native.js");if(!n.hasTTS)return "sin voz";const v=await n.ttsVoices();const u=await n.ttsSay("Hola, esto es una prueba","",1,1);if(!u)return ["voces",v.length,"sin archivo"];const r=await fetch(u);return ["voces",v.length,(await r.arrayBuffer()).byteLength]'))
        log('plantilla', w.js('const {TPL}=await import("/js/vtpl.js"),L=[];for(const c of ["#c55","#5c5","#55c"]){const x=document.createElement("canvas");x.width=800;x.height=600;const g=x.getContext("2d");g.fillStyle=c;g.fillRect(0,0,800,600);L.push(await new Promise(r=>x.toBlob(r,"image/jpeg")))}await __VID.useTpl(TPL[1],L);const P=__VID.P;return [P.clips.length,P.music&&P.music.name,P.layers.length,document.querySelector("#vtime").textContent]')); shot('14c_plantilla')
        # el decodificador H.264 del emulador cierra el emulador entero; con la plantilla (fotos) se prueba grabar, mezclar música y armar el MP4
        # grabar video se prueba en el teléfono: en el emulador de GitHub el codificador cierra el emulador entero
#        log('plantilla grabada', w.js('const V=__VID,P=V.P;P.layers.push({k:"text",id:99,s:"Hola",t0:.2,t1:2,st:"redes",x:.5,y:.5,size:.08,ai:"pop",ao:"fade",lp:""});const t=performance.now(),b=await V.encode("360");const {readMp4,blobReader}=await import("/js/vmp4.js"),m=await readMp4(blobReader(b),b.size);return [b.size,m.video&&m.video.codec,m.audio&&m.audio.codec,+m.dur.toFixed(1),Math.round(performance.now()-t)]'))
        # desde la 1.20.1 el emulador de GitHub se cierra entero (no la app) al mostrar la transición de la plantilla; en la compu y en el teléfono anda. Se saltea para no frenar las pruebas que siguen
#        w.js('await __VID.seek(1.2)'); time.sleep(2); shot('14b_video_transicion')
        log('plantilla: sigue')
        w.js('__VID.hide()')
    except Exception as e: log('video: falló', str(e)[:500])
    log('registro IA', w.js('return I.all().filter(e=>/IA|nativo/.test(e.m)).map(e=>e.t+" "+e.m+(e.n?" x"+e.n:""))')); log('errores', w.js('return I.all().filter(e=>e.t=="error").map(e=>e.m+" | "+e.x.slice(0,200))'))
    w.js('__back();await new Promise(r=>setTimeout(r,500));const b=[...document.querySelectorAll("#sheet button")].find(b=>/sin guardar/.test(b.textContent));if(b)b.click()'); time.sleep(1); w.js('__ui.openTool("texto");await new Promise(r=>setTimeout(r,1500));[...document.querySelectorAll(".tabs button")].find(b=>b.textContent=="Fondo").click();[...document.querySelectorAll(".tb button")].find(b=>b.textContent=="Redondeado").click()'); time.sleep(3); shot('6e_fondo'); w.js('__back()')
def ia():  # IA pesada: informativa, corre después de publicar (el emulador de GitHub se queda sin memoria y se cierra entero)
    w = preparar()
    log('varita', w.js('const t=performance.now();const m=await __E.wand([[__E.W*.52,__E.H*.52,1]]);__E.setMask(m);await new Promise(r=>setTimeout(r,500));return Math.round(performance.now()-t)')); shot('3_varita')
    log('eliminar', w.js('const t=performance.now();const ok=await __E.inpaint(__E.state.mask.tex);return [ok,Math.round(performance.now()-t)]')); time.sleep(1); shot('4_eliminado')
    log('sujeto', w.js('await __E.undo();const t=performance.now();const m=await __E.subject();return [!!m,Math.round(performance.now()-t)]'))
    log('persona (ms, encontrada)', w.js('const t=performance.now();const a=__E.aiImage(1024);const {ai}=await import("/js/ai.js");const q=await ai("subject",{px:a.px,w:a.w,h:a.h});return [Math.round(performance.now()-t),!!q.person,!q.none]')); w.js('__E.setMask(await __E.subject())'); time.sleep(2); shot('6l_sujeto'); w.js('await __E.hairMask()'); time.sleep(2); shot('6m_afinada'); w.js('await __E.undo();await __E.undo()')
    log('quitar fondo', w.js('const t=performance.now();__ui.openTool("fondo");while(!(__E.op&&__E.op.kind=="cutout")){if(performance.now()-t>120000)throw new Error("no terminó");await new Promise(r=>setTimeout(r,200))}return Math.round(performance.now()-t)')); time.sleep(3); shot('6n_fondo')
    x, y = w.js('const q=__E.d2s(__E.W*.5,__E.H*.5),d=devicePixelRatio;[...document.querySelectorAll("#panel .sg button")].find(b=>b.textContent=="Restar").click();return [q[0]*d,q[1]*d]'); sh(f'input swipe {int(x)-120} {int(y)} {int(x)+120} {int(y)} 700'); time.sleep(3); shot('6o_restado'); w.js('document.querySelector("[aria-label=Aplicar]").click()'); time.sleep(4); log('fondo aplicado', w.js('const r=[__E.state.label,!!__E.op];await __E.undo();return r'))
    w.js('__ui.openTool("mobjeto")'); time.sleep(2); P = w.js('const q=__E.d2s(__E.W*.52,__E.H*.52),d=devicePixelRatio;return [q[0]*d,q[1]*d]'); sh(f'input tap {int(P[0])} {int(P[1])}')
    log('varita con el dedo', w.js('const t=performance.now();while(!__E.pendMask){if(performance.now()-t>90000)throw new Error("no terminó");await new Promise(r=>setTimeout(r,200))}return Math.round(performance.now()-t)')); time.sleep(6); shot('6p_punto')
    log('expandir 40 px', w.js('const t=performance.now(),q=__E.growTex(__E.pendMask,40,0);__E.gl.read(q);__E.gl.rel(q);return Math.round(performance.now()-t)')); w.js('document.querySelector("#bundo").click()'); time.sleep(2); log('punto deshecho', w.js('return [!__E.pendMask,__ui.tool.id]')); shot('6q_sin_punto'); w.js('__ui.closeTool()')
    log('caras', w.js('const a=__E.layerPx(1024),{ai}=await import("/js/ai.js"),t=performance.now(),r=await ai("faces",a);return [Math.round(performance.now()-t),r.faces.length]')); w.js('__ui.openTool("ojos")'); time.sleep(6); shot('6r_ojos'); w.js('__ui.closeTool()')
    log('revivir', w.js('const t=performance.now();__ui.openTool("revivir");while(!(__E.op&&__E.op.kind=="revive"&&__E.op.p.b)){if(performance.now()-t>240000)throw new Error("no terminó");await new Promise(r=>setTimeout(r,200))}return Math.round(performance.now()-t)')); time.sleep(3); shot('6s_revivir'); w.js('document.querySelector("[aria-label=Aplicar]").click()'); time.sleep(4); log('revivida', w.js('const r=__E.state.label;await __E.undo();return r'))
    for t, k in [('retrato', 'retrato'), ('limpiar', 'blendtex')]:
        log(t, w.js('const t=performance.now();__ui.openTool("%s");while(!(__E.op&&__E.op.kind=="%s")){if(performance.now()-t>420000)throw new Error("no terminó");await new Promise(r=>setTimeout(r,300))}return Math.round(performance.now()-t)' % (t, k))); time.sleep(2); shot('6t_' + t); w.js('__ui.closeTool()')
    log('ampliar', w.js('const t=performance.now(),a=__E.layerPx(400),{ai}=await import("/js/ai.js"),r=await ai("upscale",a);return [Math.round(performance.now()-t),r.w,r.h]'))
    log('cambiar cara', w.js('const {ai}=await import("/js/ai.js"),t=performance.now(),a=__E.layerPx(1000),r=await ai("faces",a),m=await ai("mesh",{...a,faces:r.faces});if(!m.meshes.length)return "sin caras";const s=await ai("swap",{T:{px:a.px,w:a.w,h:a.h},pairs:[{tp:m.meshes[0],D:{px:a.px,w:a.w,h:a.h},dp:m.meshes[m.meshes.length-1]}],o:{color:.75,feather:.4,grow:0}});let n=0;for(let i=3;i<s.px.length;i+=4)if(s.px[i]>128)n++;return [Math.round(performance.now()-t),m.meshes.length,n]'))
    log('textos', w.js('const {ai}=await import("/js/ai.js"),t=performance.now(),a=__E.layerPx(1280),r=await ai("textos",a);return [Math.round(performance.now()-t),r.boxes.length]'))
    log('anime', w.js('const {ai}=await import("/js/ai.js"),t=performance.now(),a=__E.layerPx(1280),r=await ai("anime",{...a,style:"clasico"});let d=0;for(let i=0;i<Math.min(r.px.length,a.px.length);i+=97)d+=Math.abs(r.px[i]-a.px[i]);return [Math.round(performance.now()-t),r.w,r.h,Math.round(d/(r.px.length/97))]'))
    log('retrato ia', w.js('const {ai}=await import("/js/ai.js"),t=performance.now(),a=__E.layerPx(1024),r=await ai("portrait",{...a,style:"caricatura"});return [Math.round(performance.now()-t),r.w,r.h]'))
    log('boceto ia', w.js('const {ai}=await import("/js/ai.js"),t=performance.now(),a=__E.layerPx(1024),r=await ai("style2",{...a,style:"boceto-lineas"}),q=await ai("style2",{...a,style:"pint-caramelo"});return [Math.round(performance.now()-t),r.w,r.h,q.w]'))
    log('arreglar caras (modelo partido, puntos simulados)', w.js('const {ai}=await import("/js/ai.js"),t=performance.now(),a=__E.layerPx(800),P=[];for(let i=0;i<468;i++)P.push([a.w*.5,a.h*.45]);const s=a.w*.12,set=(I,x,y)=>I.forEach(i=>P[i]=[a.w*.5+x*s,a.h*.45+y*s]);set([33,133,130,243,159,145,468],-1,0);set([362,263,359,463,386,374,473],1,0);set([1,4],0,.8);set([61,78],-.8,1.6);set([291,308],.8,1.6);const o=await ai("restore",{px:a.px,w:a.w,h:a.h,faces:[P]});let n=0;for(let i=3;i<o.px.length;i+=4)if(o.px[i]>128)n++;return [Math.round(performance.now()-t),o.w,o.h,n]'))
    w.js('__E.setMask(await __E.wand([[__E.W*.52,__E.H*.52,1]]))'); time.sleep(3); log('línea en la pantalla principal (0 = oculta)', w.js('return __E.showMask')); shot('6j_mascara'); w.js('document.querySelector("[aria-label=\\"Invertir máscara\\"]").click()'); time.sleep(1); shot('6k_invertida'); w.js('await __E.undo();await __E.undo()')
    from PIL import Image
    Image.open('pruebas/foto.jpg').resize((4000, 3000)).save('/tmp/grande.jpg', quality=92); adb('push', '/tmp/grande.jpg', '/sdcard/Pictures/grande.jpg'); sh('content call --uri content://media --method scan_volume --arg external_primary'); time.sleep(5)
    k = [re.search(r'_id=(\d+)', l).group(1) for l in sh('content query --uri content://media/external/images/media --projection _id:_display_name').splitlines() if 'grande.jpg' in l][0]
    sh(f'am start -a android.intent.action.VIEW -t image/jpeg -d content://media/external/images/media/{k} --grant-read-uri-permission -n {PKG}/.MainActivity'); time.sleep(12)
    log('12 megapíxeles', w.js('return [__E.W,__E.H]')); log('varita 12 MP', w.js('const m=await __E.wand([[__E.W*.52,__E.H*.52,1]]);__E.setMask(m);const ok=await __E.inpaint(__E.state.mask.tex);return ok')); time.sleep(2); shot('8b_12mp')
    log('guardar 12 MP', w.js('const n=await import("/js/native.js");const c=await __E.exportCanvas(__E.W,__E.H,true);const b=await n.encode(c,"jpg",.92);return [b.size,await n.save(b,"grande.jpg","gallery")]'))
    log('subtítulos (modelo)', w.js('const t=performance.now(),a=new Float32Array(16000*3);for(let i=0;i<a.length;i++)a[i]=Math.sin(i*.05)*.05;const w=new Worker("/js/vsub.js",{type:"module"});const r=await new Promise((ok,no)=>{w.onmessage=e=>{if(!e.data.step)ok(e.data)};w.onerror=e=>no(new Error(e.message||"worker"));w.postMessage({audio:a,lang:"spanish"});setTimeout(()=>no(new Error("tardó")),400000)});w.terminate();return [r.ok,r.error||"",(r.text||"").slice(0,60),Math.round(performance.now()-t)]'))
    log('descarga del modelo', w.js('const n=await import("/js/native.js");let u=0;const e=await n.getModel(v=>u=v);return [e||"bien",u,n.hasModel()]'))
    try: log('máxima calidad', w.js('await __E.undo();await __E.undo();const m=await __E.wand([[__E.W*.52,__E.H*.52,1]]);const t=performance.now();const ok=await __E.inpaint(m,{best:true});return [ok,Math.round(performance.now()-t)]')); time.sleep(2); shot('8c_maxima')
    except Exception as e: log('máxima calidad: no pudo en el emulador', str(e)[:300])
def app(): basico(); ia()  # todo junto, para correrlo a mano
def hdr():  # video HEVC HDR de 10 bits: el WebView no lo abre y el teléfono lo convierte a H.264
    adb('install', '-r', '-g', 'app/build/outputs/apk/debug/app-debug.apk', t=300)
    adb('push', 'pruebas/hdr.mp4', '/sdcard/Movies/hdr.mp4'); sh('content call --uri content://media --method scan_volume --arg external_primary'); time.sleep(5)
    kv = [re.search(r'_id=(\d+)', l).group(1) for l in sh('content query --uri content://media/external/video/media --projection _id:_display_name').splitlines() if 'hdr.mp4' in l][0]
    sh(f'am start -a android.intent.action.SEND -t video/mp4 -d content://media/external/video/media/{kv} --eu android.intent.extra.STREAM content://media/external/video/media/{kv} --grant-read-uri-permission -n {PKG}/.MainActivity')
    w = Web(); w.js('window.I=await import("/js/log.js")'); time.sleep(40)
    log('video HDR', w.js('const V=__VID;return [V.shown,V.P&&V.P.clips.length,V.P&&V.P.clips[0]&&V.P.clips[0].src.meta.video.codec,document.querySelector("#vtime").textContent]')); shot('15_hdr')
    log('lecturas', w.js('const u=window.__lastVid;if(!u)return "sin url";const out=[];for(const [a,z] of [[0,16],[4,12],[24,40],[1000,1016],[200000,200016]]){for(const mode of ["r","range"]){try{const r=mode=="r"?await fetch(u+"?r="+a+"-"+(z-1)):await fetch(u,{headers:{Range:"bytes="+a+"-"+(z-1)}});const b=new Uint8Array(await r.arrayBuffer());out.push([mode,a,r.status,r.headers.get("content-range"),b.length,[...b.slice(0,8)].map(v=>v.toString(16).padStart(2,"0")).join("")])}catch(e){out.push([mode,a,"error "+e.message])}}}let all=new Uint8Array(0),r2={status:"?"};try{r2=await fetch(u+"?vid");all=new Uint8Array(await r2.arrayBuffer())}catch(e){out.push(["vid error",e.message])}out.push(["full",r2.status,all.length,[...all.slice(4,12)].map(v=>v.toString(16).padStart(2,"0")).join(""),[...all.slice(1000,1008)].map(v=>v.toString(16).padStart(2,"0")).join("")]);return out'))
    log('errores', w.js('return I.all().filter(e=>e.t=="error"||/video/.test(e.m)).map(e=>e.m+" | "+(e.x||"").slice(0,200)).slice(-8)'))
def actualizar():
    adb('uninstall', PKG); print(adb('install', '-g', 'app/build/outputs/apk/debug/app-debug.apk', t=300)); sh(f'appops set {PKG} REQUEST_INSTALL_PACKAGES allow'); log('antes', sh(f'dumpsys package {PKG} | grep versionName').strip())
    sh(f'am start -n {PKG}/.MainActivity'); w = Web(); time.sleep(10)
    for i in range(12): # la API de GitHub a veces tarda en mostrar la versión recién publicada o limita los pedidos desde Actions
        if w.js('return !!document.querySelector("#upd .bt")'): break
        log('sin aviso todavía', w.js('const n=await import("/js/native.js");try{const u=await n.checkUpdate();return u?u.v:"no ve versión nueva"}catch(e){return "error "+e.message}')); time.sleep(15); w.js('location.reload()'); time.sleep(8)
    shot('9_aviso'); log('aviso', w.js('return document.querySelector("#upd").innerText'))
    w.js('document.querySelector("#upd .bt").click()')
    for i in range(60):
        time.sleep(3); x = sh('uiautomator dump /sdcard/u.xml >/dev/null; cat /sdcard/u.xml'); m = re.search(r'text="(?:Update|Actualizar|Install|Instalar)"[^>]*package="[^"]*packageinstaller[^"]*"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', x)
        if m: shot('10_confirmar'); a = list(map(int, m.groups())); sh(f'input tap {(a[0]+a[2])//2} {(a[1]+a[3])//2}'); log('confirmado')
        v = sh(f'dumpsys package {PKG} | grep versionName').strip()
        if '0.0.1' not in v and v: break
    log('después', v); shot('11_final')
    if '0.0.1' in v or not v: raise SystemExit('no se actualizó')
# los Servicios de Google se actualizan al primer arranque y cierran las apps que usan su proveedor de fuentes
sh('settings put global hide_error_dialogs 1; settings put global heads_up_notifications_enabled 0'); sh('pm disable-user --user 0 com.google.android.gms'); time.sleep(25)
rc = 0
try: globals()[sys.argv[1]]()
except BaseException as e: rc = 1; log('FALLÓ', traceback.format_exc()); log('emulador vivo' if b'device' in adb('get-state') else 'SE CERRÓ EL EMULADOR (no la app)'); shot('falla')
open(f'{OUT}/{sys.argv[1]}.txt', 'w').write('\n'.join(LOG)); open(f'{OUT}/{sys.argv[1]}_logcat.txt', 'w').write('\n'.join(l for l in adb('logcat', '-d').decode(errors='replace').splitlines() if re.search(r'Revelado|AndroidRuntime|chromium|PackageInst|DEBUG|libc |lowmemory|Killing|has died|Fatal|crash|lmkd|cr_', l))[-150000:])
sys.exit(rc)
