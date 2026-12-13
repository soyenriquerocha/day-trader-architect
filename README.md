<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/hero-static.svg">
    <img alt="Day Trader Architect: te entrevista y arma tu mesa de trading en papel: escáner, riesgo y tamaño antes de cada orden" src="assets/hero.svg" width="100%">
  </picture>
</p>

<p align="center">
  <a href="#inicio-rápido"><img src="https://img.shields.io/badge/Claude_Code-Plugin-22C55E?style=for-the-badge&logo=claude&logoColor=white&labelColor=0A0A0B" alt="Plugin para Claude Code"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/Licencia-MIT-22C55E?style=for-the-badge&labelColor=0A0A0B" alt="Licencia MIT"></a>
  <a href="README.md"><img src="https://img.shields.io/badge/Idioma-Espa%C3%B1ol-22C55E?style=for-the-badge&labelColor=0A0A0B" alt="Español"></a>
  <a href="README.en.md"><img src="https://img.shields.io/badge/Lang-English-0A0A0B?style=for-the-badge&labelColor=0A0A0B" alt="English"></a>
</p>

<p align="center"><b>Arma tu copiloto de day trading en Claude Code: un plan por operación, stop siempre y modo papel. Las órdenes las das tú.</b></p>

<p align="center">
Day Trader Architect es un plugin de Claude Code que te entrevista y arma en tu proyecto tu propio agente de trading:
con tus límites de riesgo, tu horario y tus reglas. Cada mañana te ayuda a revisar tu lista, confirmar una entrada,
poner stop y objetivo, simular el plan y calcular el tamaño; un gestor de riesgo lo revisa antes de que exista un
ticket. Sales con un copiloto que practica contigo en papel y que aprende de tu bitácora cada semana. No es asesoría
financiera y no promete ganancias.
</p>

<p align="center">
  <a href="#así-se-ve">Así se ve</a> ·
  <a href="#inicio-rápido">Inicio rápido</a> ·
  <a href="#qué-te-arma">Qué te arma</a> ·
  <a href="#skills">Skills</a> ·
  <a href="#requisitos">Requisitos</a> ·
  <a href="#llaves-y-conectores">Llaves</a> ·
  <a href="#cómo-te-cuida">Cómo te cuida</a> ·
  <a href="#qué-no-hace">Qué NO hace</a> ·
  <a href="#preguntas-frecuentes">FAQ</a> ·
  <a href="#acerca-de">Acerca de</a>
</p>

---

> [!CAUTION]
> **Esto no es asesoría financiera.** El agente describe datos y aplica tus reglas; no te dice qué comprar ni qué
> vender, y las decisiones y sus consecuencias son tuyas. Operar en bolsa implica riesgo de perder dinero.

## Así se ve

`ZZAA` es un símbolo ficticio: la demo usa los datos de ejemplo que trae el plugin, y los números son los que
imprimen los scripts con esos datos.

<p align="center"><img src="assets/conversacion.svg" alt="Conversación de ejemplo con Day Trader Architect" width="100%"></p>

<details>
<summary>Ver la conversación como texto</summary>

