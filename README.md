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
| Fast Neural Style del zoológico de modelos ONNX (candy, mosaic, pointilism, rain princess, udnie) | estilos de pintura | según el zoológico ONNX (código de PyTorch, BSD) |
| Cloudflare Workers AI, FLUX.2 [klein] (Black Forest Labs), por internet y con la cuenta del usuario | editar y rellenar con palabras, probador de ropa | según las condiciones de Cloudflare |
| AI Horde (red de voluntarios), por internet | rellenar lo marcado | servicio gratuito y comunitario |
| U²-Netp | sujeto y quitar fondo | Apache 2.0 |
| Fluent Emoji (Microsoft) | emojis 3D e íconos | MIT |
| Lucide | íconos | ISC |
| Hojas de íconos y marcos (`s/`) | stickers y marcos | aportadas por el dueño de la app |
| 58 tipografías de Google Fonts (carpeta `fonts`) | texto e interfaz | OFL; Permanent Marker, Chewy, Yellowtail, Special Elite, Satisfy y Luckiest Guy: Apache 2.0 |
