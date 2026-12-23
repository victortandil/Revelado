# Revelado

Editor de fotos para Android, con temas, stickers, marcos y texto. Todo se procesa en el teléfono: las fotos no se suben a ningún servidor.

**[Descargar el APK](https://github.com/victortandil/revelado/releases/latest)** (Android 10 o posterior). La app avisa cuando hay una versión nueva y la instala desde ahí.

## Publicar una versión

1. Subir `name` y `code` en `version.properties` y escribir `NOVEDADES.md`.
2. Hacer push a `main`. GitHub Actions compila, prueba en un emulador y publica el APK.

La firma sale de dos secretos del repositorio: `ANDROID_KEYSTORE_BASE64` y `ANDROID_KEYSTORE_PASSWORD`. Sin ellos se compila y se prueba, pero no se publica. **Si se pierde la clave, los teléfonos no podrán actualizar la app sin desinstalarla.**

## Estructura

- `app/src/main/assets/www`: el editor (WebGL2, sin dependencias de compilación)
- `app/src/main/java`: galería, guardado, compartir y actualización
- `pruebas`: prueba automática en emulador; los resultados quedan en la rama `capturas`

## Componentes de terceros

| Componente | Uso | Licencia |
|---|---|---|
| ONNX Runtime (Android y Web) | ejecutar los modelos | MIT |
| miniSAM (destilado de Segment Anything), cuantizado a 8 bits | varita mágica | MIT |
| MI-GAN (Picsart AI Research) | eliminar objetos | MIT |
| LaMa (advimman), descarga opcional | eliminar objetos en máxima calidad | Apache 2.0 |
| Depth Anything V2 Small, exportado por onnx-community (q4f16, sin modificar) | profundidad de la foto para las luces | Apache 2.0 |
| MODNet (Zhanghan Ke y otros), pesos guardados en media precisión | recorte de personas y pelo | Apache 2.0 |
| Real-ESRGAN general x4v3 (Xintao Wang y otros), convertido a ONNX en media precisión | nitidez y limpieza de fotos viejas | BSD 3-Clause |
| MediaPipe BlazeFace (Google), conversión ONNX de keijiro | encontrar caras y ojos | Apache 2.0 |
| SCUNet (Kai Zhang y otros), media precisión | quitar ruido y bloques de JPEG | Apache 2.0 |
| Detector de rayas de Bringing Old Photos Back to Life (Microsoft), 8 bits | rayas en fotos viejas | MIT |
| MediaPipe Face Mesh (Google), conversión ONNX de keijiro | puntos de la cara | Apache 2.0 |
| AnimeGANv3 (Xin Chen y otros), estilos Hayao y Shinkai | anime con IA | solo uso no comercial |
| AnimeGANv2 en PyTorch (Bryan Lee): face_paint v1 y v2, celeba_distill, paprika | retrato anime, ojos grandes, caricatura y pintura | MIT |
| AnimeGANv3 Portrait Sketch (Xin Chen) | boceto de retrato | solo uso no comercial |
| Informative Drawings (Caroline Chan y otros) | dibujo de líneas y boceto suelto | MIT |
| GFPGAN v1.4 (Tencent ARC), media precisión | arreglar caras | Apache 2.0 |
| PP-OCRv4 det (PaddleOCR), ONNX de RapidOCR | encontrar texto para borrarlo | Apache 2.0 |
| mp4-muxer (Vanilagy) | videos MP4 | MIT |
| qrcode-generator (Kazuhiko Arase) | código QR para compartir la app | MIT |
| Whisper base (OpenAI), ONNX timestamped de onnx-community, cuantizado | subtítulos automáticos sin internet | MIT |
| Transformers.js (Hugging Face) y ONNX Runtime Web (Microsoft) | correr Whisper en el teléfono | Apache 2.0 / MIT |
| gifenc (Matt DesLauriers) | exportar GIF animado | MIT |
| Música: colecciones de Holizna en OpenGameArt (lo-fi, chill, funk, instrumentales) | biblioteca de música libre del editor de video | CC0 (dominio público) |
| Música: «Happy Birthday (instrumental)» de Pracchia-78 ([fuente](https://commons.wikimedia.org/wiki/File:Happy_Birthday_to_You.ogg)) | biblioteca de música del editor de video | Dominio público |
| Música: «Happy Birthday (orquesta)» de Flavio Colusso (Wikimedia Italia) ([fuente](https://commons.wikimedia.org/wiki/File:Happy_Birthday_Wikipedia_2016_-_Flavio_Colusso_-_WM-IT_(uncut_audio).oga)) | biblioteca de música del editor de video | CC BY-SA |
| Música: «Happy Birthday (cantado)» de Sselmer ([fuente](https://commons.wikimedia.org/wiki/File:Happy_birthday.ogg)) | biblioteca de música del editor de video | CC BY-SA |
| Música: «Canción de cumpleaños (alemán, cantada)» de Various ([fuente](https://archive.org/details/WM032)) | biblioteca de música del editor de video | CC BY-NC-SA |
| Música: «A Garden in the Rain (1929, cantada)» de The Popular Jazz Archive ([fuente](https://archive.org/details/SmithBallewVocalCollection1925-1935)) | biblioteca de música del editor de video | Dominio público |
| Música: «El caballo trotón» de Joaquín Díaz ([fuente](https://archive.org/details/CancionesInfantiles-joaquinDiaz)) | biblioteca de música del editor de video | Dominio público |
| Música: «El testamento del gato» de Joaquín Díaz ([fuente](https://archive.org/details/CancionesInfantiles-joaquinDiaz)) | biblioteca de música del editor de video | Dominio público |
| Música: «I Swear I Saw It - Background Track» de yd ([fuente](https://opengameart.org/content/i-swear-i-saw-it-background-track)) | biblioteca de música del editor de video | CC0 |
| Música: «Boss Battle Theme» de CleytonKauffman ([fuente](https://opengameart.org/content/boss-battle-theme)) | biblioteca de música del editor de video | CC0 |
| Música: «Osare (Unrest Theme)» de HaelDB ([fuente](https://opengameart.org/content/osare-unrest-theme)) | biblioteca de música del editor de video | CC0 |
| Música: «Adventure Time» de Scribe ([fuente](https://opengameart.org/content/adventure-time)) | biblioteca de música del editor de video | CC0 |
| Música: «Megasong» de Emma_MA ([fuente](https://opengameart.org/content/megasong)) | biblioteca de música del editor de video | CC0 |
| Música: «Rpg Battle Theme Ii» de CleytonKauffman ([fuente](https://opengameart.org/content/rpg-battle-theme-ii)) | biblioteca de música del editor de video | CC0 |
| Música: «Great Boss» de Spring Spring ([fuente](https://opengameart.org/content/great-boss)) | biblioteca de música del editor de video | CC0 |
| Música: «Boss Battle #3 [8-Bit Re-Upload]» de nene ([fuente](https://opengameart.org/content/boss-battle-3-8-bit-re-upload)) | biblioteca de música del editor de video | CC0 |
| Música: «Short Theme [Rock/Metal]» de nene ([fuente](https://opengameart.org/content/short-theme-rockmetal)) | biblioteca de música del editor de video | CC0 |
| Música: «Fight For Better Future [Rock/Metal]» de nene ([fuente](https://opengameart.org/content/fight-for-better-future-rockmetal)) | biblioteca de música del editor de video | CC0 |
| Música: «Ending Scene» de nene ([fuente](https://opengameart.org/content/ending-scene)) | biblioteca de música del editor de video | CC0 |
| Música: «Battle Theme A» de cynicmusic ([fuente](https://opengameart.org/content/battle-theme-a)) | biblioteca de música del editor de video | CC0 |
| Música: «Cyberpunk Moonlight Sonata» de Joth ([fuente](https://opengameart.org/content/cyberpunk-moonlight-sonata)) | biblioteca de música del editor de video | CC0 |
| Música: «Bleeding Out» de HaelDB ([fuente](https://opengameart.org/content/bleeding-out)) | biblioteca de música del editor de video | CC0 |
| Música: «Tower Defense Theme» de DST ([fuente](https://opengameart.org/content/tower-defense-theme)) | biblioteca de música del editor de video | CC0 |
| Música: «Awake! (Megawall-10)» de cynicmusic ([fuente](https://opengameart.org/content/awake-megawall-10)) | biblioteca de música del editor de video | CC0 |
| Música: «Long Away Home [8Bit]» de nene ([fuente](https://opengameart.org/content/long-away-home-8bit)) | biblioteca de música del editor de video | CC0 |
| Música: «Dark Intro» de Nikke ([fuente](https://opengameart.org/content/dark-intro)) | biblioteca de música del editor de video | CC0 |
| Música: «Battle Theme B For Rpg» de cynicmusic ([fuente](https://opengameart.org/content/battle-theme-b-for-rpg)) | biblioteca de música del editor de video | CC0 |
| Música: «Chase!» de Wolfgang_ ([fuente](https://opengameart.org/content/chase)) | biblioteca de música del editor de video | CC0 |
| Música: «Shrine» de yd ([fuente](https://opengameart.org/content/shrine)) | biblioteca de música del editor de video | CC0 |
| Música: «The Rush» de tebruno99 ([fuente](https://opengameart.org/content/the-rush)) | biblioteca de música del editor de video | CC0 |
| Música: «Love Song [Instrumental]» de nene ([fuente](https://opengameart.org/content/love-song-instrumental)) | biblioteca de música del editor de video | CC0 |
| Música: «Epic Endgame Cinematic» de cynicmusic ([fuente](https://opengameart.org/content/epic-endgame-cinematic)) | biblioteca de música del editor de video | CC0 |
| Música: «New Sunrise» de nene ([fuente](https://opengameart.org/content/new-sunrise)) | biblioteca de música del editor de video | CC0 |
| Música: «Monstervania - Ghost Land» de HydroGene ([fuente](https://opengameart.org/content/monstervania-ghost-land)) | biblioteca de música del editor de video | CC0 |
| Música: «8-Bit - Slay The Evil» de HydroGene ([fuente](https://opengameart.org/content/8-bit-slay-the-evil)) | biblioteca de música del editor de video | CC0 |
| Música: «Victory Theme For Rpg» de cynicmusic ([fuente](https://opengameart.org/content/victory-theme-for-rpg)) | biblioteca de música del editor de video | CC0 |
| Música: «Menu Music» de mrpoly ([fuente](https://opengameart.org/content/menu-music)) | biblioteca de música del editor de video | CC0 |
| Música: «Vampire'S Piano» de TAD ([fuente](https://opengameart.org/content/vampires-piano)) | biblioteca de música del editor de video | CC0 |
| Música: «Feel Good Island» de HaelDB ([fuente](https://opengameart.org/content/feel-good-island)) | biblioteca de música del editor de video | CC0 |
| Música: «Contemplation» de Joth ([fuente](https://opengameart.org/content/contemplation-0)) | biblioteca de música del editor de video | CC0 |
| Música: «Snow Globe» de Bobjt ([fuente](https://opengameart.org/content/snow-globe)) | biblioteca de música del editor de video | CC0 |
| Música: «Yellow Flowers And Tall Mossy Trees» de Écrivain ([fuente](https://opengameart.org/content/yellow-flowers-and-tall-mossy-trees)) | biblioteca de música del editor de video | CC0 |
| Música: «The Road We Use To Travel When We Were Kids» de Loyalty Freak Music ([fuente](https://opengameart.org/content/the-road-we-use-to-travel-when-we-were-kids)) | biblioteca de música del editor de video | CC0 |
| Música: «Gone Fishin'» de You're Perfect Studio ([fuente](https://opengameart.org/content/gone-fishin)) | biblioteca de música del editor de video | CC0 |
| Música: «Talking Cute (Chiptune)» de Pro Sensory ([fuente](https://opengameart.org/content/talking-cute-chiptune)) | biblioteca de música del editor de video | CC0 |
| Música: «Apple Cider» de Zane Little Music ([fuente](https://opengameart.org/content/apple-cider)) | biblioteca de música del editor de video | CC0 |
| Música: «Calm Relax 1 (Synthwave 421K)» de cynicmusic ([fuente](https://opengameart.org/content/calm-relax-1-synthwave-421k)) | biblioteca de música del editor de video | CC0 |
| Música: «Daisy» de Kistol ([fuente](https://opengameart.org/content/daisy)) | biblioteca de música del editor de video | CC0 |
| Música: «Retro Tunes» de TheFrenchDodo ([fuente](https://opengameart.org/content/retro-tunes)) | biblioteca de música del editor de video | CC0 |
| Música: «Starfield Romance – Cc0 Ambient / Emotional » de Yoiyami ([fuente](https://opengameart.org/content/starfield-romance-%E2%80%93-cc0-ambient-emotional-space-theme-yoiyami-blue-series-%E2%80%93-no3)) | biblioteca de música del editor de video | CC0 |
| Música: «The Field Of Dreams» de pauliuw ([fuente](https://opengameart.org/content/the-field-of-dreams)) | biblioteca de música del editor de video | CC0 |
| Música: «Un soldado me dio un ramo» de Joaquín Díaz ([fuente](https://archive.org/details/CancionesInfantiles-joaquinDiaz)) | biblioteca de música del editor de video | Dominio público |
| Música: «La chata Beringüela» de Joaquín Díaz ([fuente](https://archive.org/details/CancionesInfantiles-joaquinDiaz)) | biblioteca de música del editor de video | Dominio público |
| Música: «La cena de la novia» de Joaquín Díaz ([fuente](https://archive.org/details/CancionesInfantiles-joaquinDiaz)) | biblioteca de música del editor de video | Dominio público |
| Música: «Una tarde fresquita de mayo» de Joaquín Díaz ([fuente](https://archive.org/details/CancionesInfantiles-joaquinDiaz)) | biblioteca de música del editor de video | Dominio público |
| Música: «¿Dónde vas, Alfonso XII?» de Joaquín Díaz ([fuente](https://archive.org/details/CancionesInfantiles-joaquinDiaz)) | biblioteca de música del editor de video | Dominio público |
| Música: «Durme durme mi angelico» de Joaquín Díaz ([fuente](https://archive.org/details/CancionesInfantiles-joaquinDiaz)) | biblioteca de música del editor de video | Dominio público |
| Música: «A mi niño tierno» de Joaquín Díaz ([fuente](https://archive.org/details/CancionesInfantiles-joaquinDiaz)) | biblioteca de música del editor de video | Dominio público |
| Música: «Antón Pirulero / Arroyo claro» de Joaquín Díaz ([fuente](https://archive.org/details/CancionesInfantiles-joaquinDiaz)) | biblioteca de música del editor de video | Dominio público |
| Música: «El borrego» de Joaquín Díaz ([fuente](https://archive.org/details/CancionesInfantiles-joaquinDiaz)) | biblioteca de música del editor de video | Dominio público |
| Música: «En la calle del Turco» de Joaquín Díaz ([fuente](https://archive.org/details/CancionesInfantiles-joaquinDiaz)) | biblioteca de música del editor de video | Dominio público |
| Música: «Estaba el señor don gato» de Joaquín Díaz ([fuente](https://archive.org/details/CancionesInfantiles-joaquinDiaz)) | biblioteca de música del editor de video | Dominio público |
| Música: «Estaba una pastora» de Joaquín Díaz ([fuente](https://archive.org/details/CancionesInfantiles-joaquinDiaz)) | biblioteca de música del editor de video | Dominio público |
| Música: «Me casó mi madre / Dónde vas cojita» de Joaquín Díaz ([fuente](https://archive.org/details/CancionesInfantiles-joaquinDiaz)) | biblioteca de música del editor de video | Dominio público |
| Música: «Mi abuelo tenía un huerto / Tengo una muñeca» de Joaquín Díaz ([fuente](https://archive.org/details/CancionesInfantiles-joaquinDiaz)) | biblioteca de música del editor de video | Dominio público |
| Música: «Que llueva, que llueva» de Joaquín Díaz ([fuente](https://archive.org/details/CancionesInfantiles-joaquinDiaz)) | biblioteca de música del editor de video | Dominio público |
| Música: «Quisiera ser tan alto» de Joaquín Díaz ([fuente](https://archive.org/details/CancionesInfantiles-joaquinDiaz)) | biblioteca de música del editor de video | Dominio público |
| Música: «Yo me quería casar» de Joaquín Díaz ([fuente](https://archive.org/details/CancionesInfantiles-joaquinDiaz)) | biblioteca de música del editor de video | Dominio público |
| Música: «Cumpleaños feliz (Capitán Troner)» de Capitán Troner ([fuente](https://archive.org/details/jamendo-161627)) | biblioteca de música del editor de video | CC BY-SA |
| Música: «Goddess Reprisal» de Le Colibri Necrophile ([fuente](https://archive.org/details/Necktar2017Volume7)) | biblioteca de música del editor de video | CC BY-NC-SA |
| Música: «Villa Urquiza» de Mister (Ramiro García Morete) ([fuente](https://archive.org/details/ElOlorDeLaSangre)) | biblioteca de música del editor de video | CC BY-NC-SA |
| Música: «Alaska» de Mister (Ramiro García Morete) ([fuente](https://archive.org/details/ElOlorDeLaSangre)) | biblioteca de música del editor de video | CC BY-NC-SA |
| Sonido: «Monedas» de Juhani Junkala ([fuente](https://opengameart.org/content/512-sound-effects-8-bit-style)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Monedas 2» de Juhani Junkala ([fuente](https://opengameart.org/content/512-sound-effects-8-bit-style)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Poder 8 bits» de Juhani Junkala ([fuente](https://opengameart.org/content/512-sound-effects-8-bit-style)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Poder corto» de Juhani Junkala ([fuente](https://opengameart.org/content/512-sound-effects-8-bit-style)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Fanfarria 8 bits» de Juhani Junkala ([fuente](https://opengameart.org/content/512-sound-effects-8-bit-style)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Fanfarria corta» de Juhani Junkala ([fuente](https://opengameart.org/content/512-sound-effects-8-bit-style)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Redoble de tambor» de Iwan Sounds and DIY ([fuente](https://commons.wikimedia.org/wiki/File:Drum_Roll_Intro.ogg)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Explosión» de Juhani Junkala ([fuente](https://opengameart.org/content/512-sound-effects-8-bit-style)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Explosión 2» de Juhani Junkala ([fuente](https://opengameart.org/content/512-sound-effects-8-bit-style)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Vidrio que se rompe» de Gravity Sound ([fuente](https://commons.wikimedia.org/wiki/File:Glass_breaking_(Gravity_Sound).wav)) | efectos de sonido del editor de video | CC BY |
| Sonido: «Silbato de árbitro» de SpliceSound ([fuente](https://commons.wikimedia.org/wiki/File:218318_splicesound_referee-whistle-blow-gymnasium.wav)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Alarma» de Juhani Junkala ([fuente](https://opengameart.org/content/512-sound-effects-8-bit-style)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Alarma 2» de Juhani Junkala ([fuente](https://opengameart.org/content/512-sound-effects-8-bit-style)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Timbre de bici» de Soundscape_Leuphana ([fuente](https://commons.wikimedia.org/wiki/File:Bicycle-bell-3.wav)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Timbre de bici 2» de KeyKrusher ([fuente](https://commons.wikimedia.org/wiki/File:Bicycle-bell-2.wav)) | efectos de sonido del editor de video | CC BY |
| Sonido: «Campana» de qubodup ([fuente](https://commons.wikimedia.org/wiki/File:Bell-ring.flac)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Timbre de bici 3» de bsumusictech ([fuente](https://commons.wikimedia.org/wiki/File:Bsumusictech_bike-bell.wav)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Gato que pide» de Heismark ([fuente](https://commons.wikimedia.org/wiki/File:Meow_of_a_pleading_cat.oga)) | efectos de sonido del editor de video | Dominio público |
| Sonido: «Maullido» de freemaster2 ([fuente](https://commons.wikimedia.org/wiki/File:Meow_of_a_Siamese_cat_-_freemaster2.wav)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Gatos maullando» de Tobias Puderer ([fuente](https://commons.wikimedia.org/wiki/File:Felis_silvestris_catus_meows.ogg)) | efectos de sonido del editor de video | CC BY-SA |
| Sonido: «Relincho» de Hü. ([fuente](https://commons.wikimedia.org/wiki/File:Wiehern.ogg)) | efectos de sonido del editor de video | Dominio público |
| Sonido: «Pájaros en el jardín» de ezwa ([fuente](https://commons.wikimedia.org/wiki/File:Birds_singing_in_garden.ogg)) | efectos de sonido del editor de video | Dominio público |
| Sonido: «Pájaro cantando» de jc ([fuente](https://commons.wikimedia.org/wiki/File:Bird_singing.ogg)) | efectos de sonido del editor de video | Dominio público |
| Sonido: «Lluvia y truenos» de ezwa ([fuente](https://commons.wikimedia.org/wiki/File:Rain_and_thunder_(1).ogg)) | efectos de sonido del editor de video | Dominio público |
| Sonido: «Latidos que se aceleran» de Bob Smaude ([fuente](https://commons.wikimedia.org/wiki/File:Heartbeat_speedsup.wav)) | efectos de sonido del editor de video | CC BY |
| Sonido: «Latidos rápidos» de ezwa ([fuente](https://commons.wikimedia.org/wiki/File:Heartbeat_mitral_valve_150_bpm.ogg)) | efectos de sonido del editor de video | Dominio público |
| Sonido: «Confirmar» de Kenney ([fuente](https://opengameart.org/content/interface-sounds)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Confirmar 2» de Kenney ([fuente](https://opengameart.org/content/interface-sounds)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Error suave» de Kenney ([fuente](https://opengameart.org/content/interface-sounds)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Error suave 2» de Kenney ([fuente](https://opengameart.org/content/interface-sounds)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Interruptor» de Kenney ([fuente](https://opengameart.org/content/interface-sounds)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Interruptor 2» de Kenney ([fuente](https://opengameart.org/content/interface-sounds)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Tormenta con sirena» de TinyWorlds ([fuente](https://opengameart.org/content/storm-siren)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Sirenas y alarma» de aquinn ([fuente](https://opengameart.org/content/sirens-and-alarm-noise)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Aplausos en un salón» de eXpl0it3r ([fuente](https://opengameart.org/content/applause-in-a-large-hall-or-church)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Fuegos artificiales y aplausos» de Almitory ([fuente](https://opengameart.org/content/fireworks-with-applause-happy-people)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Risa malvada» de AntumDeluge ([fuente](https://opengameart.org/content/evil-laugh)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Risa siniestra» de WeaponGuy ([fuente](https://opengameart.org/content/sinister-laugh)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Risa de robot malvado» de AppPro ([fuente](https://opengameart.org/content/evil-cyber-laugh)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Carcajada de fantasma» de Nocturnal_Vanguard ([fuente](https://opengameart.org/content/ghostly-cackle-laugh-1)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Carcajada malvada 2» de Nocturnal_Vanguard ([fuente](https://opengameart.org/content/evil-cackle-laugh-2)) | efectos de sonido del editor de video | CC0 |
| Sonido: «Carcajada malvada» de Nocturnal_Vanguard ([fuente](https://opengameart.org/content/evil-cackle-laugh-1)) | efectos de sonido del editor de video | CC0 |
| Sonidos de juego (moneda, salto, poder, boing, láser…) | generados por código para Revelado | propios |
| Fast Neural Style del zoológico de modelos ONNX (candy, mosaic, pointilism, rain princess, udnie) | estilos de pintura | según el zoológico ONNX (código de PyTorch, BSD) |
| Cloudflare Workers AI, FLUX.2 [klein] (Black Forest Labs), por internet y con la cuenta del usuario | editar y rellenar con palabras, probador de ropa | según las condiciones de Cloudflare |
| AI Horde (red de voluntarios), por internet | rellenar lo marcado | servicio gratuito y comunitario |
| U²-Netp | sujeto y quitar fondo | Apache 2.0 |
| Fluent Emoji (Microsoft) | emojis 3D e íconos | MIT |
| Lucide | íconos | ISC |
| Hojas de íconos y marcos (`s/`) | stickers y marcos | aportadas por el dueño de la app |
| 58 tipografías de Google Fonts (carpeta `fonts`) | texto e interfaz | OFL; Permanent Marker, Chewy, Yellowtail, Special Elite, Satisfy y Luckiest Guy: Apache 2.0 |