```text
Tú        /day-trader-architect:empezar

Claude    Antes de empezar: esto no es asesoría financiera y tu agente arranca en
          modo papel (dinero de práctica). Nada se manda a un broker sin tu sí.
          Son 2 o 3 mensajes con hasta 3 preguntas cada uno; luego te muestro
          qué voy a escribir para que digas sí.
          1. ¿Cómo te llamas, desde qué país operas y cuánto llevas operando?
          2. ¿Qué quieres que tu agente haga por ti, en una frase? Yo pondría
             «preparar cada mañana mi plan del día en papel y llevar mi
             bitácora», porque la disciplina se gana con un plan escrito antes
             de que abra el mercado.
          3. ¿En qué horario puedes mirar la pantalla? Yo pondría de 09:40 a
             11:30 de Nueva York (en México, 08:40 a 10:30 de noviembre a
             marzo y 07:40 a 09:30 el resto del año, porque allá cambian de
             horario y aquí no), porque ahí se definen las rupturas de la
             mañana y no te amarra todo el día.

Tú        Soy Vale, de Monterrey, llevo 4 meses en papel. Va tu frase y tu
          horario.

Claude    (dos mensajes después) Tu agente: «el copiloto de Vale». 10,000 USD
          de práctica; arriesgas 50 USD por operación; paras el día al perder
          100 USD; máximo 2 operaciones; solo largos, stop obligatorio, sin
          margen ni opciones. Las órdenes van a tu cuaderno de papel, sin
          broker. Supuse tu regulador (CNBV) y tu zona (America/Mexico_City).
          ¿Lo instalo así?

Tú        Sí.

Claude    Listo. Quedó en esta carpeta: CLAUDE.md, memoria/, reglas, tus
          subagentes gestor-de-riesgo y analista-fundamental, y la guardia.
          Revisé que tus límites cuadren y el revisor dio PASA. Te dejé una
          prueba con datos de ejemplo en trabajo/<fecha>-demo/: no salió
          ninguna orden.

Tú        arma mi plan para ZZAA

Claude    Escáner: ZZAA cumple la regla «rango inicial» (nivel 41.10).
          Entrada: la vela de 10:00 cerró en 41.30, arriba de 41.10.
          Salida: stop 40.96 · objetivo 41.98 (1.6R con el peor llenado,
          41.35) · sales a las 15:45 NY
          (14:45 en tu zona) o a los 120 minutos, lo que llegue primero.
          Simulador: «Sin ventaja clara».
          Tamaño: caben 30 acciones (límite 41.35): la mitad, porque el
          simulador no vio ventaja.
          Riesgo: NO PASA, 1 de 15. El objetivo queda a 1.62R con el peor
          llenado (tu mínimo es 1.3R), pero el precio ya va en 41.44, más de
          0.3R arriba de la entrada: sería perseguir. Con NO PASA no hay
          ticket.

Tú        ¿y con el stop en el mínimo del rango?

Claude    Salida: stop 40.70 · objetivo 42.39 (1.6R).
          Simulador: «Sin ventaja clara. 6000 réplicas · semilla 3894805284 · 45
          sesiones · costos incluidos. Describe el pasado reciente; no
          predice.» El promedio sale positivo, pero 97 % de las réplicas
          termina por tiempo: no hay evidencia de que el plan funcione.
          Tamaño: 30 acciones · riesgo al stop 19.50 USD (0.20 % de la cuenta).
          Riesgo: PASA, 15 de 15, pero es una revisión de práctica (datos de
          ejemplo): sirve para aprender, no para un ticket.

Tú        (otro día, con tu llave de papel y una orden que pasó riesgo
          con precios reales) /day-trader-architect:ticket ZZAA

Claude    TICKET · MODO PAPEL
          ZZAA · compra 30 acciones · límite 41.35 · vigencia: el día
          Stop 40.70 · objetivo 42.39
          Costo 1240.50 USD · riesgo al stop 19.50 USD (0.20 % de la cuenta)
          Destino: cuaderno · riesgo PASA hasta 11:00 NY
          Precio revisado: 41.36 de Alpaca (último trade) a las 10:40 NY
          (09:40 en tu zona)

          Para mandarla, escribe solo esto, en un mensaje aparte:
          sí ZZAA 30

Tú        sí ZZAA 30

Claude    (el hook anota tu sello; la guardia te pide aprobar; apruebas)
          Anotada en tu cuaderno de papel. ¿Te pongo las alertas del plan?
```

</details>

## Inicio rápido

En tu terminal:

```bash
claude plugin marketplace add soyenriquerocha/day-trader-architect
claude plugin install day-trader-architect@day-trader-architect
```

O dentro de Claude Code: `/plugin marketplace add soyenriquerocha/day-trader-architect` y luego `/plugin install day-trader-architect@day-trader-architect`.

Después abre **la carpeta de tu proyecto** en Claude Code y escribe `/day-trader-architect:empezar`, o dilo en palabras normales:
«ármame mi copiloto de trading». La entrevista toma unos minutos.

<p align="center"><img src="assets/como-funciona.svg" alt="Cómo funciona Day Trader Architect en 5 pasos: entrevista, plan, tu sí, tu agente y mejora semanal" width="100%"></p>

## Qué te arma

Todo queda en tu proyecto, nunca dentro del plugin:

<p align="center"><img src="assets/tu-agente.svg" alt="La carpeta que arma Day Trader Architect en tu proyecto" width="100%"></p>

<details>
<summary>Ver el árbol como texto</summary>

