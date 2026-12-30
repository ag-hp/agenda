# Agenda

![HTML5](https://img.shields.io/badge/HTML5-E0407F?style=for-the-badge&logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-C92C6B?style=for-the-badge&logo=css&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-A8437A?style=for-the-badge&logo=javascript&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-8E1B4D?style=for-the-badge&logo=typescript&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-F285AC?style=for-the-badge&logo=pwa&logoColor=white)

![Supabase](https://img.shields.io/badge/Supabase-E0407F?style=flat-square&logo=supabase&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-C92C6B?style=flat-square&logo=postgresql&logoColor=white)
![Deno](https://img.shields.io/badge/Deno-A8437A?style=flat-square&logo=deno&logoColor=white)
![OpenAI](https://img.shields.io/badge/OpenAI-8E1B4D?style=flat-square)
![Google Calendar](https://img.shields.io/badge/Google_Calendar-F285AC?style=flat-square&logo=googlecalendar&logoColor=white)
![Google Fonts](https://img.shields.io/badge/Google_Fonts-E0407F?style=flat-square&logo=googlefonts&logoColor=white)
![Apple Books](https://img.shields.io/badge/Apple_Books-C92C6B?style=flat-square&logo=apple&logoColor=white)
![Google Books](https://img.shields.io/badge/Google_Books-A8437A?style=flat-square&logo=google&logoColor=white)
![Open Library](https://img.shields.io/badge/Open_Library-8E1B4D?style=flat-square&logo=internetarchive&logoColor=white)
![Project Gutenberg](https://img.shields.io/badge/Project_Gutenberg-F285AC?style=flat-square)
![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-E0407F?style=flat-square&logo=githubactions&logoColor=white)
![GitHub Pages](https://img.shields.io/badge/GitHub_Pages-C92C6B?style=flat-square&logo=githubpages&logoColor=white)
[![Publicar Agenda](https://github.com/ag-hp/agenda/actions/workflows/pages.yml/badge.svg)](https://github.com/ag-hp/agenda/actions/workflows/pages.yml)

Agenda personal en rosa para organizar los días, tomar notas y llevar una biblioteca.

**[Abrir la agenda](https://ag-hp.github.io/agenda/)**

## Qué puedes hacer

- **Inicio.** La hora y la fecha de hoy en el centro, sobre un cielo rosa, con lo que llevas hecho hoy, lo que viene en los próximos treinta días, las últimas notas y el libro que estás leyendo. Escribe «17:30 Dentista» para apuntar algo con su hora.
- **Calendario.** Eventos con hora, tipo, detalles y repetición. Puedes marcarlos como hechos, editarlos y ver los festivos nacionales de cualquier año. También muestra los eventos de Google Calendar.
- **Notas.** Carpetas, notas fijadas, búsqueda, vista de lista o galería, títulos y formato, listas de comprobación, tablas, fotos y dibujo a mano con notas adhesivas. Lo que eliminas queda en la papelera hasta que tú la vacíes.
- **Libros.** Una estantería con libros en 3D que puedes girar, estrellas, estado de lectura, página por la que vas, comentarios y un objetivo anual. Busca en varios catálogos a la vez, pregunta a la IA con tus palabras o añade un libro a mano.

Se adapta al móvil, a la tablet y al ordenador, en vertical y en horizontal.

## Tenerla en la pantalla de inicio

Pulsa **Crear acceso directo** al entrar o en **Cuenta**. La agenda se abre desde su icono, a pantalla completa y también sin conexión.

- **Android.** Se instala con un toque desde Chrome, Edge o Samsung Internet. En otros navegadores, usa su menú y **Añadir a pantalla de inicio**.
- **iPhone y iPad.** En Safari, toca **Compartir > Añadir a pantalla de inicio**. Apple no permite hacerlo con un botón. El acceso directo guarda sus datos aparte de Safari, así que entra con una cuenta para verlos en los dos sitios.
- **Ordenador.** Se instala desde Chrome o Edge, o con **Archivo > Añadir al Dock** en Safari.

## Sincronización

Con una cuenta, los datos se sincronizan entre dispositivos. Sin cuenta, se guardan solo en el navegador. En **Cuenta** puedes descargar una copia de todo e importarla en otro sitio.

## Cómo se protegen los datos

- **Los datos no están en la web.** Viven en la cuenta de cada persona, así que publicar una versión nueva no los toca.
- **Solo se envía lo que cambia.** Cada nota, evento o libro se combina con lo que ya hay en la cuenta. Si la misma nota se edita en dos dispositivos a la vez, se conservan los dos textos.
- **Sin conexión no se pierde nada.** Los cambios esperan en el dispositivo y se suben al volver a entrar.
- **Copias automáticas.** Cada dispositivo guarda hasta 30 copias de la cuenta. Se recuperan en **Cuenta > Copias automáticas**, y recuperar nunca borra.

## Publicar una actualización

Al pasar cambios a `main`, GitHub ejecuta las pruebas y publica la web solo si pasan. Quien tenga la agenda abierta verá un aviso para actualizar. Para una versión nueva, cambia `APP_VERSION` en `js/core.js` y crea una release con el mismo número.

Los datos guardados deben seguir abriéndose siempre: añade campos nuevos, pero no cambies ni quites los que existen.

## Desarrollo

No hay que instalar ni compilar nada. Desde la raíz del repositorio:

```bash
python3 -m http.server 8000
```

Abre <http://localhost:8000/> y pulsa **Usar sin cuenta**.

Las pruebas de sincronización necesitan Node 20 o posterior:

```bash
node --test
```

| Carpeta | Contenido |
| --- | --- |
| `index.html` | Estructura e iconos |
| `css/` | Un archivo por pantalla; los colores están al principio de `app.css` |
| `js/` | `sync` (sincronización sin pérdidas), `core` (utilidades y navegación), `calendar`, `google-calendar`, `notes`, `drawing`, `books`, `home`, `account` e `install` (acceso directo y teclado del móvil) |
| `supabase/` | Función de búsqueda de libros con IA y su migración |

`local.html`, `prueba-cuentas.html` y `portada.html` solo redirigen, para que sigan funcionando los enlaces antiguos.

### Búsqueda con IA

GitHub Pages publica la web, pero no la función del servidor. Después de cambiar `supabase/functions/books-web-search`, despliégala:

```bash
npx supabase functions deploy books-web-search --project-ref bymtsaeszjjgbcnqsrib
```

Necesita el secreto `OPENAI_API_KEY`. Cada cuenta tiene 8 búsquedas con IA al día y hay 40 en total; el límite está en la migración.
