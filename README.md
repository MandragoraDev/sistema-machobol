# Sistema Web Integral y Asistente Virtual — MACHOBOL

Ventas por WhatsApp, cotización paramétrica de portones, catálogo de parques infantiles con fotos, inventario de madera
en m² y seguimiento de producción en 11 fases.
El plan completo, las reglas de negocio y el modelo de datos están en [PLAN_MACHOBOL.md](PLAN_MACHOBOL.md).

| Carpeta | Contenido |
|---|---|
| [backend/](backend/) | API REST (Node.js + Express 5 + PostgreSQL) |
| [frontend/](frontend/) | Panel web (React 19 + Vite + TailwindCSS) |
| [rasa_bot/](rasa_bot/) | Asistente virtual de WhatsApp (Rasa 3.6, Python 3.10) |

## Requisitos

- Node.js 20 o superior
- Base de datos: proyecto de **Supabase** (PostgreSQL 17), donde vive la base del sistema
- PostgreSQL 16 o superior en el equipo, solo para las pruebas automáticas (`machobol_test`)
- Python 3.10 (solo para el asistente de Rasa)

## Levantar el proyecto (día a día)

Con todo ya instalado, doble clic en **`iniciar.cmd`** (raíz del proyecto). Revisa la configuración de la base (Supabase,
o PostgreSQL local si `DATABASE_URL` apunta a `localhost`), abre la
API, Rasa, el servidor de acciones y el panel, cada uno en su ventana, y avisa cuando todo responde. Para detener todo,
cierra esas ventanas. `iniciar.cmd -Recarga` levanta la API con recarga automática (útil al programar el backend; cada
reinicio corta las respuestas del bot en curso).

A mano, en cuatro terminales:

| Servicio | Carpeta | Comando |
|---|---|---|
| API (4000) | `backend` | `npm start` (o `npm run dev` para recarga automática) |
| Acciones Rasa (5055) | `rasa_bot` | `.venv\Scripts\rasa run actions --port 5055` |
| Rasa (5005) | `rasa_bot` | `.venv\Scripts\rasa run --interface 127.0.0.1 --port 5005` |
| Panel (5173) | `frontend` | `npm run dev` |

Panel: <http://localhost:5173>. Chat de prueba: `npm run whatsapp:simular` en `backend`.
Después de un `git pull`, ejecuta `npm run db:migrate` en `backend` (y `rasa train` en `rasa_bot` si cambió `data/` o `domain.yml`).

## Puesta en marcha

### 1. Base de datos y API

```bash
cd backend
npm install
cp .env.example .env      # en PowerShell: Copy-Item .env.example .env
```

La base del sistema está en **Supabase**. Para crearla en un proyecto nuevo:

1. En Supabase, **SQL Editor → New query**: pega y ejecuta [docs/supabase/machobol_supabase.sql](docs/supabase/machobol_supabase.sql)
   (tablas, reglas, triggers, datos base y el bloqueo de la API pública). Luego ejecuta
   [docs/supabase/verificar.sql](docs/supabase/verificar.sql): todas las filas deben decir ✅.
   Alternativa sin SQL Editor: con `DATABASE_URL` ya configurada, `npm run db:migrate` crea lo mismo.
2. Descarga el certificado (**Project Settings → Database → SSL Configuration → Download certificate**) y guárdalo
   como `backend/certs/supabase-ca.crt`.
3. Copia la cadena del **Session pooler** (**Connect → Connection String**) en `DATABASE_URL`, con la contraseña de la
   base y `?sslmode=verify-full&sslrootcert=certs/supabase-ca.crt` al final (ver `.env.example`). No uses
   "Direct connection": en el plan gratuito solo funciona por IPv6.

La migración `1793620807000_proteger-api-de-supabase` activa RLS en todas las tablas y quita los permisos de `anon` y
`authenticated`: la publishable key de Supabase no puede leer ni modificar nada. Solo el backend accede a los datos.

