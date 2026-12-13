<!-- Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com -->
# Glosario corto

Para explicar cada término la primera vez que aparece. La idea de fondo: armas un equipo. El agente es tu asistente
principal, la memoria es su libreta, las reglas son el reglamento de la oficina y la guardia es el portero.

| Término | En llano |
|---|---|
| Agente | Claude con instrucciones, memoria y reglas tuyas para un trabajo: tu asistente de trading |
| Subagente | Un ayudante del agente con una sola tarea; trabaja aparte y le entrega el resultado |
| Skill | Una receta guardada: pasos que Claude sigue cuando pides algo parecido |
| Plugin | El paquete que instalas en Claude Code con las skills, la guardia y la plantilla |
| `CLAUDE.md` | La hoja de instrucciones que Claude lee cada vez que abres la carpeta |
| Memoria (`memoria/`) | La libreta del agente: tu voz, tu marca, tus metas, qué se hizo y qué se aprendió |
| `@memoria/voz.md` | Una línea en `CLAUDE.md` que mete ese archivo entero en lo que Claude lee al empezar |
| Bitácora | El diario: una línea por pieza aprobada y cómo le fue |
| Aprendizaje | Algo que ya sabemos que funciona o no, con números y de dónde salieron |
| Regla con `paths:` | Una regla que solo se carga cuando Claude toca ciertos archivos (por ejemplo, `trabajo/**`) |
| Hook | Un programa que corre solo antes o después de cada acción de Claude |
| Guardia | El hook del plugin que frena lo que tiene efecto afuera (publicar, mandar, gastar) hasta que digas «sí» |
| Permisos | Lo que Claude puede hacer sin preguntarte; aquí casi todo pregunta |
| Saltarse permisos (bypass) | Un modo donde Claude no pregunta nada. Tu agente lo tiene apagado |
| Conector (MCP) | Un enchufe para que Claude lea o use otro servicio con tu cuenta |
| Llave de API | La contraseña de un servicio para programas. Va en `.env`, nunca en el chat |
| `.env` / `env.example` | Tu llavero privado y la lista de etiquetas sin llaves (esa sí se comparte) |
| Borrador | La versión para que revises. Nada sale de tu compu sin tu «sí» |
| Recibo (`recibo.md`) | La nota de cada entrega: qué es, de dónde salió cada dato, qué falta |
| `[FALTA: …]` | Un hueco a propósito: falta un dato que no se inventa |
| Scraping | Un robot que abre páginas y copia datos. Aquí no se usa |
| `ESTADO.md` | Dónde va el proyecto: qué se hizo, qué sigue, qué se decidió |
| Respaldo (`.respaldo/`) | Copia de un archivo antes de cambiarlo, por si quieres volver atrás |
| Salir con 0 | La forma en que un programa dice «todo bien». Otro número es «algo falló» |
| s/d | Sin dato: no se pudo comprobar, y se dice por qué |

## Términos de trading
| Término | En llano |
|---|---|
| R | Cuánto ganaste o perdiste medido en veces lo que arriesgaste. Arriesgas 50 y ganas 80: +1.6R |
| Stop | El precio donde sales si la idea salió mal. Aquí es obligatorio y una vez dentro solo se mueve a favor |
| Objetivo | El precio donde tomas la ganancia que planeaste |
| Modo papel | Operar con dinero de práctica: las órdenes van a tu cuaderno local o a una cuenta de prueba, no a tu dinero |
| Rango inicial | Lo más alto y lo más bajo de la primera media hora del mercado (de 9:30 a 10:00 en Nueva York) |
| ATR | Cuánto se mueve una acción en un día normal, en promedio. Sirve para poner stops a su medida |
| Deslizamiento | La diferencia entre el precio que querías y el que de verdad te tocó |
| Sello | La frase exacta que escribes tú («sí ZZAA 30») para aprobar ESA orden. Un «sí a todo» no sella nada |