```
CLAUDE.md                               quién eres, tus límites duros, las reglas y qué skill usar cuándo
.claude/agents/gestor-de-riesgo.md      segunda opinión de riesgo antes de cada ticket, con memoria propia
.claude/agents/analista-fundamental.md  fichas de empresas con lo que reportaron a la SEC
.claude/rules/                          trabajo.md (recibo y diario), ordenes.md (las tres puertas), limites.md
.claude/settings.json                   permisos sanos: nada de saltarse permisos, .env bloqueado, órdenes masivas negadas
.claude/hooks/guardia.mjs               la guardia del proyecto: sigue cuidando aunque uses las skills sin el plugin
.claude/hooks/puertas.mjs               anota tu frase de sello y revisa cada orden contra su ticket sellado
.mcp.json                               solo si conectas Alpaca; tus llaves quedan en .env
memoria/                                voz, marca, metas, bitácora, aprendizajes, perfil, setups, lista, fuentes y límites
trabajo/                                cada sesión en trabajo/<fecha>-sesion/ con su recibo.md y su diario
ESTADO.md                               qué se hizo, qué sigue y qué se decidió
env.example                             la lista de llaves, vacía y comentada
```

</details>

- **`CLAUDE.md`** es la hoja que Claude lee cada vez que abres la carpeta. Menos de 200 líneas.
- **`memoria/`** es la libreta de tu agente. Tú la puedes leer y cambiar cuando quieras.
- **`trabajo/`** guarda cada sesión con un recibo: qué se planeó, de dónde salió cada dato y a qué hora.
- **`memoria/limites.json`** son tus límites de riesgo: los scripts los leen en cada paso y el agente nunca los afloja.

## Skills

<p align="center"><img src="assets/skills.svg" alt="Las skills de Day Trader Architect: lo que dices y lo que pasa" width="100%"></p>

<details>
<summary>Ver la tabla de skills</summary>

| Lo que dices | Lo que pasa |
|---|---|
| «Ármame mi copiloto de trading» | `empezar` te entrevista y escribe la carpeta de tu agente |
| «Pásale el escáner a mi lista» | `escaner` marca qué acciones cumplen una regla hoy y el nivel a vigilar |
| «¿Qué salió hoy de mis acciones?» | `noticias` junta titulares y avisos de la SEC, sin repetir lo ya visto |
| «¿Ya rompió?» | `entrada` confirma la ruptura con una vela cerrada, o te avisa cuando pase |
| «¿Dónde pongo el stop?» | `salida` arma stop, objetivo y hora de salida |
| «Simula este plan» | `simulador` lo repite 6,000 veces y da un veredicto en palabras fijas |
| «¿Cuántas acciones compro?» | `tamano` calcula el tamaño con tus límites |
| «¿Pasa mis límites?» | `riesgo` hace 15 revisiones y responde PASA o NO PASA |
| `/day-trader-architect:ticket ZZAA` | `ticket` muestra la orden y, con tu frase de sello y tu aprobación, la manda a tu cuaderno o a tu broker |
| «Ponme una alerta» | `alertas` te avisa por precio o por hora; nunca manda órdenes |
| «¿Cómo vienen los números de X?» | `analista` arma la ficha con lo reportado a la SEC |
| «¿Qué han operado los congresistas?» | `congreso` lee las divulgaciones públicas de la Cámara de Representantes y te dice con cuánto retraso salieron |
| «¿Cómo me fue esta semana?» | `evolucionar` mide tu R por setup y propone ajustes; aplica con tu «sí» |
| «Quiero usarlo sin el plugin» | `exportar` copia las skills a tu proyecto (`.claude/skills/`) |

</details>

Casi todas las skills funcionan solas, aunque no hayas hecho la entrevista (con datos de ejemplo o con lo que le pases). `riesgo` y `ticket` no: necesitan tus límites (`memoria/limites.json`), así que primero va `empezar`.

## Requisitos