La base tiene **contenido de prueba** para probar el sistema desplegado: usuarios `ventas.prueba@` y `taller.prueba@machobol.local`,
trocas de ingreso, clientes "Cliente demo · …" con pedidos pagados en distintas etapas y una cotización por WhatsApp sin
pagar. Antes de operar con clientes reales, ejecuta una sola vez
[docs/supabase/limpiar-datos-de-prueba.sql](docs/supabase/limpiar-datos-de-prueba.sql) en el SQL Editor: borra todo eso,
desactiva el Cedro de ejemplo y conserva el catálogo, los materiales del dueño con sus precios y el Administrador.

Para cargar el inventario, ejecuta [docs/supabase/cargar-inventario-inicial.sql](docs/supabase/cargar-inventario-inicial.sql)
en el SQL Editor. Deja activos los 12 materiales del dueño y les registra un conteo inicial abundante (154,84 m² cada
uno), con stock mínimo y precios provisionales donde falten. Se puede volver a ejecutar sin duplicar el stock, también
después de la limpieza.

Edita `backend/.env`:

- `DATABASE_URL`: la cadena de Supabase descrita arriba (o, para trabajar sin conexión, un PostgreSQL local; ver `.env.example`).
- `TEST_DATABASE_URL`: la base que usan las pruebas (`machobol_test`, en el PostgreSQL local). Las pruebas la vacían:
  nunca apuntes aquí a Supabase ni a datos reales.
- `PG_ADMIN_URL`: pon la contraseña del usuario `postgres` que definiste al instalar PostgreSQL (solo para `db:setup`).
- `JWT_SECRET`: al menos 32 caracteres aleatorios (el `.env.example` indica cómo generarlo).
- `ADMIN_EMAIL` y `ADMIN_PASSWORD`: credenciales del primer usuario Admin del panel.
- `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET` y `SERVICE_TOKEN`: secretos del webhook y del asistente
  (ver la sección 3). Mientras no tengas la app de Meta, pon valores aleatorios.
- `COTIZACION_VALIDEZ_DIAS`: días que se mantiene el precio referencial de una cotización (15 por defecto).

Luego:

```bash
npm run db:setup     # crea el rol machobol_app y la base local machobol_test de las pruebas (una sola vez)
npm run db:migrate   # aplica las migraciones pendientes (en Supabase, si ya corriste el script, no hay ninguna)
npm run db:seed      # carga catálogo (precios en Bs), fases, estados y el usuario Admin (idempotente)
npm run dev          # API en http://localhost:4000
```

Comprueba que responde: <http://localhost:4000/api/health> → `{"status":"ok","db":"ok"}`.

### 2. Panel web

En otra terminal:

```bash
cd frontend
npm install
npm run dev          # http://localhost:5173
```

Vite reenvía `/api` a `localhost:4000`, así que en desarrollo no hace falta configurar CORS.
Abre <http://localhost:5173>: te lleva al login. Entra con `ADMIN_EMAIL` / `ADMIN_PASSWORD` y crea desde **Usuarios**
las cuentas de Ventas y Taller; cada rol ve su propio menú y Dashboard.

### 3. Asistente de WhatsApp (Rasa)

La instalación, el entrenamiento y el arranque están en [rasa_bot/README.md](rasa_bot/README.md). En resumen, con la
API ya levantada, abre dos terminales más en `rasa_bot/`:

```powershell
.venv\Scripts\rasa run actions --port 5055                 # servidor de acciones
.venv\Scripts\rasa run --interface 127.0.0.1 --port 5005   # Rasa
```

Recorrido de un mensaje: Meta → `POST /api/webhooks/whatsapp` (verifica la firma HMAC, descarta repetidos por
`wa_message_id`, registra al cliente y responde 200) → Rasa → servidor de acciones → `/api/internal/*`
(autenticado con `X-Service-Token`) → respuesta por la Graph API.

**Probar sin Meta (modo simulado).** Con `WHATSAPP_ACCESS_TOKEN` vacío, las respuestas del bot no salen hacia
Meta: quedan en la tabla `mensajes_whatsapp`. El simulador envía al webhook mensajes con el mismo formato y
firma que Meta y muestra lo que contesta el bot:

