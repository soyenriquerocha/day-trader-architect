// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
// «node --test tests/» (con la carpeta) corre este archivo: carga todos los *.test.mjs de aquí en un solo proceso.
// «npm test» dentro de tests/ (node --test) los encuentra solos y no usa este archivo.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
for (const f of fs.readdirSync(aqui).filter((n) => n.endsWith(".test.mjs")).sort()) {
  await import(pathToFileURL(path.join(aqui, f)).href);
}
