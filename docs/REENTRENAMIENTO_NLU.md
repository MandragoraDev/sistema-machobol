# Reentrenamiento del NLU con conversaciones reales

Procedimiento para mejorar el asistente con las frases reales que no entendió. Se aplica cuando haya conversaciones de
clientes (después de la validación del 14 al 23 de diciembre y, luego, cada mes o cuando el informe de indicadores
muestre muchas frases no entendidas).

**Regla principal:** ninguna frase entra al entrenamiento sin la aprobación del responsable del proyecto. El asistente
de código propone; el responsable decide.

## 1. Exportar las frases no entendidas

En `backend` (lee la base de producción en una transacción de solo lectura):

```bash
npm run indicadores -- --desde 2026-12-14 --hasta 2026-12-23
```

Genera `backend/pruebas/resultados/no-entendidos-<desde>_<hasta>.csv`, fuera de git porque tiene mensajes de clientes.
Columnas:

| Columna | Contenido |
|---|---|
| Fecha | Cuándo escribió el cliente |
| Cliente (id interno) | Su número interno: el CSV no lleva teléfonos |
| Mensaje del cliente | La frase tal como la escribió |
| Tipo | **No entendido** (la confianza quedó bajo el umbral y el asistente lo registró en el momento) o **Asistente no disponible** (Rasa no respondió; no sirve para entrenar) |
| Intención detectada | La intención que el modelo consideró más probable, con su confianza (p. ej. «consultar_parques (0,31)») |
| Otras intenciones | La segunda y la tercera más probables |
| Durante | Si ocurrió dentro de un formulario: «cotización de portón» o «confirmación del pedido» |
| Intención propuesta | Vacía: la completa el paso 2 |
| Aprobada | Vacía: la completa el paso 3 |

## 2. Propuesta de intenciones

El asistente de código lee el CSV y, para cada frase de tipo **No entendido**, propone una de las intenciones de
`rasa_bot/domain.yml`, o «ninguna» si la frase no debe entrar al entrenamiento. Entran en «ninguna»:
- frases fuera del alcance del negocio;
- saludos con datos personales;
- mensajes vacíos o con un solo emoji;
- respuestas del cliente durante un formulario que sí se entendieron.

Muestra una tabla con la frase, la intención propuesta y por qué, y completa la columna «Intención propuesta» del CSV.

También quita los datos personales que la frase pudiera tener (nombres, teléfonos, direcciones exactas) y mantiene la
forma en que escribe el cliente: faltas de ortografía, abreviaturas, sin tildes. Esa variedad es la que mejora el
modelo.

## 3. Aprobación

El responsable revisa la tabla y, en el CSV:
- escribe **sí** en «Aprobada» en las filas que acepta;
- puede corregir la intención antes de aprobarla;
- deja vacías las que no acepta.

El CSV se puede editar en Excel; al guardar, conviene elegir «CSV UTF-8».

## 4. Agregar las frases aprobadas

En `rasa_bot`, primero en modo simulación:

```bash
.venv\Scripts\python scripts\agregar_ejemplos.py ruta\no-entendidos.csv --simular
.venv\Scripts\python scripts\agregar_ejemplos.py ruta\no-entendidos.csv
```

El script:
- agrega **solo** las filas con «sí» en «Aprobada», al final de los ejemplos de su intención en `data/nlu.yml`, sin
  tocar el resto del archivo;
- descarta las frases que ya existen en cualquier intención (sin distinguir mayúsculas, tildes ni signos) y las
  intenciones que no están en `domain.yml`, y dice por qué.

## 5. Reentrenar y validar

En `rasa_bot`:

```bash
.venv\Scripts\rasa data validate --fail-on-warnings
.venv\Scripts\rasa train
.venv\Scripts\rasa test nlu --cross-validation --folds 5 --out results\cv-AAAAMMDD
.venv\Scripts\python scripts\resumen_validacion.py results\cv-AAAAMMDD --anterior results\cv-ANTERIOR
.venv\Scripts\python -m unittest discover -s tests
```

- **Criterio de aceptación:** F1 ponderado de intenciones de **0,85 o más** en la validación cruzada de 5 particiones.
  - `resumen_validacion.py` lo comprueba y termina con error si no se cumple.
  - Con `--anterior` muestra cuánto subió o bajó cada intención respecto de la validación anterior.
- **Referencia:** el 2 de diciembre de 2026, el F1 era **0,918**, con 16 intenciones y 488 ejemplos. El 22 de
  diciembre, con las 4 intenciones de la solicitud de portón (20 intenciones y 547 ejemplos), es **0,888**
  (`results/cv-20261222`, la base para comparar con `--anterior`).
- **Si no se cumple, no se despliega.** Se revisan las frases agregadas (suelen ser ambiguas entre dos intenciones), se
  corrigen o se quitan, y se repite el paso 5.

## 6. Registrar y desplegar

1. **Commit:** `data/nlu.yml` y las cifras nuevas (F1, intenciones, ejemplos) en `PLAN_MACHOBOL.md` y en
   `docs/Actualizaciones_para_el_documento.md`. Los modelos y los resultados quedan fuera de git.
2. **Despliegue:** con `deploy/subir.sh`, que sube el modelo más reciente de `rasa_bot/models`.
3. **Comprobación:** escribir por WhatsApp algunas de las frases aprobadas y ver que el asistente ahora las entiende.
