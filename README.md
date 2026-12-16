# NekoSense — Gato Digital Reactivo al Sonido

Aplicación web interactiva que analiza audio en tiempo real (micrófono en vivo, archivos de audio o sonidos de prueba) para animar las reacciones de un gato digital junto con gráficas de señal, energía y espectro de frecuencias.

## Probar en línea
- **Link directo:** https://lfuentesh-25.github.io/NekoSense/

## Reacciones del Gato
- **Baile (`baile`)**: detector musical por secuencia continua (~1.2 s) con tonalidad, ritmo/BPM, YAMNet y entrenador musical.
- **Susto (`susto`)**: lomo arqueado, cola erizada y salto ante aplausos, golpes súbitos desde silencio o toques inesperados.
- **Flojera (`flojera`)**: ojos entrecerrados, bostezo y siesta ante silencio prolongado o sonido suave constante.
- **Curiosidad (`curiosidad`)**: inclinación de cabeza y movimiento de orejas hacia voz hablada o sonidos moderados/agudos.
- **Alegría (`alegria`)**: ronroneo, ojos felices y rebotes suaves con energía alta melódica o al acariciar al gato.

*(Estado inicial en espera: **Calma**).*

## Análisis y Visualización en Tiempo Real
- **1. Señal `x[n]` (osciloscopio)**: forma de onda en el dominio del tiempo.
- **2. Energía en el tiempo y umbral de picos**: energía (`E`), RMS (`R`), umbral dinámico adaptativo y conteo de picos/BPM.
- **3. Espectro de frecuencias**: barras por frecuencia y niveles de graves, medios y agudos.
- En pantallas de laptop/escritorio las gráficas se muestran a la derecha del gato; en celular se apilan debajo.

## Calibración, Secuencia e IA
- **Selector `💻 Laptop` / `📱 Celular`**: ajusta la ganancia del micrófono, los umbrales de aplauso y la detección musical según el dispositivo.
- **Ventana de secuencia (~1.2 s)**: analiza el comportamiento del audio en el tiempo para evitar cambios erráticos con el micrófono del celular o al hablar con pausas.
- **Calibración automática de ruido**: al activar el micrófono mide el ruido de fondo durante 1.5 s.
- **MediaPipe YAMNet (AudioSet)**: clasificación en vivo en el navegador (se carga automáticamente bajo demanda).
- **Entrenador de gato musical (carpeta)**: permite elegir una carpeta con canciones para entrenar un clasificador k-NN local guardado en `localStorage`.

## Tecnologías
- HTML5, CSS3 y JavaScript puro (sin frameworks externos).
- **Web Audio API** (captura de micrófono, decodificación de archivos y FFT).
- **Canvas 2D** (animación del gato y gráficas en tiempo real).
- **MediaPipe Tasks Audio (`@mediapipe/tasks-audio`) + YAMNet**.

## Ejecución local
```bash
node server.js
```
Luego abre `http://127.0.0.1:8080` en tu navegador.
