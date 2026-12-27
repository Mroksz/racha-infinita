# 🔥 Racha Infinita

Juego web de **micro-retos en feed infinito**, estilo TikTok: cada tarjeta es un reto corto contra reloj y la siguiente llega sola. Sin descargas y sin dependencias: HTML, CSS y JavaScript puros.

Proyecto de [SoyMr](https://soymr.fun).

## 💀 Hardcore

Modo en Inicio: **una sola vida** — si pierdes, perdiste: fin de partida al primer error o tiempo agotado. Empieza directo en nivel 6, con retos difíciles y cerebrales frecuentes desde el inicio, tiempo base súper corto (3.5s bajando hasta 1.8s; cada temporizador se recorta) y **sin ventajas** (nada de Apoyo, +3s ni Saltar). Cada acierto paga el **doble** de puntos con combo. La pausa congela el reto, en móvil y PC.

Tiene **top aparte**: en 🌎 Top global, el selector «🌎 General | 💀 Hardcore» cambia a la tabla de la colección `hardcore/{uid}` (lectura pública, en vivo con `onSnapshot` y respaldo REST, orden mayor→menor, filas minimalistas con banner claro y punto verde de activo, sin reacciones; tu fila aparece siempre, aunque tengas 0). La marca se guarda local por cuenta y en `users.progress.hardcoreBest`, y la fila pública se encola en `localStorage` antes de subir: solo se borra la cola cuando Firestore confirma, con reintentos con espera creciente (tope 60 s), al volver online, recargar, abrir el Top o salir de la página, igual que la tabla general. Payload cerrado como el de `leaderboard` sin `reactions` (`name`, `displayName`, `guestName`, `accountType`, `photo`, `photoMeta`, `banner`, `bannerMeta`, `best`, `streak`, `level`, `games`, `coins`, `updatedAt`). Requiere reglas de Firestore para `hardcore` espejo de `leaderboard` (lectura pública, escritura solo del dueño con lista cerrada); si aún no están publicadas, la marca queda en cola y se reintenta sola.

## ⚡ Contrarreloj 60s

Modo en Inicio: 60 segundos de retos seguidos sin vidas, puntos por acierto con combo, resultado al terminar y mejor marca del modo guardada local y en `users.progress.rushBest` (separada del récord del Top). La pausa congela la cuenta atrás.

## Cómo se juega

- Cada reto tiene su propio temporizador. Acierta para mantener tu **racha 🔥** y subir de **nivel**; falla y pierdes una de tus **3 vidas ❤️**.
- Cada nivel los retos son más rápidos y difíciles. Cada 3 niveles puedes recuperar una vida.
- Ganas **monedas 🪙** por acierto (extra cada 5 de racha) y las gastas en poderes:
  - ❤️ **Apoyo**: gratis; cada 10 corazones +8🪙 y +2s.
  - ⏳ **+3 segundos** (20🪙).
  - ⏭️ **Saltar reto** (15🪙).
- El **combo** multiplica tus puntos hasta x5 según tu racha.
- Al perder una vida pasas solo al siguiente reto y al perder la última aparece el fin de partida con «🔁 Otra vez»: el avance se programa antes que cualquier efecto/sincronización y un watchdog recupera la partida si una transición, intro o temporizador se traba (la pausa real no cuenta como trabón).
- Tu récord, mejor racha, nivel máximo, monedas, partidas e historial se guardan **por cuenta** en tu navegador (`localStorage`): tu cuenta de Google y el modo invitado tienen progresos separados.

## Los 30 retos

23 retos base, siempre disponibles:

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
| 🃏 Pareja | Encuentra y toca los dos emojis idénticos |
| 🥁 Ritmo | Escucha los golpes y repite el mismo número de toques |
| 💣 Esquiva | Toca la única zona segura entre las bombas |
| 🔤 Palabra | Completa la palabra con la letra que falta |
| 🎯 Suma exacta | Toca números que sumen exactamente el objetivo (toca otra vez para quitar uno) |
| 🎵 osu! | Clic en los círculos numerados en orden, con anillo que se cierra (PC) |
| 🎯 Puntería | Acierta los objetivos con el ratón antes de fallar 3 veces (PC) |
| ⌨️ Teclas | Pulsa la secuencia WASD/flechas/letras en orden (PC) |
| 🎨 Color exacto | Toca el tono idéntico al objetivo entre tonos parecidos (teclas 1–4) |
| 🔢 Mayor o menor rápido | Toca el mayor o el menor entre dos números grandes y cercanos (1–2 o ← →) |
| 🧩 Secuencia de colores | Mira la secuencia tipo Simon y repítela en orden (teclas 1–4) |
| 🎯 Toca el centro | Un solo tiro al centro de la diana móvil (toque/clic o mira con WASD/flechas + Espacio) |

7 retos cerebrales que se desbloquean por nivel (con más peso en la rotación a mayor nivel):

| Reto | Nivel | Qué haces |
|---|---|---|
| 🪞 Espejo | 2+ | Elige cuál de 4 figuras es el reflejo en espejo (izquierda↔derecha) de la original |
| ⛓️ Cadena | 2+ | Resuelve la operación completa paso a paso |
| 👀 Cuenta | 2+ | Cuenta los emojis pedidos entre distractores parecidos |
| 🗺️ Posiciones | 3+ | Memoriza las casillas que se iluminan y repítelas en orden |
| 🔀 Anagrama | 3+ | Ordena las letras revueltas tocándolas en orden |
| ⚖️ ¿Cuál es mayor? | 4+ | Calcula dos expresiones y elige la mayor |
| 🧠 Lógica | 4+ | Decide si dos afirmaciones unidas por Y/O son verdaderas o falsas |

## Cuentas y tabla global 🌎

Al abrir el juego eliges cómo entrar:

- **Iniciar sesión con Google** (Google Identity Services): se muestra tu foto, nombre y correo, y tu progreso queda ligado a tu cuenta en este navegador. Puedes cerrar sesión desde la pantalla de inicio para cambiar de cuenta.
- **Jugar como invitado**: con nombre de usuario obligatorio; su progreso se guarda separado por nombre, en el navegador y en la nube (usuario anónimo de Firebase por nombre).

La **tabla global** corre sobre Firebase Firestore (proyecto propio `racha-infinita`, independiente de RESPAWN): todos los que ya jugaron aparecen ordenados de mayor a menor puntos (🥇🥈🥉 y números desde el 4). Cada fila es compacta, de una sola línea como la tabla anterior: medalla/número, avatar, nombre, las **reacciones ya puestas a ese jugador** en chips mini de una línea (emoji + foto(s) apiladas y contador si son varias, agrupadas por emoji, nombres solo al tocar el chip, sin bordes dorados gruesos), sus puntos, **😊** chico y, si está activo ahora, solo un **punto verde chico** junto a su nombre (pulsante si está jugando), con el **banner del jugador de fondo atenuado** bajo un velo oscuro fuerte para que no compita con nombre/puntos (o fondo neutro si no tiene). Sin botón «Ver perfil»: el perfil se abre tocando la fila (en PC también con clic derecho). Con **😊** se reacciona a un jugador (paleta ❤️ 🔥 👏 😂 😮 😢 😡 👍 👎 🎉 💯 🤯 🫡 👀, una por usuario, la tuya con tinte dorado suave, guardadas en `leaderboard/{uid}.reactions` mapa uid→{emoji, name, photo} y conservadas al sincronizar la marca). Eso abre su info completa: banner grande, foto, nombre, récord/racha/nivel/partidas/monedas/última vez, sus reacciones y sus comentarios.

Ya no hay comentarios generales en el Top: **cada jugador tiene sus 💬 comentarios dentro de su perfil**, en vivo para cualquier visitante, con foto y nombre del usuario y hora relativa. **Enter envía** el comentario (Shift+Enter = salto de línea). Al enviar se guarda primero en una **cola persistente en `localStorage`** con ID determinista y se ve «⏳ Guardado, subiendo…»; cuando Firestore confirma se muestra «✅ Publicado» y el texto de la caja se limpia. Si falla la red, falta reconectar Google o se cierra la página, el texto no se pierde: se reintenta al recargar, volver online, entrar a la cuenta o abrir el perfil, sin duplicar el comentario. De las reacciones solo se ven las ya puestas, minimalistas igual que en el Top (pocas con foto y nombre corto; muchas agrupadas con fotos apiladas, contador y nombres al tocar); el botón **«😊 Reaccionar»** abre la paleta completa (una por usuario por comentario, la tuya marcada en dorado). Comentan las cuentas de Google y los invitados con nombre (máx. 280 caracteres); cada quien puede borrar su propio comentario y el admin puede borrar cualquiera (con confirmación). Los comentarios viven en la colección `comments` de Firestore con payload cerrado (`uid`, `targetUid` = jugador comentado, `name`, `photo`, `text`, `createdAt`, `reactions` mapa uid→{emoji, name, photo}; se lee también el formato viejo uid→emoji). Se leen con `where(targetUid == …)` sin índice compuesto y se ordenan en el cliente.

En **👤 Perfil → Personaliza tu perfil** cada usuario (Google o invitado) puede cambiar su nombre visible, subir foto/GIF y poner su **🖼️ banner** (imagen o GIF, editor rectangular 3:1 con arrastre + zoom/pinza; imagen comprimida ~900×300, GIF animado hasta 300 KB con `bannerMeta`). El banner se muestra de fondo en la fila del top, en el perfil y en la tarjeta de su perfil, y se sincroniza a Firestore en `users` y `leaderboard` (`banner`/`bannerMeta`), separado por cuenta como la foto.

En **👤 Perfil**, debajo del banner, está **💬 Feedback**: cuentas de Google e invitados con nombre pueden enviarle a SoyMr ideas, fallos o pedidos (máx. 500 caracteres, **Enter envía**, Shift+Enter = salto de línea; sin sesión/nombre se invita a entrar). Al enviar se muestra «¡Gracias! Tu feedback le llega a SoyMr 📬» y el mensaje se guarda en la colección `feedback` de Firestore (`uid`, `name`, `text`, `createdAt`), desde donde el motor de avisos se lo manda por correo a SoyMr.

### Firebase (ya conectado)

El proyecto `racha-infinita` ya está creado con Authentication (Google + anónimo para invitados), Firestore en modo producción y `racha.soymr.fun` como dominio autorizado; el `firebaseConfig` público vive en `config.js`. Las reglas de Firestore permiten lectura pública de `leaderboard` y `comments`, escritura de cada quien en su propio documento, reacciones de cualquier usuario autenticado sobre comentarios y sobre jugadores (`leaderboard/{uid}.reactions`, solo ese campo) y borrado solo del comentario propio (o cualquiera si es admin); `users` es privado (dueño/admin) y nunca guarda correos en claro. Regla base de la tabla:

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

### 🛡️ Panel Admin (solo Jaret)

La pestaña **🛡️ Admin** solo aparece en la cuenta del admin (`okmr50422@gmail.com`): arriba, **«🟢 Activos ahora»** muestra en vivo a los usuarios activos (foto, nombre, 🎮 jugando o 🏠 en menú y hace cuánto se les vio), y debajo lista a todos los usuarios creados (Google e invitados con nombre), desde que entran aunque aún no jueguen, con su progreso completo, sin correos, actualizándose en vivo cuando alguien se registra o suma puntos. Al tocar un jugador, el admin puede:

- **♻️ Reiniciar marca**: récord, mejor racha, nivel máximo y partidas quedan en 0 en `leaderboard` y en `progress` de `users` (la cuenta, nombre, foto y banner se conservan).
- **🚫 Quitar del top**: borra su documento de `leaderboard` (su cuenta y progreso se conservan; puede volver si juega y sincroniza).
- **🗑️ Borrar cualquier comentario** en el perfil de un jugador.

Toda acción destructiva pide confirmación antes. Las reglas de Firestore deben permitir al admin escribir/borrar en `leaderboard` y actualizar `users`, además de borrar comentarios.

Al crear/entrar con Google o como invitado con nombre, la cuenta se registra de inmediato en `users/{uid}` (aunque aún no juegue), así cada usuario nuevo aparece en la lista Admin. **La tabla general para todos sale de `leaderboard/{uid}` público, no de `users`** (que solo leen dueño/admin): en cuanto un jugador suma puntos, su fila pública se encola en `localStorage` antes del debounce corto de ~0.9 s y se escribe en `leaderboard/{uid}`; también se sincroniza al empezar/terminar la partida, abrir el Top, tocar «↻ Actualizar», volver online, recargar y salir de la página. La cola solo se borra cuando Firestore confirma la fila; si falla, queda aviso visible en el Top y se reintenta con espera creciente (tope 60 s) mientras la página siga abierta, además de al recargar/online/abrir el Top. El payload de la fila es cerrado según reglas (`name`, `displayName`, `guestName`, `accountType`, `photo`, `photoMeta`, `banner`, `bannerMeta`, `best`, `streak`, `level`, `games`, `coins`, `reactions`, `updatedAt`; metas/reactions se omiten si no existen y no se mandan campos extra como `lastPlayed`). El Top lee `leaderboard` en vivo con `onSnapshot` para cualquier visitante, con o sin sesión, pidiendo las 100 marcas mayores ordenadas por `best` (respaldo REST público ordenado si el SDK falla), sin filas duplicadas (misma identidad: uid, misma cuenta Google por `emailHash`, uids de invitado conocidos, mismo `guestName`, o mismo nombre normalizado con la misma foto o el mismo banner, o mismo nombre exacto con una fila de invitado y otra de Google —la misma persona que jugó como invitado y luego entró con Google queda una vez con su marca mayor y reacciones unidas—) y sin mezclar tocayos de Google entre sí ni invitados entre sí. El banner de cada fila se ve claro, con velo oscuro solo detrás del texto; la actividad es un punto verde chico y las reacciones van en chips mini. Desde la cuenta admin, el Top además fusiona `users` con `progress.best > 0` como red de seguridad para filas viejas; para los demás, la fila pública ya basta. Tu fila aparece siempre, en su posición real. Si un snapshot falla, el Top abierto recarga fresco cada 15 s y reintenta la escucha; «↻ Actualizar» lee directo del servidor, sin caché, repinta la tabla, gira solo su icono mientras carga (deshabilitado para no duplicar), pulsa al terminar y avisa «🌎 Top actualizado». La lista Admin también se escucha en vivo (`users` + `leaderboard` fusionados por identidad) y se lee fresca cada vez que se abre la pestaña. La **presencia en vivo** usa heartbeat `presence/{uid}` cada 20 s con `{name, photo, playing, lastSeen}` (`playing=true` en partida, `false` en menú; al ocultar/cerrar/cambiar de cuenta se marca offline y, si la escritura no alcanza a salir, caduca a los 60 s): alimenta el punto verde del Top y «🟢 Activos ahora» en Admin, y degrada en silencio si las reglas de `presence` aún no están publicadas.

> Nota: Racha Infinita usa su propio proyecto de Firebase (`racha-infinita`), independiente de RESPAWN, con `racha.soymr.fun` como dominio autorizado en Firebase Authentication. El modo invitado funciona siempre.

## Controles

- **Táctil / mouse:** tocar, deslizar y mantener presionado.
- **Teclado:** flechas y `WASD` (deslizar y secuencias), `Espacio`/`Enter` (empezar; también precisión, aguanta, reacción y ritmo), `1-4` (opciones y Simon/color exacto), `←`/`→` (mayor o menor), WASD/flechas + `Espacio` (mira de la diana), `P` (pausa).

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
- `config.js` — configuración pública de Firebase (proyecto `racha-infinita`).
- `cover.webp` — portada del juego.
