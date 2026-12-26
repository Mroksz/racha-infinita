# 🔥 Racha Infinita

Juego web de **micro-retos en feed infinito**, estilo TikTok: cada tarjeta es un reto corto contra reloj y la siguiente llega sola. Sin descargas y sin dependencias: HTML, CSS y JavaScript puros.

Proyecto de [SoyMr](https://soymr.fun).

## Cómo se juega

- Cada reto tiene su propio temporizador. Acierta para mantener tu **racha 🔥** y subir de **nivel**; falla y pierdes una de tus **3 vidas ❤️**.
- Cada nivel los retos son más rápidos y difíciles. Cada 3 niveles puedes recuperar una vida.
- Ganas **monedas 🪙** por acierto (extra cada 5 de racha) y las gastas en poderes:
  - ❤️ **Apoyo**: gratis; cada 10 corazones +8🪙 y +2s.
  - ⏳ **+3 segundos** (20🪙).
  - ⏭️ **Saltar reto** (15🪙).
- El **combo** multiplica tus puntos hasta x5 según tu racha.
- Tu récord, mejor racha, nivel máximo, monedas, partidas e historial se guardan **por cuenta** en tu navegador (`localStorage`): tu cuenta de Google y el modo invitado tienen progresos separados.

## Los 19 tipos de reto

| Reto | Qué haces |
|---|---|
| 👆 Toca | Toca el orbe que se mueve N veces |
| ↔️ Desliza | Desliza en la dirección indicada (o flechas del teclado) |
| 🎨 Color | Di el color de la tinta, no la palabra (efecto Stroop) |
| 🧮 Cálculo | Resuelve la operación entre 3 opciones |
| 🔍 Encuentra | Toca el emoji diferente en la cuadrícula |
| 🎯 Precisión | Detén el marcador dentro de la zona verde |
| 🧠 Memoria | Memoriza y repite la secuencia |
| ✊ Aguanta | Mantén presionado y suelta en la zona verde |
| ⚡ Reacción | Espera la señal verde y toca lo más rápido que puedas (sin adelantarte) |
| 🔢 Ordena | Toca los números de menor a mayor, en orden |
| ✅ Verdad o mentira | Di si la afirmación es verdadera o falsa |
| 🃏 Pareja | Encuentra y toca las dos cartas idénticas |
| 🥁 Ritmo | Escucha los golpes y repite el mismo número de toques |
| 💣 Esquiva | Toca la única zona segura entre las bombas |
| 🔤 Palabra | Completa la palabra con la letra que falta |
| 🂡 Cartas | Adivina si la siguiente carta es mayor o menor |
| 🎵 osu! | Clic en los círculos numerados en orden, con anillo que se cierra (PC) |
| 🎯 Puntería | Acierta los objetivos con el ratón antes de fallar 3 veces (PC) |
| ⌨️ Teclas | Pulsa la secuencia WASD/flechas/letras en orden (PC) |

## Cuentas y tabla global 🌎

Al abrir el juego eliges cómo entrar:

- **Iniciar sesión con Google** (Google Identity Services): se muestra tu foto, nombre y correo, y tu progreso queda ligado a tu cuenta en este navegador. Puedes cerrar sesión desde la pantalla de inicio para cambiar de cuenta.
- **Jugar como invitado**: progreso solo local, sin cuenta.

La **tabla global (top 10)** está preparada para Firebase Firestore, pero **todavía no está conectada**: sin configuración, la tabla muestra solo tu marca local y un aviso, sin jugadores inventados.

### Conectar Firebase (pendiente de Jaret)

1. Crear el proyecto en [Firebase Console](https://console.firebase.google.com/) y registrar una app web.
2. En **Authentication → Sign-in method**, activar **Google** y agregar `mroksz.github.io` a los dominios autorizados.
3. Crear **Firestore Database** en modo producción.
4. Pegar el `firebaseConfig` público en `config.js` (sustituir el `null`).
5. Publicar estas reglas de Firestore (lectura pública de la tabla; cada quien escribe solo su documento):

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /leaderboard/{userId} {
      allow read: if true;
      allow create, update: if request.auth != null && request.auth.uid == userId;
      allow delete: if false;
    }
  }
}
```

Con eso, al terminar una partida con sesión de Google se sube tu récord a la colección `leaderboard` (nombre, foto, récord, racha, nivel y fecha) solo si supera el guardado, y la pantalla de inicio muestra el top 10 global.

> Nota: el botón de Google usa el Client ID de RESPAWN, cuyo origen autorizado es `respawn.soymr.fun`. Para que funcione en `mroksz.github.io` hay que agregar ese origen en Google Cloud Console (credenciales OAuth → orígenes de JavaScript autorizados) o usar Firebase Auth con su propio dominio autorizado. Mientras tanto, el modo invitado funciona siempre.

## Controles

- **Táctil / mouse:** tocar, deslizar y mantener presionado.
- **Teclado:** flechas y `WASD` (deslizar y secuencias), `Espacio`/`Enter` (empezar; también precisión, aguanta, reacción y ritmo), `1-4` (opciones), `P` (pausa).

## Modo PC 🖥️

En pantallas anchas (≥900px) con ratón, el juego entra solo en **modo PC**: layout de escritorio más ancho, cursor tipo mira (crosshair) en el área de juego y panel inferior con la ayuda de controles. Con el botón 🖥️/📱 de arriba puedes alternar manualmente entre modo PC y móvil; tu elección se guarda en el navegador. Los retos 🎵 osu!, 🎯 Puntería y ⌨️ Teclas están pensados para ratón y teclado, pero también se pueden jugar tocando en móvil.
- 🔊 Sonido con WebAudio (sin archivos), vibración en móvil y botón ❤️ estilo feed.

## Ejecutar localmente

Abre `index.html` en tu navegador, o sirve la carpeta:

```bash
python3 -m http.server 8000
# http://localhost:8000
```

## Publicar con GitHub Pages

1. En el repositorio: **Settings → Pages**.
2. En *Build and deployment*, elige **Deploy from a branch**, rama `main`, carpeta `/ (root)`.
3. Guarda. El juego quedará en `https://mroksz.github.io/racha-infinita/`.

## Archivos

- `index.html` — estructura y metadatos.
- `styles.css` — diseño móvil primero, sin frameworks.
- `script.js` — lógica completa del juego.
- `config.js` — plantilla de configuración de Firebase (vacía hasta conectar el proyecto).
- `cover.webp` — portada del juego.
