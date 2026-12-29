# rasa_bot

Asistente virtual de WhatsApp de MACHOBOL (Rasa Open Source 3.6). Entiende al cliente, recoge los datos de la
cotización y pide al backend todo lo que tenga que ver con el negocio. Nunca calcula precios ni toca la base de datos.

```
WhatsApp → backend /api/webhooks/whatsapp → Rasa :5005 (canal REST) → servidor de acciones :5055 → backend /api/internal/*
```

| Archivo | Contenido |
|---|---|
| `data/nlu.yml` | Intents, entidades (`tipo_porton`, `tipo_madera`, `ancho`, `alto`, `accesorio`, `codigo_pedido`), sinónimos, tabla de búsqueda de maderas y expresiones regulares |
| `data/rules.yml` | Respuestas fijas, inicio y cierre de la cotización, e interrupciones dentro del formulario |
| `domain.yml` | Slots, formulario `formulario_cotizacion` y textos del bot (trato de "usted") |
| `actions/` | Acciones personalizadas: catálogo, consultas generales, validación de los formularios, cotización, solicitud de reunión y estado del pedido (todo lo calcula el backend) |
| `actions/negocio.py` | Respuestas a las consultas generales (con los datos que el Admin edita en el panel) y al estado de los pedidos |
| `actions/medidas.py` | Lector de medidas ("4x2,20", "2,20 de alto", "dos por dos y medio"), con pruebas en `tests/` |
| `actions/portones.py` | Solicitud de un portón: diseños del catálogo (hasta tres por tipo, con foto), ubicación, dirección escrita y el resumen |

**Portones (desde el 2026-12-23):** el bot pregunta el tipo (corredizo, batiente o elevadizo de paneles), el diseño, las
medidas referenciales, los accesorios (desde el 2026-12-28: motor, puerta de ingreso, los dos o ninguno; el elevadizo
solo lleva la puerta) y dónde se instala. No pregunta la madera: si el cliente la nombra («de tajibo»),
`action_anotar_preferencias` la anota en el slot `preferencias` y llega a Ventas en las observaciones de la solicitud.
La encargada de ventas arma la propuesta (material y precio, con los accesorios ya marcados) en el panel.

**Archivos:** la proforma no pasa por Rasa. El bot responde con un mensaje `custom`
(`{"adjunto": "proforma", "pedido": "MCH-…"}`) y el backend genera el archivo, comprueba que el pedido
sea de quien conversa y lo envía por WhatsApp.

**Sin cobros (Sprint 6):** el bot nunca envía un QR ni pide pagos. Tras la cotización (precio referencial) ofrece agendar
una reunión con un asesor y pregunta el horario que le conviene al cliente; el precio final y los pagos se acuerdan en
persona.

**Convención de medidas:** si el cliente da dos medidas sin decir cuál es cuál ("4 por 2,20"), la primera es el
ancho y la segunda el alto. El bot siempre pide confirmarlas antes de seguir.

## Requisitos

Python **3.10** (Rasa 3.6 no funciona con 3.11 o superior). En Windows, con el lanzador `py`:

```powershell
cd rasa_bot
py -3.10 -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
Copy-Item .env.example .env      # y pega en SERVICE_TOKEN el mismo valor que en backend/.env
.venv\Scripts\rasa telemetry disable   # opcional: Rasa envía estadísticas de uso anónimas por defecto
```

## Entrenar y levantar

```powershell
.venv\Scripts\rasa train                                   # genera models/<fecha>.tar.gz (≈ 2 min)
.venv\Scripts\rasa run actions --port 5055                 # terminal 1: servidor de acciones
.venv\Scripts\rasa run --interface 127.0.0.1 --port 5005   # terminal 2: Rasa (usa el último modelo)
```

- Rasa se levanta **sin `--enable-api`** y solo en `127.0.0.1`: únicamente el backend de este equipo le habla.
- El servidor de acciones también escucha solo en `127.0.0.1` (lo fija `actions/__init__.py`).
- Las conversaciones viven en memoria: al reiniciar Rasa, cada cliente empieza de cero. El historial completo
  queda en la tabla `mensajes_whatsapp` del backend.
- Si cambias algo en `actions/`, reinicia el servidor de acciones. Si cambias `data/` o `domain.yml`, vuelve a
  entrenar y reinicia Rasa.

Para probar una conversación completa usa el simulador del backend: `npm run whatsapp:simular` (ver el README principal).

## Pruebas

```powershell
.venv\Scripts\rasa data validate                                       # dominio, datos e historias
.venv\Scripts\rasa test nlu --cross-validation --folds 5 --out results  # F1 de intents y entidades
.venv\Scripts\python -m unittest discover -s tests -v                  # lector de medidas y formato
```

`rasa data validate` avisa que algunas respuestas (`utter_ask_*`, `utter_tipo_porton_invalido`…) no aparecen
en historias. Es esperado: las usa el formulario o las acciones.
