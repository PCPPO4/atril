# Atril

App para aprender piano desde cero con bandas sonoras. Funciona en el navegador (iPad, iPhone, Windows), escucha el teclado por el micrófono, no usa cuentas ni servicios de pago y guarda todo en el dispositivo.

## Abrirla en el iPad

Abre <https://pcppo4.github.io/atril/> en Safari y pulsa Compartir, «Añadir a pantalla de inicio». Después de la primera carga funciona sin conexión.

El progreso pertenece a cada dirección y a cada dispositivo. Para pasarlo de un sitio a otro: Ajustes, «Exportar copia» y «Recuperar».

### Desde un PC, para probar cambios

Con el iPad en la misma wifi:

```powershell
npm run ipad
```

La terminal muestra la dirección y un código QR. Safari avisará de que la conexión no es privada, porque el certificado lo crea el propio PC: «Mostrar detalles» y «visitar este sitio web».

### Publicar cambios

```powershell
npm run publicar
```

Comprueba, compila y sube `dist/` a la rama `gh-pages`.

## Primer uso

1. Calibra con tu teclado (dos minutos). El iPad en el atril, sonido de piano, sin acompañamiento, volumen medio.
2. Ajustes, «Comprobar lo que oye», para ver qué notas reconoce.
3. Empieza por Curso, o por Canciones, «Importar» con un MIDI o MusicXML. Los arreglos de «piano solo» salen mucho mejor que los de orquesta.

## Límites conocidos

- Las voces cerca del dispositivo pueden tomarse por notas equivocadas.
- Los acordes graves y muy densos son lo más difícil de oír. Una duda no cuenta como fallo.
- La app oye las notas, pero no ve los dedos ni la postura.
- Buena parte del catálogo son transcripciones de voluntarios convertidas de forma automática. Las marcadas como «Revisadas» están comprobadas.
- No convierte audio ni PDF en partitura.

## Desarrollo

| Orden | Para qué |
| --- | --- |
| `npm run dev` | Servidor de desarrollo |
| `npm test` | Pruebas de partituras, motor, sesión y contenidos |
| `npm run build` | Comprobar tipos y compilar en `dist/` |
| `npm run medir` | Aciertos del detector con sonidos reales y de teclado barato |
| `npx tsx tools/simular.ts real` | Alguien toca las piezas propias: acusaciones falsas y errores señalados |
| `npx tsx tools/medir-ruidos.ts` | Ruidos domésticos |
| `npx tsx tools/e2e-*.ts` | Recorridos en navegador (necesitan `npm run servir` y Chrome) |

`src/core` no depende del navegador: `dsp` (detector), `score` (partituras), `matcher` (qué se esperaba y qué sonó) y `coach` (plan y progreso). `src/ui` son las pantallas y `src/content` el curso.

## Licencias

- Sonido de piano: Salamander Grand Piano, de Alexander Holm, CC BY 3.0.
- Catálogo: Mutopia Project; la fuente y la licencia de cada pieza figuran en su ficha. Las piezas convertidas conservan la licencia de la original.
- Tipografías: Old Standard TT y Atkinson Hyperlegible.
- No se incluye ninguna canción con derechos de autor.