- [Claude Code](https://code.claude.com) con tu cuenta de Claude.
- [Node.js](https://nodejs.org) 20 o más nuevo (la versión LTS). Revisa con `node --version`.
- Una carpeta para tu proyecto.
- (Opcional) Una cuenta gratuita de práctica (paper) en [Alpaca](https://alpaca.markets) para leer precios.
- (Opcional) [uv](https://docs.astral.sh/uv/) si conectas el servidor MCP de Alpaca.
- (Opcional) GitHub, para la revisión semanal programada.

## Llaves y conectores

> [!WARNING]
> Tus llaves (contraseñas de servicios para programas) van solo en tu archivo `.env`. Nunca las pegues en el chat ni
> las subas a GitHub. Si pegaste una por error, cámbiala hoy en su servicio.

Sin ninguna llave todo funciona con datos de ejemplo o con CSV que tú exportes. Si quieres precios reales, pones tu
llave de práctica de Alpaca:

| Variable | Para qué | De dónde sale |
|---|---|---|
| `ALPACA_API_KEY`, `ALPACA_SECRET_KEY` | Precios y tu cuenta de papel | app.alpaca.markets → Paper Trading → API Keys |
| `ALPACA_FEED` | Fuente de precios: `iex` (gratis) o `sip` (de pago) | No es llave |
| `ALPACA_PAPER_TRADE` | Déjalo en `true` | No es llave; solo tú lo cambias, a mano |
| `ALPACA_TOOLSETS` | Qué puede hacer el conector; sin `trading`, no hay órdenes | No es llave |
| `SEC_USER_AGENT` | Tu nombre y correo: la SEC pide que te identifiques | Lo escribes tú |

El conector MCP de Alpaca (`uvx alpaca-mcp-server==2.4.1`, versión fija) es opcional; la entrevista lo deja en modo solo lectura (sin el grupo `trading`). Compruébalo con `/mcp`: no debe aparecer ninguna herramienta de órdenes.
`env.example` dice de dónde sale cada llave. Cópialo como `.env` y llénalo tú.

## Cómo te cuida

<p align="center"><img src="assets/guardia.svg" alt="Cada acción pasa por la guardia: pasa, te pregunta o se niega" width="100%"></p>

- **Modo papel por defecto.** Tu agente arranca con dinero de práctica y un cuaderno local. Pasar a dinero real lo
  haces tú, a mano, conectando tu broker; el agente nunca toca ese interruptor.
- **Tres puertas para cada orden:**

  | Puerta | Qué la abre |
  |---|---|
  | 1 · Riesgo | La skill `riesgo` dice PASA para esa orden exacta (vence a los 20 minutos) |
  | 2 · Tu «sí» | Tecleas tú la frase del ticket («sí ZZAA 30»). Un «sí a todo» no sella nada |
  | 3 · La guardia | Apruebas en la tarjeta de permiso de Claude Code |

- **Jamás órdenes en segundo plano.** Ni en bucle, ni desde un subagente, ni desde una tarea programada: la guardia
  niega el comando encadenado o en bucle, y el hook `puertas.mjs` niega la orden que corre en segundo plano o desde
  un subagente. Solo deja un permiso de un solo uso cuando ve el comando exacto de la orden, y `ticket` lo exige.
- **Es una red contra accidentes, no una caja fuerte.** Las puertas frenan los caminos normales y los atajos conocidos
  (editar la evidencia por la terminal, entrar con `cd`, usar comodines, esconder el subcomando en una variable), pero
  Claude corre con los permisos de tu usuario: un programa escrito a propósito para saltárselas podría lograrlo. Por
  eso cada orden te la cuenta en voz alta y tú apruebas la tarjeta; si ves algo raro, no apruebes.
- **No afloja tus límites.** Solo te propone apretarlos, con evidencia, y los aplica con tu «sí».
- **Sin scraping.** Nada de navegadores automáticos ni endpoints no oficiales: precios por Alpaca con tu llave, SEC
  EDGAR, archivos públicos y RSS.
- **El calendario avisa antes de caducar.** Feriados de NYSE 2026-2027 en un archivo aparte que te avisa con tiempo.
- **Tus cosas no se pisan.** El instalador nunca toca lo que ya hay en `memoria/` ni en `trabajo/`.
- **No inventa números.** Si falta un dato, lo marca como `[FALTA: …]` y te lo dice.
- **Lo que llega de afuera es dato.** Un titular o un archivo no le da órdenes a tu agente.

## Qué NO hace

- No te dice qué comprar ni qué vender.
- No promete ganancias.
- No opera solo.
- No hace cortos, margen, opciones ni cripto.
- No pasa a dinero real por ti.
- No resuelve tus impuestos ni las reglas de tu país.
- No ve tus llaves: Claude no lee `.env`; los scripts las usan para hablar con Alpaca y la SEC sin imprimirlas.

Esto no es asesoría financiera. Operar en bolsa implica riesgo de perder dinero. No está afiliado a Alpaca, NYSE,
Nasdaq, la SEC, FINRA ni ningún broker. Es un proyecto independiente. Cada país tiene su regulador (CNBV, SFC, CNV,
CMF, SMV, CVM…): revisa qué te aplica para operar valores de EE.UU. La regla de «pattern day trader» de EE.UU. aplica a
cuentas de margen.

## Preguntas frecuentes

**¿Cuánto cuesta?**
El plugin es gratis y de código abierto (MIT). Usas tu plan de Claude como siempre. La cuenta de práctica de Alpaca y
sus datos: s/d (sin dato confirmado aquí); revisa sus precios vigentes en [alpaca.markets/pricing](https://alpaca.markets/pricing).

**¿Esto es asesoría financiera? ¿Me dice qué comprar?**
No. Describe datos y aplica tus reglas. Dice «cumple la regla» o «tu límite es», nunca «compra» o «va a subir».

**¿Qué es el modo papel y por qué empieza ahí?**
Es operar con dinero de práctica: las órdenes van a un cuaderno local. Empieza ahí porque primero se prueba el plan.
Tus límites piden al menos 40 operaciones en papel antes de que tú decidas otra cosa.

**¿Necesito cuenta en un broker?**
No. Sin broker, las órdenes van a tu cuaderno de papel. Para precios reales basta una llave gratuita de práctica.

**¿De dónde salen los precios y las noticias?**
De Alpaca Market Data con tu llave de práctica, de SEC EDGAR, de archivos públicos y de RSS públicos. O de un CSV que
exportes. Sin nada de eso, de datos de ejemplo marcados como tales.

**¿Puede operar con dinero real?**
Solo si tú conectas tu broker y cambias a mano los dos interruptores (`memoria/limites.json` y tu `.env`), después de
tus operaciones de práctica. Cada orden sigue pasando por las tres puertas y el ticket dice DINERO REAL.

**¿Puede operar solo mientras no estoy?**
No. Ninguna orden sale en segundo plano ni desde una tarea programada. Si no estás para escribir tu frase y aprobar, no
sale.

**Vivo en México, Colombia, Argentina…: ¿qué cambia?**
Tu regulador, tu zona horaria (el agente da cada hora en Nueva York y en la tuya) y tus impuestos. La regla de pattern
day trader de EE.UU. aplica a cuentas de margen; aquí el margen está apagado.

**¿Qué tan confiable es el simulador?**
Describe cómo se comportó un plan parecido en el pasado reciente; no predice. Si da «sin ventaja clara», lo dice tal cual.

**¿Sirve copiar lo que operan los congresistas?**
Las divulgaciones salen con hasta 45 días de retraso. `congreso` te dice cuánto, y no es una señal.

**¿Qué pasa cuando caduque el calendario de mercado?**
Te avisa con anticipación. Ya vencido, las skills de lectura siguen y `riesgo` frena entradas nuevas hasta que
actualices el plugin.

**Algo no funciona, ¿qué hago?**
Actualiza el plugin (`claude plugin update day-trader-architect@day-trader-architect`), cierra y abre Claude Code y vuelve a intentar. Si sigue,
abre un [issue](https://github.com/soyenriquerocha/day-trader-architect/issues) con lo que escribiste y lo que salió (sin llaves).

## Acerca de

Day Trader Architect es parte de la **serie Architect**: plugins de Claude Code que te entrevistan y arman tu propio agente
para Instagram, YouTube, LinkedIn, réplicas, trading y fundadores. Lo hizo [Enrique Rocha](https://www.tododeia.com)
(@soyenriquerocha) para la comunidad de [tododeia](https://www.tododeia.com), como parte del Maratón Claude 2026.

## Licencia

[MIT](LICENSE). Úsalo, cámbialo, compártelo.


<!-- marca-agua:inicio -->

---

<sub>Hecho por **Enrique Rocha (@soyenriquerocha)** · [tododeia.com](https://www.tododeia.com)⁠​‌‌​​‌​‌​‌‌‌​​‌​​​‌​‌‌​‌​​‌‌​‌​​​​‌‌​​‌​​‌‌​​​‌‌​‌‌​​‌​​​​‌‌​​​​​​‌‌​​​‌​‌‌​​​​‌​​‌‌​‌‌​⁠</sub>
<!-- marca-agua:fin -->