```bash
cd backend
npm run whatsapp:simular                                  # chat interactivo; escribe el número de un botón para pulsarlo
npm run whatsapp:simular -- "quiero un portón corredizo de 4 por 2,20"
npm run whatsapp:simular -- --repetir "hola"              # mismo wa_message_id dos veces: se procesa una sola
npm run whatsapp:simular -- --firma-invalida "hola"       # la API responde 401
```

**Probar con WhatsApp real.** Meta exige una URL HTTPS pública para el webhook:

1. Instala cloudflared una vez: `winget install --id Cloudflare.cloudflared` (no requiere cuenta).
2. En `backend/.env` pon el **App Secret** real, el **token de acceso** y el **Phone Number ID** de tu app de Meta
   (panel de Meta → tu app → WhatsApp → Configuración de la API) y reinicia la API.
3. `npm run tunel` (en `backend/`) imprime una URL `https://….trycloudflare.com`. Cambia en cada arranque.
4. En Meta → WhatsApp → Configuración → Webhook: URL de devolución `https://….trycloudflare.com/api/webhooks/whatsapp`,
   token de verificación = `WHATSAPP_VERIFY_TOKEN`. Luego suscribe el campo **messages**.
5. Agrega tu celular como número de prueba en Meta y escríbele al número de prueba de WhatsApp.

Mientras el túnel está abierto, toda la API es accesible desde internet: ciérralo (Ctrl+C) al terminar de probar.

**Reentrenar con conversaciones reales.** El procedimiento está en [docs/REENTRENAMIENTO_NLU.md](docs/REENTRENAMIENTO_NLU.md).
- Ninguna frase entra al entrenamiento sin aprobación: se exportan las no entendidas (`npm run indicadores`), se
  propone una intención para cada una y el responsable las aprueba.
- `scripts/agregar_ejemplos.py` agrega a `data/nlu.yml` solo las aprobadas.
- `scripts/resumen_validacion.py` comprueba que la validación cruzada de 5 particiones dé un F1 ponderado de
  intenciones de al menos 0,85.

### 4. Venta: cotización, reunión, pagos y producción

El bot **nunca cobra**. Responde consultas (ubicación, horario, formas de pago, tiempo de fabricación, cobertura) con
los datos que el Admin edita en **Configuración**.

