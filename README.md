# Boxbox!

Juego de carreras visto desde arriba, para el navegador. Nueve circuitos, dos categorías, hasta 20 coches, paradas en boxes, daños y salas para correr con amigos.

## Jugar

Se juega en https://boxboxgame.github.io/. Para probarlo en tu ordenador, abre `index.html` desde un servidor web.

- Flechas o W, A, S, D: acelerar, frenar y girar.
- En el móvil, en horizontal: el pulgar izquierdo apunta hacia donde quieres ir y el derecho frena. El coche acelera solo.
- C cambia la vista, M quita el sonido, N quita la música, P abre la pausa.

## Correr con amigos

Pulsa «Jugar en línea», crea una sala y pasa el enlace. Los navegadores se conectan directamente entre sí (WebRTC). Unos relés públicos y gratuitos les ayudan a encontrarse, pero la carrera no pasa por ellos.

- Los jugadores de una sala pueden ver la dirección IP de los demás.
- Algunas redes de empresa o de móvil no permiten la conexión directa. En ese caso hay que probar desde otra red.

## Publicar en GitHub Pages

1. Settings > General > Danger Zone > Change visibility: hacerlo público. El plan gratuito de GitHub lo exige.
2. Settings > Pages > Build and deployment: «Deploy from a branch», rama `main`, carpeta `/ (root)`, Save.

## Cambiar cosas

- Los anunciantes de las vallas están en `ANUNCIOS`, los circuitos en `PISTAS` y los coches en `CATS`, todo en `index.html`.
- La música (`sonidos/menu.mp3` y `sonidos/carrera.mp3`) y los efectos están hechos desde cero para este juego. La partitura está en `sonidos/musica.js`.
- La voz de radio de boxes es `sonidos/box.mp3`. Para poner otra, sustituye ese archivo por una grabación tuya con el mismo nombre (MP3 de 2 o 3 segundos).
- La conexión está en `fuente/red.js`. Tras cambiarla: `npm install && npm run red`.

## Licencias de terceros

Mira [LICENCIAS.md](LICENCIAS.md). Los circuitos, equipos, pilotos y anunciantes llevan nombres inventados. Juego no oficial, sin relación con ningún campeonato, circuito o marca.
