<!-- Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com -->
# Formatos de congreso

## El índice anual de la Cámara

El sitio de la Secretaría de la Cámara (disclosures-clerk.house.gov) publica, dentro de su carpeta `public_disc`,
un archivo anual `financial-pdfs/<AAAA>FD.zip` con un XML: un registro por documento presentado en el año, con tipo de
aviso, fecha de presentación, número de documento, distrito y el nombre como aparece en el registro público. El script
se queda solo con los avisos periódicos de operaciones (tipo `P`).

El PDF de cada aviso vive en la misma carpeta pública, bajo `ptr-pdfs/<AAAA>/<número>.pdf`.

El ZIP se abre con un lector propio (directorio central + `zlib.inflateRawSync`), sin programas externos.

## Estado: `trabajo/estado/congreso.json`

`{ "v": 1, "vistos": ["20260001", …], "docs": { "20260001": { "anio": 2026, "fecha_aviso": "AAAA-MM-DD" } },
"ultima_revision": "AAAA-MM-DD" }`. `nuevas` agrega aquí lo que muestra, para no repetirlo mañana; `bajar` usa `docs`
para saber de qué año es cada PDF.

## `doc-<número>.json` (lo escribe Claude al leer el PDF)

```json
{
  "v": 1,
  "doc": "20260001",
  "camara": "representantes",
  "fecha_aviso": "2026-11-20",
  "filas": [
    {
      "quien": "conyuge",
      "activo": "Zeta Zafiro Corp - acciones comunes",
      "simbolo": "ZZAC",
      "tipo": "compra",
      "fecha_operacion": "2026-10-09",
      "fecha_aviso": "2026-11-20",
      "monto_min": 1001,
      "monto_max": 15000,
      "es_opcion": false,
      "notas": ""
    }
  ]
}
```

| Campo | Valores |
|---|---|
| `quien` | `titular`, `conyuge`, `dependiente`, `conjunta` |
| `tipo` | `compra`, `venta`, `venta-parcial`, `canje` |
| fechas | `AAAA-MM-DD` |
| `monto_min`, `monto_max` | enteros en USD, el rango tal como viene en el aviso; `monto_min` ≤ `monto_max` |
| `simbolo` | el que trae el aviso, o `null` si no trae |
| `es_opcion` | `true` si es una opción u otro derivado |

## Lo que agrega `validar`

En cada fila: `dias_hasta_divulgar` (días entre la operación y el aviso), `tardia` (`true` si pasa de 45) y
`toca_tu_lista` (`true` si el símbolo está en `memoria/lista-base.txt` o en `trabajo/estado/cartera.json`). En el
documento: `validado_el`. Si hay errores de esquema, no escribe nada y sale con 1 con la lista de errores.

## Informes del Senado

La persona los baja del sitio oficial tras aceptar sus condiciones y te pasa el archivo. Escribes el JSON con el
mismo formato, `"camara": "senado"` y un número propio de 10 dígitos: `9` + la fecha `AAAAMMDD` + un consecutivo
(`doc-9202611200`): así el nombre del archivo nunca lleva el nombre de nadie.
