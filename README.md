# Scratchpad (web)

Versión web de [Scratchpad](https://github.com/leonardoramirezr/mac-scratchpad): un bloc de
notas minimalista a pantalla completa. Es HTML, CSS y JavaScript puros, sin frameworks, sin
dependencias y sin paso de compilación.

- El texto se guarda en `localStorage` a cada pulsación.
- **Center** limita el texto a 1000 px de ancho y lo centra.
- **Markdown** muestra el texto renderizado: encabezados, negrita, cursiva, código en línea y
  en bloque, citas, listas, enlaces, tablas y líneas horizontales.
- El engranaje abre los ajustes: tamaño de letra (10–32 px) y números de línea.
- Al llevar el puntero al borde izquierdo de la ventana aparece la tabla de contenidos; un
  clic en un encabezado lleva hasta él.

## Archivos

```
index.html   la página
style.css    estilos, temas claro y oscuro y fuentes
app.js       editor, parser de Markdown, tabla de contenidos y ajustes
fonts/       IBM Plex Sans e IBM Plex Mono (.ttf) y su licencia (OFL.txt)
.nojekyll    hace que GitHub Pages sirva los archivos tal cual, sin pasar por Jekyll
```

## Probar en local

Sirve la carpeta con cualquier servidor estático (abrirla como `file://` puede bloquear las
fuentes) y visita <http://localhost:8000>:

```bash
python3 -m http.server 8000
```

## Publicar en GitHub Pages (Deploy from a branch)

1. Sube los archivos a la rama `main`, en la raíz del repositorio.
2. En el repositorio, abre **Settings → Pages**.
3. En **Build and deployment → Source**, elige **Deploy from a branch**.
4. En **Branch**, elige `main` y la carpeta `/ (root)`, y pulsa **Save**.
5. Al cabo de uno o dos minutos la página está en
   `https://<usuario>.github.io/<repositorio>/`; para este repositorio,
   <https://leonardoramirezr.github.io/web-scratchpad/>. La pestaña **Actions** muestra el
   progreso del despliegue (`pages-build-deployment`).

Cada push a `main` vuelve a publicar la página. Todas las rutas son relativas, así que
funciona igual en la raíz de un dominio que en la subruta de un repositorio.

## Dónde quedan las notas

La nota y los ajustes se guardan en el `localStorage` del navegador, con claves que empiezan
por `scratchpad.`. Son por navegador y por origen: no se sincronizan entre dispositivos y se
pierden si se borran los datos del sitio. Las pestañas abiertas del mismo navegador se
mantienen al día entre sí.

## Fuentes

IBM Plex Sans (de la app de macOS) e IBM Plex Mono (de la
[release `@ibm/plex-mono@1.1.0`](https://github.com/IBM/plex/releases)), ambas con la
licencia SIL Open Font License 1.1, incluida en [`fonts/OFL.txt`](fonts/OFL.txt).