**Portones (desde el 2026-12-22): el bot no da precios.** Arma una **solicitud de cotización**: diseño del catálogo (una
tarjeta con foto por diseño, si hay diseños cargados para ese tipo), medidas referenciales, material y accesorios (sin
precios ni stock) y el lugar de la instalación (la ubicación de WhatsApp o la dirección escrita). **El diseño define el
material:** con un diseño de aluminio no pregunta el material; con uno de madera ofrece solo maderas; con «Otro
diseño», todos (si no caben en una lista de WhatsApp, primero pregunta «¿de madera o de aluminio?»). El aluminio se
carga en **Inventario** como un material más (selector «Material»), con sus precios. La solicitud queda
**Por cotizar** y el encargado recibe un aviso con un **precio sugerido interno** (la fórmula del
[plan](PLAN_MACHOBOL.md#21-cotizador-paramétrico-regla-fija), con aritmética entera). La encargada de ventas la revisa en
el panel y **envía la cotización con su precio**: el cliente recibe el precio, la proforma en PDF y los botones «Sí,
agendar», «Tengo dudas» y «Ahora no». Si pasaron más de 24 h desde su último mensaje, va la plantilla
`machobol_cotizacion_lista`, con el botón «Ver proforma».

**Parques:** precio fijo del catálogo, con su proforma en el momento.

Si al cliente le agrada la cotización, pide una **reunión con un asesor** y el día y horario que le convienen; el
encargado recibe un aviso por WhatsApp.

En el panel, **Ventas** lista primero las solicitudes por cotizar (las más antiguas arriba), y después las cotizaciones
y las reuniones por agendar. En la ficha del pedido:
0. En una solicitud de portón, Admin o Ventas ven el precio sugerido, el diseño y la ubicación («Ver en Google Maps»), y
   **envían la cotización** con el precio y una nota opcional. Hasta entonces no hay proforma ni pagos.
1. Admin o Ventas **agendan la reunión**: el cliente recibe la fecha por WhatsApp.
2. El Admin registra el **precio final acordado** (con motivo; queda en el historial) y los **pagos** que recibe
   (QR del negocio, efectivo, transferencia o cheque). Un pago no se borra: se anula con un motivo.
3. Con el **anticipo del 50 %** cubierto, el Admin pulsa **Iniciar producción**: la madera se descuenta en una
   transacción ACID (`SELECT … FOR UPDATE`). Si no alcanza, el pedido queda en revisión de stock y se avisa al encargado.
   Si en la reunión se acordó otro anticipo, puede iniciarla igual escribiendo el motivo, que queda en el historial.
4. El **saldo** se paga al instalar: la instalación no se cierra mientras quede saldo por registrar.
5. Antes de la producción, el Admin puede **anular el pedido** con un motivo (botón «Anular pedido» de la ficha): pasa a
   Cancelado y el motivo queda en el historial. Con pagos vigentes no se puede: primero se anulan los pagos. Los
   anulados se ven en Ventas con el filtro «Anulados».

| Endpoint | Quién | Qué hace |
|---|---|---|
| `POST /api/cotizaciones/calcular` | Admin, Ventas | Desglose sin guardar nada |
| `GET /api/cotizaciones/maderas` | Admin, Ventas | Maderas con precio para un tipo de portón (y si alcanza el stock) |
| `PUT /api/catalogo/precios/:maderaId` | Admin | Precio por m² de una madera para cada tipo de portón |
| `GET /api/catalogo/parques` · `PUT /api/catalogo/parques/:id` | Todos · Admin | Catálogo de parques con fotos · precio, descripción y si se ofrece |
| `POST /api/pedidos` | Admin, Ventas | Cotiza y crea el pedido `COTIZADO` |
| `POST /api/ventas/pedidos/:codigo/cotizar` | Admin, Ventas | Envía la cotización de una solicitud de portón: `{ precio, nota?, desde: { estado } }`; pasa a `COTIZADO` y llega al cliente por WhatsApp con la proforma |
| `GET /api/pedidos/:codigo` · `/proforma` | Todos · Admin, Ventas | Detalle del pedido · proforma en PDF |
| `GET /api/ventas/pedidos` · `/resumen` | Admin, Ventas | Pedidos en etapa de venta (`?estado=CANCELADO`: los anulados) · contadores del Dashboard |
| `PATCH /api/ventas/pedidos/:codigo/reunion` | Admin, Ventas | Fecha y hora de la reunión |
| `PATCH /api/ventas/pedidos/:codigo/precio` | Admin | Precio final acordado, con motivo |
| `POST /api/ventas/pedidos/:codigo/iniciar-produccion` | Admin | Descuenta la madera y pasa a la fase 1. Sin el anticipo cubierto exige `{ motivo }` |
| `POST /api/ventas/pedidos/:codigo/anular` | Admin | Anula el pedido antes de la producción: `{ motivo, desde: { estado } }` (el estado que se veía en la ficha) |
| `POST /api/pagos` · `/api/pagos/:id/anular` | Admin | Registra un pago recibido · lo anula con motivo |
| `GET` · `PUT /api/configuracion` | Todos · Admin | Datos del negocio que responde el bot y WhatsApp del encargado |
| `GET /api/reportes/:tipo?desde=AAAA-MM-DD&hasta=AAAA-MM-DD` | Admin | Reporte de `cobros`, `pedidos` o `madera` en el rango (hora de Bolivia): filas, totales y cómo se calcula |
| `GET /api/reportes/:tipo/csv` · `/pdf` | Admin | El mismo reporte en CSV para Excel en español (UTF-8 con BOM, `;`, coma decimal) o en PDF |
| `/api/internal/*` (`catalogo`, `maderas`, `solicitudes-porton`, `cotizaciones/parque`, `negocio`, `pedidos/estado`, `pedidos/:codigo/reunion`, `asesor`, `no-entendidos`) | Rasa (`X-Service-Token`) | Lo mismo, para el asistente |

**Simular una venta por WhatsApp** (API, Rasa y acciones levantados): `npm run whatsapp:simular`, escribe "quiero un
portón corredizo de 4 por 2,20" y sigue al bot hasta la solicitud; la dirección se escribe (la ubicación de WhatsApp no se
puede simular). La solicitud aparece en **Ventas → Por cotizar**: envía la cotización desde la ficha (la proforma queda en
`backend/tmp/whatsapp-simulado/`). Con un parque, la cotización llega en el momento: responde "sí" para agendar y escribe
el horario que prefieres; el pedido aparece en **Ventas** como reunión solicitada.

### 5. Logística, trazabilidad y pruebas

En el panel, **Logística y trazabilidad** muestra los pedidos con anticipo: en producción (fases 1 a 10 del taller), en ruta
a instalación (fase 11) y entregados. Admin y Taller los avanzan de a un paso; el Admin puede retroceder con motivo;
Ventas solo consulta. Cada cambio queda en un historial inmutable con fecha, hora exacta, usuario y motivo.

```bash
cd backend
npm run demo:pedidos            # pedidos de demostración: 2 en etapa de venta y 4 con anticipo, en distintas etapas
npm run pruebas:rendimiento     # tiempos de respuesta de los endpoints principales (API levantada)
```

Las pruebas de aceptación (UAT) y la medición de tiempos se describen en [docs/UAT_MACHOBOL.md](docs/UAT_MACHOBOL.md).

## Catálogo de parques infantiles

- **Precios, descripción y si se ofrece:** los cambia el Admin en el panel, en **Parques infantiles**. Un parque
  inactivo deja de aparecer en WhatsApp; las cotizaciones ya hechas conservan su precio.
- **Fotos:** están en [frontend/public/parques/](frontend/public/parques/) (`<modelo>-1.jpg`, `-2.jpg`…) y se publican
  junto con el panel. Usa copias livianas (1.280 px como máximo y sin metadatos de ubicación).
  - La primera foto va en la tarjeta del parque, junto con sus botones; el bot envía hasta 3 fotos por parque.
  - Las rutas de las fotos de cada parque están en `productos.fotos` (las carga el seed).
- **En WhatsApp**, el cliente pulsa "Ver parques" y elige la gama. También puede escribirla: "los parques kinder".
  - Recibe una tarjeta por modelo: foto, nombre, precio y los botones "Cotizar este parque", "Más fotos" y "Otras
    gamas".
  - La cotización sigue el mismo camino que un portón: proforma en PDF y solicitud de reunión con un asesor.
  - Los parques se muestran por gama, y no todos juntos, porque WhatsApp limita cuántos mensajes seguidos recibe un
    mismo cliente.
- **Enlaces de las fotos:** Meta descarga las fotos desde `URL_PUBLICA`. En producción es `https://<dominio>`, ya
  configurado en `deploy/docker-compose.yml`. En el equipo local los enlaces apuntan a `localhost` y solo los muestra el
  simulador.
- **Fuera del catálogo:** los parques con accesorios de fibra y los miradores los cotiza un asesor.

## Producción (servidor en AWS Ohio)

Todo corre en contenedores Docker ([deploy/docker-compose.yml](deploy/docker-compose.yml)), junto a la base de Supabase:

| Contenedor | Qué hace |
|---|---|
| `caddy` | HTTPS automático (Let's Encrypt), sirve el panel compilado y reenvía `/api` a la API. Bloquea `/api/internal` desde internet. Único que publica puertos (80 y 443) |
| `api` | API de Node, detrás de Caddy (`TRUST_PROXY=1`: el límite de intentos de login ve la IP real) |
| `rasa` · `acciones` | Asistente con el modelo ya entrenado, y sus acciones; solo en la red interna de Docker |
| `respaldo` | Copia diaria de la base (`pg_dump` del esquema public); guarda 14 días |

**Primera vez** (servidor Ubuntu 24.04 x86 con IP fija y puertos 80/443 abiertos; el dominio debe apuntar a esa IP):

```bash
ssh ubuntu@IP 'bash -s' < deploy/preparar-servidor.sh   # Docker, memoria de intercambio, actualizaciones automáticas
# En el servidor: /opt/machobol/actual/deploy/.env con los secretos de producción (copia de deploy/.env.example).
```

**Cada despliegue** (desde la raíz del repositorio, en Git Bash): primero `npm run db:migrate` en `backend` si hay
migraciones nuevas (y `npm run db:seed` si se agregaron datos base, como los parques del catálogo: no toca lo que el
Admin ya editó), y luego

```bash
deploy/subir.sh ubuntu@IP ruta/a/la/llave.pem   # sube el último commit y el modelo de Rasa, y levanta todo
```

El script conserva la versión anterior en `/opt/machobol/anterior` e imprime cómo volver a ella si algo falla.

**Servidor actual:**
- EC2 `t3.small` en Ohio, con `https://machobol.duckdns.org` apuntando a la IP fija 18.190.13.238.
- Para entrar: `ssh -i ~/.ssh/machobol_lightsail ubuntu@machobol.duckdns.org`.
- La llave privada no está en el repositorio; guarda una copia.
- Para ver el estado: `cd /opt/machobol/actual/deploy && docker compose ps`.

## Scripts del backend

| Script | Qué hace |
|---|---|
| `npm run dev` | API con recarga automática |
| `npm test` | Pruebas (Jest + Supertest). Las de integración usan PostgreSQL real en `TEST_DATABASE_URL`; sin esa variable se omiten |
| `npm run db:setup` | Crea el rol y las bases de `DATABASE_URL` y `TEST_DATABASE_URL` usando `PG_ADMIN_URL` (idempotente) |
| `npm run db:migrate` | Aplica las migraciones pendientes |
| `npm run db:rollback` | Revierte la última migración |
| `npm run db:reset` | Revierte todas las migraciones, las vuelve a aplicar y ejecuta el seed (**borra los datos**) |
| `npm run db:seed` | Carga los datos base (idempotente: no sobrescribe lo editado) |
| `npm run db:migration:create -- <nombre>` | Crea una nueva migración SQL |
| `npm run whatsapp:simular` | Simula un cliente de WhatsApp contra el webhook local (ver las secciones 3 y 4) |
| `npm run whatsapp:plantillas` | Crea en Meta las plantillas de los avisos (o muestra su estado si ya existen). Fuera de las 24 h desde el último mensaje del cliente, WhatsApp solo deja enviar plantillas aprobadas. Necesita `WHATSAPP_ACCESS_TOKEN` y `WHATSAPP_BUSINESS_ACCOUNT_ID` |
| `npm run demo:pedidos` | Crea pedidos de demostración en venta y en producción (consume madera; no se pueden borrar) |
| `npm run pruebas:rendimiento` | Mide los tiempos de respuesta de los endpoints principales y guarda un informe (ver docs/UAT) |
| `npm run pruebas:estres -- --base-pruebas` | Estrés (conexiones por niveles hasta el punto de quiebre) y resistencia (5 min sostenidos) contra salud, cálculo de cotización y webhook de WhatsApp. Levanta su propia API con una base **local** (se niega a correr contra otra), WhatsApp simulado y sin Rasa. `--rapido` para una prueba corta (ver docs/UAT) |
| `npm run indicadores -- --desde AAAA-MM-DD --hasta AAAA-MM-DD` | Indicadores de la tesis con los datos reales: tiempo de respuesta del agente (I2, Tabla 3), tiempo de cotización, quiebres de stock y trazabilidad completa (I1, I2 e I3, Tabla 4), en Markdown con la definición de cada uno, y un CSV con los mensajes que el asistente no entendió. **Solo lectura** (una transacción `READ ONLY`): se puede correr contra Supabase. Los archivos quedan en `backend/pruebas/resultados` (fuera de git) |
| `npm run tunel` | Abre un túnel HTTPS público hacia la API con cloudflared, para el webhook de Meta |
