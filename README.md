# NekoSense — Gato Digital Reactivo al Sonido

Aplicación web interactiva que analiza audio en tiempo real (micrófono, archivos MP3/WAV/OGG o bancos de sonido integrados) para animar las reacciones de un gato digital junto con gráficas de energía, detección de picos y espectro de frecuencias.

## Emociones y Reacciones
- **Baile (`baile`)**: detector musical de alta precisión (tonalidad armónica + regularidad de beats/BPM + YAMNet) que evita confusiones con voz, lluvia o golpes sueltos.
- **Susto (`susto`)**: lomo arqueado, pelo y cola erizados ante picos fuertes y súbitos.
- **Sorpresa (`sorpresa`)**: orejas erguidas y pupilas dilatadas ante picos moderados o sonidos agudos repentinos.
- **Alegría (`alegria`)**: ronroneo, ojos felices y rebotes suaves con melodías o al acariciar al gato.
- **Curiosidad (`curiosidad`)**: inclinación de cabeza y movimiento de orejas hacia sonidos suaves/agudos.
- **Alerta (`alerta`)**: orejas hacia atrás y cola agitada ante ruidos graves sostenidos.
- **Flojera (`flojera`)**: ojos entrecerrados, bostezo y siesta ante silencio prolongado o lluvia suave.

## Reconocimiento
Se calibra solo: detecta celular/laptop, ajusta ganancia, mide el ruido de fondo y usa YAMNet (IA) con el audio normalizado, para que funcione incluso con micrófonos débiles.

- ## Link
- **https://lfuentesh-25.github.io/NekoSense/**

## Ejecución local
```bash
node server.js
```
Luego abre `http://127.0.0.1:8080` en tu navegador.
