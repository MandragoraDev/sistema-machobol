"""Acciones del asistente: catálogo, consultas generales, solicitud de cotización de portones (el precio lo envía Ventas),
cotización de parques, solicitud de reunión y estado de los pedidos."""
import json
import logging
import re
from decimal import Decimal
from typing import Any, Dict, List, Optional, Text, Tuple

from rasa_sdk import Action, FormValidationAction, Tracker
from rasa_sdk.events import EventType, SlotSet
from rasa_sdk.executor import CollectingDispatcher
from rasa_sdk.types import DomainDict

from . import backend, no_entendidos, parques, portones
from .formato import formatear_bs, formatear_fecha, formatear_metros
from .maderas import buscar_madera, material_nombrado, nombre_material, parecidas, por_material
from .negocio import consulta_previa, describir_pedido, describir_pedidos, mensaje_asesor, responder
from .medidas import (
    MEDIDA_MAXIMA,
    MEDIDA_MINIMA,
    extraer_medidas,
    leer_medida,
    medida_valida,
    normalizar_texto,
)

logger = logging.getLogger(__name__)

SLOTS_COTIZACION = [
    "tipo_porton", "diseno", "ancho", "alto", "medidas_confirmadas", "tipo_madera", "madera_id", "accesorios", "ubicacion",
]
SLOTS_PEDIDO = ["pedido_codigo", "pedido_confirmado", "preferencia_reunion"]
# Estados del pedido que ve el asistente: un portón que espera el precio de Ventas, y uno ya cotizado.
POR_COTIZAR = "COTIZACION_SOLICITADA"
COTIZADO = "COTIZADO"
EN_REVISION = (
    "Su solicitud *{codigo}* todavía está en revisión: nuestra encargada de ventas le enviará la proforma con el precio "
    "por este chat en menos de 24 horas."
)
PREGUNTA_REUNION = (
    "¿Agendamos una reunión con un asesor para acordar los detalles y la forma de pago? La reunión no tiene costo."
)

# Valor canónico de la entidad `accesorio` (sinónimos en data/nlu.yml) → prefijo de su código en el
# catálogo y título de su botón. Qué accesorio corresponde a cada tipo de portón lo decide el catálogo.
FAMILIAS_ACCESORIO = {
    "motor": {"prefijo": "MOTOR", "boton": "Motor"},
    "puerta_ingreso": {"prefijo": "PUERTA_INGRESO", "boton": "Puerta de ingreso"},
}
BOTON_NINGUNO = {"title": "Ninguno", "payload": "/negar"}
# Con 4 opciones, WhatsApp las muestra como lista: "Motor", "Puerta de ingreso", "Motor y puerta" y "Ninguno".
BOTON_AMBOS = {"title": "Motor y puerta", "payload": '/agregar_accesorio{"accesorio": "ambos"}'}
# Filas de una lista de WhatsApp (MAX_FILAS_LISTA en backend/src/modules/whatsapp/whatsapp.mensajes.js): con más
# opciones llegan como texto, sin botones.
MAX_OPCIONES_LISTA = 10
# "Ambos", "los dos", "todo": el cliente quiere los dos accesorios.
AMBOS = r"\b(ambos|ambas|los dos|las dos|todos|todo eso|motor y puerta)\b"
# "¿Dónde están?", "mándeme su ubicación": pregunta por la del negocio, no envía la suya.
PIDE_UBICACION_DEL_NEGOCIO = r"\b(su ubicacion|su direccion|donde (estan|queda|quedan)|me (manda|pasa|envia)|mandeme|pasame|enviame)\b"


# --- Utilidades ------------------------------------------------------------------------------

def _intent(tracker: Tracker) -> Optional[Text]:
    return (tracker.latest_message.get("intent") or {}).get("name")


def _texto(tracker: Tracker) -> Text:
    return normalizar_texto(tracker.latest_message.get("text") or "")


def _valor_previo(tracker: Tracker, slot: Text) -> Any:
    """Valor que tenía el slot antes del último mensaje del cliente."""
    eventos = tracker.events
    ultimo = max((i for i, e in enumerate(eventos) if e.get("event") == "user"), default=len(eventos))
    valor = None
    for evento in eventos[:ultimo]:
        if evento.get("event") == "slot" and evento.get("name") == slot:
            valor = evento.get("value")
        elif evento.get("event") in ("restart", "reset_slots", "session_started"):
            valor = None
    return valor


def _normalizar_tipo(valor: Any) -> Optional[Text]:
    if isinstance(valor, list):
        valor = valor[0] if valor else None
    if not isinstance(valor, str):
        return None
    texto = normalizar_texto(valor)
    if re.search(r"corred|desliz|riel", texto):
        return "corredizo"
    if re.search(r"bati|abat|hoja|abrir|bisagra", texto):
        return "batiente"
    return None


def _normalizar_accesorios(valor: Any) -> List[Text]:
    """Lista de familias conocidas, sin repetir, a partir de lo que extrajo DIET."""
    if valor is None:
        return []
    familias: List[Text] = []
    for elemento in valor if isinstance(valor, list) else [valor]:
        texto = normalizar_texto(str(elemento))
        if re.search(AMBOS, texto):
            # Botón "Motor y puerta" o "los dos": todas las familias (después se filtra lo compatible con el portón).
            return list(FAMILIAS_ACCESORIO)
        if texto in FAMILIAS_ACCESORIO:
            familia = texto
        elif re.search(r"motor|automat", texto):
            familia = "motor"
        elif re.search(r"puert|peatonal|ingreso", texto):
            familia = "puerta_ingreso"
        else:
            continue
        if familia not in familias:
            familias.append(familia)
    return familias


def _accesorios_compatibles(catalogo: Dict[Text, Any], tipo: Optional[Text]) -> Dict[Text, Dict[Text, Any]]:
    """Familia → accesorio del catálogo compatible con el tipo de portón."""
    tipo_catalogo = tipo.upper() if tipo else None
    compatibles = {}
    for familia, datos in FAMILIAS_ACCESORIO.items():
        for accesorio in catalogo["accesorios"]:
            codigo = accesorio["codigo"]
            es_de_la_familia = codigo == datos["prefijo"] or codigo.startswith(datos["prefijo"] + "_")
            if (
                accesorio["tipo_adicional"] == "ACCESORIO"
                and es_de_la_familia
                and accesorio["tipo_porton_compatible"] in (None, tipo_catalogo)
            ):
                compatibles[familia] = accesorio
                break
    return compatibles


def _medidas(tracker: Tracker) -> Tuple[Any, Any]:
    return leer_medida(tracker.get_slot("ancho")), leer_medida(tracker.get_slot("alto"))


def _medidas_cambiaron(tracker: Tracker) -> bool:
    return any(leer_medida(tracker.get_slot(s)) != leer_medida(_valor_previo(tracker, s)) for s in ("ancho", "alto"))


def _extraer_medida(tracker: Tracker, slot: Text) -> Dict[Text, Any]:
    medidas = extraer_medidas(tracker.latest_message.get("text") or "")
    if slot in medidas:
        return {slot: float(medidas[slot])}
    # Un número suelto ("2,20") es la medida que el bot acaba de preguntar.
    if "sin_etiqueta" in medidas and tracker.get_slot("requested_slot") == slot:
        return {slot: float(medidas["sin_etiqueta"])}
    return {}


def _validar_medida(slot: Text, valor: Any, dispatcher: CollectingDispatcher, tracker: Tracker) -> Dict[Text, Any]:
    if valor is None:
        return {slot: None}
    medida = leer_medida(valor)
    if medida is None and tracker.get_slot("requested_slot") != slot:
        # Una entidad que no es una medida (DIET leyó "nomas" como alto en "la puerta de ingreso nomas") no borra
        # la medida ya dada ni genera avisos si el bot no estaba preguntando por ella.
        previa = leer_medida(_valor_previo(tracker, slot))
        return {slot: float(previa) if previa is not None else None}
    if medida is None or not medida_valida(medida):
        dispatcher.utter_message(
            text=f"La medida debe estar entre {formatear_metros(MEDIDA_MINIMA)} m y {formatear_metros(MEDIDA_MAXIMA)} m. "
            "Escríbala en metros, por ejemplo: 2,20."
        )
        return {slot: None}
    resultado: Dict[Text, Any] = {slot: float(medida)}
    if medida != leer_medida(_valor_previo(tracker, slot)):
        resultado["medidas_confirmadas"] = None  # medidas nuevas: hay que volver a confirmarlas
    return resultado


def _detalle_producto(producto: Dict[Text, Any]) -> Text:
    """Precio fijo, o en qué maderas se fabrica un portón: su precio lo envía Ventas (el bot no conoce precios de portones)."""
    if producto["modo_precio"] == "FIJO":
        return f"{formatear_bs(producto['precio_fijo'])} Bs"
    maderas = [m["madera"] for m in producto.get("maderas", [])]
    if not maderas:
        return "a medida"
    return f"a medida, en {', '.join(maderas[:-1])} o {maderas[-1]}" if len(maderas) > 1 else f"a medida, en {maderas[0]}"


def _payload_accesorio(familia: Text) -> Text:
    return "/agregar_accesorio" + json.dumps({"accesorio": familia})


def _payload_madera(madera: Dict[Text, Any]) -> Text:
    return "/elegir_madera" + json.dumps({"tipo_madera": madera["nombre"]})


def _boton_material(material: Text, opciones: List[Dict[Text, Any]]) -> Dict[Text, Text]:
    """Botón de un material: con una sola opción (el aluminio) la elige; con varias, el bot pregunta cuál."""
    if len(opciones) == 1:
        return {"title": opciones[0]["nombre"], "payload": _payload_madera(opciones[0])}
    return {"title": nombre_material(material), "payload": "/elegir_madera" + json.dumps({"tipo_madera": nombre_material(material)})}


def _textos_madera(tracker: Tracker) -> List[Any]:
    """Lo que dijo el cliente sobre la madera en su último mensaje: la entidad tipo_madera y el texto completo."""
    entidades = [e.get("value") for e in tracker.latest_message.get("entities", []) if e.get("entity") == "tipo_madera"]
    return [*entidades, tracker.latest_message.get("text")]


def _material_elegido(tracker: Tracker, materiales: List[Text]) -> Optional[Text]:
    """El material que eligió el cliente sin nombrar una opción: el botón «Madera» o "de madera" en su mensaje."""
    return next(filter(None, (material_nombrado(t, materiales) for t in _textos_madera(tracker))), None)


def _parecidas_nombradas(tracker: Tracker, maderas: List[Dict[Text, Any]]) -> List[Dict[Text, Any]]:
    """Las opciones que el cliente nombró a medias ("tarara": amarilla y colorada), si son varias."""
    return next(filter(None, (parecidas(t, maderas) for t in _textos_madera(tracker))), [])


async def _maderas_para(tipo: Optional[Text], diseno: Optional[Text] = None) -> List[Dict[Text, Any]]:
    """Maderas (y aluminio) con precio para el tipo de portón y, si eligió un diseño del catálogo, solo las de su
    material. Si aún no se sabe el tipo, las de cualquier tipo."""
    if tipo:
        return await backend.maderas_disponibles(tipo, diseno)
    maderas: Dict[Any, Dict[Text, Any]] = {}
    for t in ["corredizo", "batiente"]:
        for madera in await backend.maderas_disponibles(t):
            maderas.setdefault(madera["id"], madera)
    return list(maderas.values())


def _diseno_elegido(tracker: Tracker) -> Optional[Text]:
    """El código del diseño del catálogo que eligió el cliente; None si no eligió o pidió «Otro diseño»."""
    diseno = tracker.get_slot("diseno")
    return diseno if isinstance(diseno, str) and diseno.strip() and diseno.upper() != portones.OTRO_DISENO else None


def _mensaje_cotizacion_parque(pedido: Dict[Text, Any]) -> Text:
    """Cotización de un parque del catálogo: precio fijo, sin medidas. El lugar de instalación se define en la reunión."""
    producto = pedido["producto"]
    gama = f" ({producto['linea']})" if producto.get("linea") else ""
    return "\n".join([
        f"Su cotización *{pedido['codigo']}*:",
        f"• {producto['nombre']}{gama}: {formatear_bs(pedido['subtotal_base'])} Bs",
        f"*Total referencial: {formatear_bs(pedido['total_final'])} Bs*",
        f"Es un precio referencial, válido hasta el {formatear_fecha(pedido['valido_hasta'])}: el precio final, el "
        "lugar de instalación y el traslado se acuerdan con un asesor. Le envío la proforma en PDF.",
    ])


def _codigo_pedido(tracker: Tracker) -> Optional[Text]:
    """El código que envía un botón (codigo_pedido) o que escribió el cliente ("MCH-2026-0012")."""
    codigo = next(tracker.get_latest_entity_values("codigo_pedido"), None)
    if not codigo:
        encontrado = re.search(r"\bmch-\d{4}-\d{4,}\b", _texto(tracker))
        codigo = encontrado.group(0) if encontrado else None
    return codigo.upper() if isinstance(codigo, str) else None


async def _cotizacion_del_cliente(tracker: Tracker) -> Tuple[Optional[Text], Optional[Dict[Text, Any]]]:
    """(código pedido, pedido) de la cotización a la que se refiere el cliente: la del botón o la que nombra; si no nombra
    ninguna, su pedido más reciente que ya tiene cotización (o el que todavía la espera). Lanza ErrorBackend."""
    codigo = _codigo_pedido(tracker)
    pedidos = await backend.estado_pedidos(tracker.sender_id, codigo)
    if codigo:
        return codigo, (pedidos[0] if pedidos else None)
    pedido = next((p for p in pedidos if p["estado"] == COTIZADO), None) or next(
        (p for p in pedidos if p["estado"] == POR_COTIZAR), None
    )
    return (pedido["codigo"] if pedido else None), pedido


def _botones_cotizacion(codigo: Text) -> List[Dict[Text, Text]]:
    """Los mismos que envía el backend con la cotización de Ventas."""
    return [
        {"title": "Sí, agendar", "payload": "/aceptar_cotizacion" + json.dumps({"codigo_pedido": codigo})},
        {"title": "Tengo dudas", "payload": "/hablar_con_asesor"},
        {"title": "Ahora no", "payload": "/negar"},
    ]


# --- Acciones ----------------------------------------------------------------------------------

class ActionMostrarCatalogo(Action):
    def name(self) -> Text:
        return "action_mostrar_catalogo"

    async def run(self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict) -> List[EventType]:
        try:
            catalogo = await backend.obtener_catalogo()
        except backend.ErrorBackend:
            logger.exception("No se pudo leer el catálogo")
            dispatcher.utter_message(response="utter_error_backend")
            return []

        # Sin líneas en blanco: el canal REST de Rasa parte el texto en varios mensajes en cada "\n\n".
        lineas = ["Fabricamos en madera:"]
        for categoria in catalogo["categorias"]:
            lineas.append(f"*{categoria['nombre']}*")
            productos = categoria["productos"]
            # Los parques se resumen: su lista completa, con fotos, está en "Ver parques".
            de_catalogo = parques.parques_del_catalogo({"categorias": [categoria]})
            if de_catalogo:
                lineas.append(parques.resumen_para_catalogo(de_catalogo))
                productos = [p for p in productos if p not in de_catalogo]
            lineas += [f"• {p['nombre']}: {_detalle_producto(p)}" for p in productos]
            if not categoria["productos"]:
                lineas.append("• Modelos y precios a consultar con un asesor.")
        accesorios = [a for a in catalogo["accesorios"] if a["tipo_adicional"] == "ACCESORIO"]
        if accesorios:
            lineas.append("*Accesorios para portones*")
            lineas += [f"• {a['nombre']}" for a in accesorios]

        # Durante una cotización, el formulario retoma la pregunta pendiente justo después.
        if tracker.active_loop.get("name"):
            dispatcher.utter_message(text="\n".join(lineas))
            return []
        lineas.append(
            "El precio de un portón depende del diseño y de las medidas: se lo envía nuestra encargada de ventas. "
            "¿Le preparo una solicitud de cotización o le muestro los parques?"
        )
        dispatcher.utter_message(
            text="\n".join(lineas),
            buttons=[
                {"title": "Cotizar portón", "payload": "/cotizar_porton"},
                {"title": "Ver parques", "payload": "/consultar_parques"},
                {"title": "Hablar con asesor", "payload": "/hablar_con_asesor"},
            ],
        )
        return []


async def _parques_disponibles(dispatcher: CollectingDispatcher) -> Optional[List[Dict[Text, Any]]]:
    """Parques activos del catálogo, o None si el backend no respondió (ya se le avisó al cliente)."""
    try:
        return parques.parques_del_catalogo(await backend.obtener_catalogo())
    except backend.ErrorBackend:
        logger.exception("No se pudo leer el catálogo de parques")
        dispatcher.utter_message(response="utter_error_backend")
        return None


def _mostrar_gama(dispatcher: CollectingDispatcher, disponibles: List[Dict[Text, Any]], gama: Text) -> None:
    """Una tarjeta por modelo de la gama: su primera foto de cabecera, nombre, precio y botones para cotizarlo, ver más
    fotos o volver a las gamas. La aclaración del precio referencial va solo en la última."""
    grupo = parques.de_la_gama(disponibles, gama)[: parques.MAX_TARJETAS]
    for i, parque in enumerate(grupo):
        fotos = parque.get("fotos") or []
        dispatcher.utter_message(
            json_message={
                "tarjeta": {
                    "imagen": fotos[0] if fotos else None,
                    "texto": parques.texto_resumen(parque, aviso=i == len(grupo) - 1),
                    "botones": parques.botones_resumen(parque),
                }
            }
        )


def _mostrar_lista_parques(dispatcher: CollectingDispatcher, disponibles: List[Dict[Text, Any]], intro: Optional[Text] = None) -> None:
    """Pregunta por la gama (Kinder, Estándar / Especial, Municipales). Si hay una sola, muestra directo sus modelos."""
    if not disponibles:
        dispatcher.utter_message(
            text="Por ahora los modelos de parques infantiles los muestra un asesor, con fotos y precios.",
            buttons=[parques.BOTON_ASESOR],
        )
        return
    todas = parques.gamas(disponibles)
    if len(todas) == 1:
        if intro:
            dispatcher.utter_message(text=intro)
        _mostrar_gama(dispatcher, disponibles, todas[0])
        return
    texto = parques.texto_gamas(disponibles)
    dispatcher.utter_message(text=f"{intro}\n{texto}" if intro else texto, buttons=parques.botones_gamas(disponibles))


def _parque_pedido(tracker: Tracker, disponibles: List[Dict[Text, Any]], usar_slot: bool) -> Optional[Dict[Text, Any]]:
    """El parque del botón o del texto del cliente; si no nombra ninguno, el último que vio (si `usar_slot`)."""
    for valor in tracker.get_latest_entity_values("parque"):
        encontrado = parques.buscar_parque(valor, disponibles)
        if encontrado:
            return encontrado
    encontrado = parques.buscar_parque(tracker.latest_message.get("text"), disponibles)
    if encontrado or not usar_slot:
        return encontrado
    return parques.buscar_parque(tracker.get_slot("parque"), disponibles)


class ActionMostrarParques(Action):
    """Parques por gama. Sin gama, pregunta cuál (botones); con una gama (botón o texto: "los parques kinder"), envía
    una tarjeta con foto por cada modelo. Por gama y no todos juntos: WhatsApp limita los mensajes seguidos a un mismo
    cliente."""

    def name(self) -> Text:
        return "action_mostrar_parques"

    async def run(self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict) -> List[EventType]:
        disponibles = await _parques_disponibles(dispatcher)
        if disponibles is None:
            return []
        gama = None
        for valor in tracker.get_latest_entity_values("gama"):
            gama = gama or parques.buscar_gama(valor, disponibles)
        gama = gama or parques.buscar_gama(tracker.latest_message.get("text"), disponibles)
        if gama:
            _mostrar_gama(dispatcher, disponibles, gama)
        else:
            _mostrar_lista_parques(dispatcher, disponibles)
        return []


class ActionMostrarParque(Action):
    """Las fotos de un parque y una tarjeta con su precio y los botones para cotizarlo o ver otros."""

    def name(self) -> Text:
        return "action_mostrar_parque"

    async def run(self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict) -> List[EventType]:
        disponibles = await _parques_disponibles(dispatcher)
        if disponibles is None:
            return []
        parque = _parque_pedido(tracker, disponibles, usar_slot=False)
        if not parque:
            # "un parque para el kinder" nombra una gama, no un modelo: se muestra la lista, sin decir que no existe.
            _mostrar_lista_parques(dispatcher, disponibles)
            return []

        fotos = parque.get("fotos", [])[: parques.MAX_FOTOS]
        # Primero las fotos extra; la tarjeta (con la primera foto de cabecera y los botones) va al final, para que los
        # botones queden a la vista.
        for foto in fotos[1:]:
            dispatcher.utter_message(image=foto)
        dispatcher.utter_message(
            json_message={
                "tarjeta": {
                    "imagen": fotos[0] if fotos else None,
                    "texto": parques.texto_tarjeta(parque),
                    "botones": parques.botones_tarjeta(parque),
                }
            }
        )
        return [SlotSet("parque", parque["codigo"])]


class ActionCotizarParque(Action):
    """Cotiza el parque elegido (precio fijo del catálogo): crea el pedido y envía el resumen y la proforma."""

    def name(self) -> Text:
        return "action_cotizar_parque"

    async def run(self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict) -> List[EventType]:
        disponibles = await _parques_disponibles(dispatcher)
        if disponibles is None:
            return [SlotSet("pedido_codigo", None)]
        parque = _parque_pedido(tracker, disponibles, usar_slot=True)
        if not parque:
            _mostrar_lista_parques(dispatcher, disponibles, intro="¿Qué parque le gustaría cotizar?")
            return [SlotSet("pedido_codigo", None)]
        try:
            pedido = await backend.cotizar_parque(tracker.sender_id, parque["codigo"])
        except backend.ErrorBackend as error:
            logger.exception("No se pudo cotizar el parque %s para %s", parque["codigo"], tracker.sender_id)
            if error.status == 404:
                _mostrar_lista_parques(dispatcher, disponibles, intro="Ese modelo ya no está disponible.")
            else:
                dispatcher.utter_message(response="utter_error_backend")
            return [SlotSet("pedido_codigo", None)]

        dispatcher.utter_message(text=_mensaje_cotizacion_parque(pedido))
        dispatcher.utter_message(json_message={"adjunto": "proforma", "pedido": pedido["codigo"]})
        return [SlotSet(slot, None) for slot in SLOTS_COTIZACION] + [
            SlotSet("pedido_codigo", pedido["codigo"]),
            SlotSet("parque", None),
        ]


class ActionPreguntarDiseno(Action):
    """Los diseños del catálogo para ese tipo de portón, una tarjeta con foto por diseño, y la opción de otro diseño."""

    def name(self) -> Text:
        return "action_ask_diseno"

    async def run(self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict) -> List[EventType]:
        tipo = _normalizar_tipo(tracker.get_slot("tipo_porton"))
        try:
            disenos = portones.disenos_del_tipo(await backend.obtener_catalogo(), tipo)[: portones.MAX_TARJETAS]
        except backend.ErrorBackend:
            # Con el próximo mensaje, el formulario sigue sin preguntar el diseño (ver required_slots).
            logger.exception("No se pudo leer el catálogo de diseños")
            dispatcher.utter_message(response="utter_error_backend")
            return []
        if not disenos:
            # El formulario solo pregunta el diseño si hay diseños; si justo dejaron de estar, queda la otra opción.
            dispatcher.utter_message(
                text="¿Tiene algún diseño en mente? Toque «Otro diseño» y lo conversa con el asesor.",
                buttons=[portones.BOTON_OTRO_DISENO],
            )
            return []
        if portones.ya_mostro_disenos(tracker.events):
            # Al repetir la pregunta no se reenvían las fotos (WhatsApp limita los mensajes seguidos).
            dispatcher.utter_message(
                text="Toque «Elegir este» debajo de la foto del diseño que le guste, o «Otro diseño» si tiene otro en mente.",
                buttons=[portones.BOTON_OTRO_DISENO],
            )
            return []
        for diseno in disenos:
            dispatcher.utter_message(json_message={"tarjeta": portones.tarjeta_diseno(diseno)})
        dispatcher.utter_message(
            text=f"Toque «Elegir este» en el diseño de portón {tipo} que más le guste. "
            "Si tiene otro en mente, también lo fabricamos: lo conversa con el asesor.",
            buttons=[portones.BOTON_OTRO_DISENO],
        )
        return []


class ActionPreguntarConfirmacionMedidas(Action):
    def name(self) -> Text:
        return "action_ask_medidas_confirmadas"

    async def run(self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict) -> List[EventType]:
        ancho, alto = _medidas(tracker)
        tipo = _normalizar_tipo(tracker.get_slot("tipo_porton"))
        dispatcher.utter_message(
            text=f"Para confirmar: portón {tipo} de *{formatear_metros(ancho)} m de ancho × {formatear_metros(alto)} m "
            f"de alto* ({formatear_metros(ancho * alto)} m²). ¿Las medidas son correctas?",
            buttons=[
                {"title": "Sí, son correctas", "payload": "/confirmar"},
                {"title": "No, corregir", "payload": "/negar"},
            ],
        )
        return []


class ActionPreguntarMadera(Action):
    """Ofrece las maderas que hay en la base de datos para ese portón; con un diseño del catálogo, solo las de su
    material. Sin precios (los envía Ventas) ni stock (es información interna: si falta madera, el pedido queda en
    revisión de stock y se avisa solo al encargado). Si hay varios materiales y no caben en una lista de WhatsApp
    (con «Otro diseño»: 10 maderas y el aluminio), pregunta primero el material."""

    def name(self) -> Text:
        return "action_ask_tipo_madera"

    async def run(self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict) -> List[EventType]:
        tipo = _normalizar_tipo(tracker.get_slot("tipo_porton"))
        diseno = _diseno_elegido(tracker)
        try:
            maderas = await backend.maderas_disponibles(tipo, diseno)
        except backend.ErrorBackend:
            logger.exception("No se pudieron leer las maderas")
            dispatcher.utter_message(response="utter_error_backend")
            return []
        if not maderas:
            para = "ese diseño" if diseno else f"portones {tipo}s"
            dispatcher.utter_message(text=f"Por ahora no tengo materiales para {para}. Un asesor le escribirá en breve.")
            return []
        grupos = por_material(maderas)
        material = _material_elegido(tracker, list(grupos)) if len(grupos) > 1 else None
        if material:
            maderas = grupos[material]
        nombradas = _parecidas_nombradas(tracker, maderas)
        if nombradas:
            nombres = [m["nombre"] for m in nombradas]
            dispatcher.utter_message(
                text=f"Tenemos {', '.join(nombres[:-1])} y {nombres[-1]}. ¿Cuál prefiere?",
                buttons=[{"title": m["nombre"], "payload": _payload_madera(m)} for m in nombradas],
            )
            return []
        if not material and len(grupos) > 1 and len(maderas) > MAX_OPCIONES_LISTA:
            # No caben en una lista de WhatsApp: primero el material y, con «Madera», la lista de maderas.
            materiales = " o ".join(f"de {nombre_material(m).lower()}" for m in grupos)
            dispatcher.utter_message(
                text=f"¿Su portón {tipo} lo quiere {materiales}?",
                buttons=[_boton_material(m, opciones) for m, opciones in grupos.items()],
            )
            return []
        # Con aluminio entre las opciones (sin diseño o con «Otro diseño»), la pregunta es por el material.
        solo_madera = all(m.get("material", "MADERA") == "MADERA" for m in maderas)
        dispatcher.utter_message(
            text=f"¿En qué {'madera' if solo_madera else 'material'} quiere su portón {tipo}?",
            buttons=[{"title": m["nombre"], "payload": _payload_madera(m)} for m in maderas],
        )
        return []


class ActionPreguntarAccesorios(Action):
    def name(self) -> Text:
        return "action_ask_accesorios"

    async def run(self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict) -> List[EventType]:
        tipo = _normalizar_tipo(tracker.get_slot("tipo_porton"))
        try:
            compatibles = _accesorios_compatibles(await backend.obtener_catalogo(), tipo)
        except backend.ErrorBackend:
            logger.exception("No se pudo leer el catálogo")
            compatibles = {}

        if not compatibles:  # sin catálogo: los dos accesorios de siempre
            dispatcher.utter_message(
                text="¿Desea agregar un motor o una puerta de ingreso peatonal? "
                "Puede elegir uno, los dos o ninguno.",
                buttons=[
                    *({"title": f["boton"], "payload": _payload_accesorio(c)} for c, f in FAMILIAS_ACCESORIO.items()),
                    BOTON_AMBOS,
                    BOTON_NINGUNO,
                ],
            )
            return []

        # Sin precios: el precio del portón con sus accesorios lo envía Ventas.
        lineas = [f"¿Desea agregar algún accesorio a su portón {tipo}?"]
        lineas += [f"• {a['nombre']}" for a in compatibles.values()]
        lineas.append("Puede elegir uno, los dos o ninguno.")
        dispatcher.utter_message(
            text="\n".join(lineas),
            buttons=[
                *({"title": FAMILIAS_ACCESORIO[c]["boton"], "payload": _payload_accesorio(c)} for c in compatibles),
                *([BOTON_AMBOS] if len(compatibles) > 1 else []),
                BOTON_NINGUNO,
            ],
        )
        return []


class ActionPreguntarUbicacion(Action):
    """Dónde se instala: la ubicación de WhatsApp o la dirección escrita. Con ella, Ventas incluye el traslado."""

    def name(self) -> Text:
        return "action_ask_ubicacion"

    async def run(self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict) -> List[EventType]:
        dispatcher.utter_message(
            text="Por último, ¿dónde se instalará el portón? Envíeme la *ubicación* desde WhatsApp (📎 → Ubicación) "
            "o escríbame la dirección: barrio, calle, número y alguna referencia."
        )
        return []


class ValidarFormularioCotizacion(FormValidationAction):
    """Normaliza y valida cada dato del formulario. Los `extract_` completan lo que DIET no separa."""

    def name(self) -> Text:
        return "validate_formulario_cotizacion"

    async def required_slots(
        self, domain_slots: List[Text], dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict
    ) -> List[Text]:
        # El diseño se pregunta solo si el catálogo tiene diseños para ese tipo de portón (con sus fotos).
        slots = list(domain_slots)
        if "diseno" in slots and not await self._ofrece_disenos(tracker):
            slots.remove("diseno")
        return slots

    @staticmethod
    async def _ofrece_disenos(tracker: Tracker) -> bool:
        try:
            catalogo = await backend.obtener_catalogo()
        except backend.ErrorBackend:
            logger.exception("No se pudo leer el catálogo de diseños")
            return False
        return bool(portones.disenos_del_tipo(catalogo, _normalizar_tipo(tracker.get_slot("tipo_porton"))))

    @staticmethod
    def _es_direccion(tracker: Tracker) -> bool:
        """El cliente está escribiendo la dirección de la instalación: sus números y palabras ("calle 21", "frente a la
        puerta del mercado", "calle Los Cedros") no son medidas, accesorios ni maderas."""
        return tracker.get_slot("requested_slot") == "ubicacion" and bool(
            portones.direccion_escrita(tracker.latest_message.get("text"), _intent(tracker))
        )

    async def extract_diseno(self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict) -> Dict[Text, Any]:
        # El botón envía el código; si el cliente escribe, se busca el nombre del diseño o "otro".
        codigo = next(tracker.get_latest_entity_values("diseno"), None)
        if codigo:
            return {"diseno": codigo}
        if tracker.get_slot("requested_slot") != "diseno":
            return {}
        texto = tracker.latest_message.get("text")
        if portones.pide_otro_diseno(texto):
            return {"diseno": portones.OTRO_DISENO}
        try:
            disenos = portones.disenos_del_tipo(await backend.obtener_catalogo(), _normalizar_tipo(tracker.get_slot("tipo_porton")))
        except backend.ErrorBackend:
            return {}
        diseno = portones.buscar_diseno(texto, disenos)
        return {"diseno": diseno["codigo"]} if diseno else {}

    async def extract_ubicacion(
        self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict
    ) -> Dict[Text, Any]:
        # La ubicación de WhatsApp vale en cualquier momento del formulario; la dirección escrita, cuando se la pidió.
        ubicacion = portones.ubicacion_compartida(tracker.latest_message.get("entities", []))
        if ubicacion:
            return {"ubicacion": ubicacion}
        if tracker.get_slot("requested_slot") != "ubicacion":
            return {}
        direccion = portones.direccion_escrita(tracker.latest_message.get("text"), _intent(tracker))
        return {"ubicacion": {"direccion": direccion}} if direccion else {}

    async def validate_diseno(
        self, value: Any, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict
    ) -> Dict[Text, Any]:
        if not isinstance(value, str):
            return {"diseno": None}
        if value.strip().upper() == portones.OTRO_DISENO:
            return {"diseno": portones.OTRO_DISENO}
        try:
            disenos = portones.disenos_del_tipo(await backend.obtener_catalogo(), _normalizar_tipo(tracker.get_slot("tipo_porton")))
        except backend.ErrorBackend:
            logger.exception("No se pudo leer el catálogo de diseños")
            return {"diseno": portones.OTRO_DISENO}  # no se traba la solicitud: el diseño se conversa con el asesor
        diseno = portones.buscar_diseno(value, disenos)
        if diseno:
            return {"diseno": diseno["codigo"], **await self._material_del_diseno(diseno["codigo"], tracker)}
        dispatcher.utter_message(text="Ese diseño ya no está en nuestro catálogo. Elija uno de los que le mostré, o «Otro diseño».")
        return {"diseno": None}

    @staticmethod
    async def _material_del_diseno(codigo: Text, tracker: Tracker) -> Dict[Text, Any]:
        """El diseño define el material (2026-12-23). Si es de aluminio y hay un solo aluminio, queda elegido y el bot no
        pregunta el material; si la madera que nombró antes no corresponde al diseño, se borra para preguntarla."""
        tipo = _normalizar_tipo(tracker.get_slot("tipo_porton"))
        if not tipo:
            return {}
        try:
            maderas = await backend.maderas_disponibles(tipo, codigo)
        except backend.ErrorBackend:
            logger.exception("No se pudieron leer los materiales del diseño")
            return {}  # se preguntan después, con su propio aviso de error si sigue fallando
        if len(maderas) == 1 and maderas[0].get("material") == "ALUMINIO":
            return {"tipo_madera": maderas[0]["nombre"], "madera_id": maderas[0]["id"]}
        elegida = tracker.get_slot("madera_id")
        if elegida is not None and not any(m["id"] == elegida for m in maderas):
            return {"tipo_madera": None, "madera_id": None}
        return {}

    def validate_ubicacion(
        self, value: Any, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict
    ) -> Dict[Text, Any]:
        if isinstance(value, dict) and (value.get("lat") is not None or value.get("direccion")):
            return {"ubicacion": value}
        return {"ubicacion": None}

    async def extract_ancho(self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict) -> Dict[Text, Any]:
        return _extraer_medida(tracker, "ancho")

    async def extract_alto(self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict) -> Dict[Text, Any]:
        return _extraer_medida(tracker, "alto")

    async def extract_accesorios(
        self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict
    ) -> Dict[Text, Any]:
        if tracker.get_slot("requested_slot") != "accesorios":
            return {}
        nombro_accesorio = any(e.get("entity") == "accesorio" for e in tracker.latest_message.get("entities", []))
        if not nombro_accesorio and re.search(AMBOS, _texto(tracker)):
            return {"accesorios": list(FAMILIAS_ACCESORIO)}  # "los dos", "ambos"
        dijo_ninguno = _intent(tracker) == "negar" or re.search(r"\b(ningun[oa]?|nada|sin accesorios?)\b", _texto(tracker))
        return {"accesorios": []} if dijo_ninguno and not nombro_accesorio else {}

    async def extract_tipo_madera(
        self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict
    ) -> Dict[Text, Any]:
        # Cuando el bot pregunta la madera, reconoce cualquier especie de la base de datos aunque DIET no la extraiga.
        if tracker.get_slot("requested_slot") != "tipo_madera":
            return {}
        if any(e.get("entity") == "tipo_madera" for e in tracker.latest_message.get("entities", [])):
            return {}
        try:
            madera = buscar_madera(
                tracker.latest_message.get("text"),
                await _maderas_para(_normalizar_tipo(tracker.get_slot("tipo_porton")), _diseno_elegido(tracker)),
            )
        except backend.ErrorBackend:
            logger.exception("No se pudieron leer las maderas")
            return {}
        return {"tipo_madera": madera["nombre"]} if madera else {}

    async def validate_tipo_porton(
        self, value: Any, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict
    ) -> Dict[Text, Any]:
        tipo = _normalizar_tipo(value)
        if self._es_direccion(tracker):
            return {"tipo_porton": _normalizar_tipo(_valor_previo(tracker, "tipo_porton"))}
        if tipo is None:
            # Una entidad dudosa (DIET leyó "dos" como tipo en "tres por dos veinte") no borra el tipo ya elegido.
            previo = _normalizar_tipo(_valor_previo(tracker, "tipo_porton"))
            if previo:
                return {"tipo_porton": previo}
            if tracker.get_slot("requested_slot") == "tipo_porton":
                dispatcher.utter_message(response="utter_tipo_porton_invalido")
            return {"tipo_porton": None}
        # Si eligió la madera en un mensaje anterior (p. ej. antes que el tipo), debe tener precio para este tipo.
        # Si la nombró en este mismo mensaje, la revisa validate_tipo_madera.
        if tracker.get_slot("tipo_madera") and "tipo_madera" not in tracker.slots_to_validate():
            return {"tipo_porton": tipo, **await self._madera_para(tracker.get_slot("tipo_madera"), tipo, dispatcher)}
        return {"tipo_porton": tipo}

    async def validate_tipo_madera(
        self, value: Any, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict
    ) -> Dict[Text, Any]:
        tipo = _normalizar_tipo(tracker.get_slot("tipo_porton"))
        # Si el bot no está preguntando la madera y ya había una elegida, una entidad dudosa no la borra ni genera avisos.
        previa = {"tipo_madera": _valor_previo(tracker, "tipo_madera"), "madera_id": _valor_previo(tracker, "madera_id")}
        if self._es_direccion(tracker):
            return previa
        diseno = _diseno_elegido(tracker)
        if previa["madera_id"] and tracker.get_slot("requested_slot") != "tipo_madera":
            resultado = await self._madera_para(value, tipo, dispatcher, avisar=False, diseno=diseno)
            return resultado if resultado["madera_id"] else previa
        return await self._madera_para(value, tipo, dispatcher, diseno=diseno)

    @staticmethod
    async def _madera_para(
        nombre: Any, tipo: Optional[Text], dispatcher: CollectingDispatcher, avisar: bool = True, diseno: Optional[Text] = None
    ) -> Dict[Text, Any]:
        """{tipo_madera, madera_id} si la madera existe y tiene precio para ese tipo de portón (y es del material del
        diseño elegido); si no, ambos en None."""
        vacio = {"tipo_madera": None, "madera_id": None}
        try:
            maderas = await _maderas_para(tipo, diseno)
        except backend.ErrorBackend:
            logger.exception("No se pudieron leer las maderas")
            dispatcher.utter_message(response="utter_error_backend")
            return vacio
        madera = buscar_madera(nombre if isinstance(nombre, str) else None, maderas)
        if madera:
            return {"tipo_madera": madera["nombre"], "madera_id": madera["id"]}
        if not avisar or material_nombrado(nombre, por_material(maderas), exacto=True) or parecidas(nombre, maderas):
            # Eligió el material (el botón «Madera») o nombró varias a medias ("tarara"): la pregunta siguiente ofrece
            # solo esas opciones.
            return vacio
        opciones = ", ".join(m["nombre"] for m in maderas)
        porton = " para ese diseño" if diseno else (f" para portones {tipo}s" if tipo else "")
        dispatcher.utter_message(text=f"No tenemos «{nombre}»{porton}. Trabajamos con: {opciones}." if opciones else "Por ahora no tengo maderas disponibles.")
        return vacio

    def validate_ancho(
        self, value: Any, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict
    ) -> Dict[Text, Any]:
        if self._es_direccion(tracker):
            return {"ancho": _valor_previo(tracker, "ancho")}
        return _validar_medida("ancho", value, dispatcher, tracker)

    def validate_alto(
        self, value: Any, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict
    ) -> Dict[Text, Any]:
        if self._es_direccion(tracker):
            return {"alto": _valor_previo(tracker, "alto")}
        return _validar_medida("alto", value, dispatcher, tracker)

    async def extract_medidas_confirmadas(
        self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict
    ) -> Dict[Text, Any]:
        # "De acuerdo" o "confirmo" que el modelo leyó como aceptar una cotización: sin el código que trae el botón
        # «Sí, agendar», es la respuesta a "¿las medidas son correctas?" (y no cierra la solicitud).
        if (
            tracker.get_slot("requested_slot") == "medidas_confirmadas"
            and _intent(tracker) == "aceptar_cotizacion"
            and not _codigo_pedido(tracker)
        ):
            return {"medidas_confirmadas": True}
        return {}

    def validate_medidas_confirmadas(
        self, value: Any, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict
    ) -> Dict[Text, Any]:
        if _medidas_cambiaron(tracker):
            # "No, es 3 por 2": se toman las nuevas medidas y se vuelven a confirmar.
            return {"medidas_confirmadas": None}
        if value is True:
            return {"medidas_confirmadas": True}
        if value is False:
            dispatcher.utter_message(response="utter_corregir_medidas")
            return {"ancho": None, "alto": None, "medidas_confirmadas": None}
        return {"medidas_confirmadas": None}

    def validate_accesorios(
        self, value: Any, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict
    ) -> Dict[Text, Any]:
        if value is None:
            return {"accesorios": None}
        if self._es_direccion(tracker):
            return {"accesorios": _valor_previo(tracker, "accesorios")}
        familias = _normalizar_accesorios(value)
        if value and not familias:
            dispatcher.utter_message(response="utter_accesorio_desconocido")
            return {"accesorios": None}
        if _intent(tracker) == "agregar_accesorio":
            # "También con puerta": se suma a lo que ya había elegido.
            previas = _normalizar_accesorios(_valor_previo(tracker, "accesorios"))
            familias = list(dict.fromkeys(previas + familias))
        return {"accesorios": familias}

class ActionSolicitarCotizacion(Action):
    """Envía la solicitud del portón al backend, que la deja para Ventas y avisa a la encargada. El bot no da precio: le
    confirma al cliente lo que pidió y que la proforma con el precio le llega por este chat en menos de 24 horas."""

    def name(self) -> Text:
        return "action_solicitar_cotizacion"

    async def run(self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict) -> List[EventType]:
        tipo = _normalizar_tipo(tracker.get_slot("tipo_porton"))
        ancho, alto = _medidas(tracker)
        familias = _normalizar_accesorios(tracker.get_slot("accesorios"))
        ubicacion = tracker.get_slot("ubicacion") or {}
        codigo_diseno = tracker.get_slot("diseno")
        try:
            catalogo = await backend.obtener_catalogo()
            compatibles = _accesorios_compatibles(catalogo, tipo)
            sin_catalogo = [f for f in familias if f not in compatibles]
            if sin_catalogo:
                logger.warning("Accesorios sin equivalente para portón %s: %s", tipo, sin_catalogo)
            diseno = portones.buscar_diseno(codigo_diseno, portones.disenos_del_tipo(catalogo, tipo))
            solicitud: Dict[Text, Any] = {
                "wa_id": tracker.sender_id,
                "tipo_porton": tipo.upper(),
                "madera_id": tracker.get_slot("madera_id"),
                "ancho_m": float(ancho),
                "alto_m": float(alto),
                "accesorios": [compatibles[f]["codigo"] for f in familias if f in compatibles],
            }
            if diseno:
                solicitud["diseno"] = diseno["codigo"]
            elif codigo_diseno == portones.OTRO_DISENO:
                solicitud["observaciones"] = "Quiere otro diseño, que no está en el catálogo: conversarlo con el cliente."
            if ubicacion.get("direccion"):
                solicitud["direccion"] = ubicacion["direccion"]
            if ubicacion.get("lat") is not None:
                solicitud["ubicacion"] = {"lat": ubicacion["lat"], "lng": ubicacion["lng"]}
            pedido = await backend.solicitar_cotizacion_porton(solicitud)
        except backend.ErrorBackend:
            # Los datos se conservan: si el cliente lo vuelve a pedir, se reintenta sin preguntar todo de nuevo.
            logger.exception("No se pudo registrar la solicitud de cotización de %s", tracker.sender_id)
            dispatcher.utter_message(response="utter_error_backend")
            return [SlotSet("pedido_codigo", None)]

        accesorios = [compatibles[f]["nombre"].lower() for f in familias if f in compatibles]
        dispatcher.utter_message(
            text=portones.mensaje_solicitud(
                pedido["codigo"], tipo, diseno, ancho, alto, tracker.get_slot("tipo_madera"), accesorios, ubicacion
            )
        )
        return [SlotSet(slot, None) for slot in SLOTS_COTIZACION + SLOTS_PEDIDO]


class ValidarFormularioConfirmarPedido(FormValidationAction):
    def name(self) -> Text:
        return "validate_formulario_confirmar_pedido"

    async def required_slots(
        self, domain_slots: List[Text], dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict
    ) -> List[Text]:
        # Si la cotización falló no hay pedido: el formulario termina sin preguntar. El horario de la reunión
        # solo se pregunta si el cliente quiere agendarla.
        if not tracker.get_slot("pedido_codigo"):
            return []
        return ["pedido_confirmado"] + (["preferencia_reunion"] if tracker.get_slot("pedido_confirmado") else [])

    def validate_pedido_confirmado(
        self, value: Any, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict
    ) -> Dict[Text, Any]:
        if not isinstance(value, bool):
            return {"pedido_confirmado": None}
        # «Sí, agendar» de la cotización que envió Ventas trae su código: puede ser otro pedido que el de esta pregunta
        # (p. ej. llegó mientras confirmaba un parque). Se agenda el del botón; el otro queda cotizado.
        codigo = _codigo_pedido(tracker) if value and _intent(tracker) == "aceptar_cotizacion" else None
        if codigo and codigo != tracker.get_slot("pedido_codigo"):
            return {"pedido_confirmado": True, "pedido_codigo": codigo}
        return {"pedido_confirmado": value}

    def validate_preferencia_reunion(
        self, value: Any, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict
    ) -> Dict[Text, Any]:
        texto = value.strip()[:300] if isinstance(value, str) else ""
        # El payload de un botón ("/hablar_con_asesor") no es un horario: se vuelve a preguntar.
        return {"preferencia_reunion": None if texto.startswith("/") else (texto or None)}


class ActionProcesarConfirmacionPedido(Action):
    """Cotización aceptada → solicitud de reunión con un asesor (sin cobro). No aceptada → la cotización queda guardada."""

    def name(self) -> Text:
        return "action_procesar_confirmacion_pedido"

    async def run(self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict) -> List[EventType]:
        codigo = tracker.get_slot("pedido_codigo")
        reinicio = [SlotSet(slot, None) for slot in SLOTS_PEDIDO]
        if not codigo:
            return reinicio

        if not tracker.get_slot("pedido_confirmado"):
            dispatcher.utter_message(
                text=f"Entendido. Su cotización *{codigo}* queda guardada. "
                "Cuando quiera agendar la reunión con un asesor, escríbanos por aquí."
            )
            return reinicio

        preferencia = tracker.get_slot("preferencia_reunion")
        try:
            await backend.solicitar_reunion(codigo, tracker.sender_id, preferencia)
            negocio = await backend.obtener_negocio()
        except backend.ErrorBackend:
            logger.exception("No se pudo registrar la reunión del pedido %s", codigo)
            dispatcher.utter_message(text="No pude registrar su solicitud en este momento. Un asesor le escribirá en breve por este chat.")
            return reinicio

        anticipo = f"{Decimal(str(negocio['anticipo_pct'])).normalize():f}".replace(".", ",")
        dispatcher.utter_message(
            text=f"¡Listo! Registramos su solicitud de reunión para el pedido *{codigo}*"
            + (f" ({preferencia})" if preferencia else "")
            + ". Un asesor le escribirá para confirmar el día y la hora. "
            f"Para iniciar la fabricación se pide un anticipo del {anticipo} % y el saldo se paga al momento de la instalación."
        )
        return reinicio


class ActionAceptarCotizacion(Action):
    """«Sí, agendar» en la cotización que envió Ventas (o "acepto la cotización"): deja el pedido listo para que el
    formulario de confirmación pregunte el día y horario de la reunión. Si no hay una cotización que aceptar, lo explica y
    el formulario termina sin preguntar."""

    def name(self) -> Text:
        return "action_aceptar_cotizacion"

    async def run(self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict) -> List[EventType]:
        sin_pedido = [SlotSet(slot, None) for slot in SLOTS_PEDIDO]
        try:
            codigo, pedido = await _cotizacion_del_cliente(tracker)
        except backend.ErrorBackend:
            logger.exception("No se pudieron leer los pedidos de %s", tracker.sender_id)
            dispatcher.utter_message(response="utter_error_backend")
            return sin_pedido
        if not pedido:
            texto = f"No encuentro el pedido {codigo} a su nombre." if codigo else "No encuentro una cotización a su nombre."
            dispatcher.utter_message(text=f"{texto} Si quiere, le preparo una ahora mismo.")
            return sin_pedido
        if pedido["estado"] == POR_COTIZAR:
            dispatcher.utter_message(text=EN_REVISION.format(codigo=pedido["codigo"]))
            return sin_pedido
        if pedido["estado"] != COTIZADO:
            # Ya pidió la reunión, o el pedido avanzó: se le cuenta en qué está.
            dispatcher.utter_message(text=describir_pedido(pedido))
            return sin_pedido
        return [SlotSet("pedido_codigo", pedido["codigo"]), SlotSet("pedido_confirmado", True), SlotSet("preferencia_reunion", None)]


class ActionVerCotizacion(Action):
    """«Ver proforma» (botón de la plantilla, si la cotización llegó después de 24 h sin escribir) o "envíeme la
    proforma": el backend adjunta el PDF y, si todavía no pidió la reunión, se le pregunta con los mismos botones."""

    def name(self) -> Text:
        return "action_ver_cotizacion"

    async def run(self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict) -> List[EventType]:
        try:
            codigo, pedido = await _cotizacion_del_cliente(tracker)
        except backend.ErrorBackend:
            logger.exception("No se pudieron leer los pedidos de %s", tracker.sender_id)
            dispatcher.utter_message(response="utter_error_backend")
            return []
        if not pedido:
            texto = f"No encuentro el pedido {codigo} a su nombre." if codigo else "No encuentro una cotización a su nombre."
            dispatcher.utter_message(text=f"{texto} Si quiere, le preparo una ahora mismo.")
            return []
        if pedido["estado"] == POR_COTIZAR:
            dispatcher.utter_message(text=EN_REVISION.format(codigo=pedido["codigo"]))
            return []
        dispatcher.utter_message(json_message={"adjunto": "proforma", "pedido": pedido["codigo"]})
        if pedido["estado"] == COTIZADO:
            dispatcher.utter_message(
                text=f"Aquí tiene la proforma de su pedido *{pedido['codigo']}*. {PREGUNTA_REUNION}",
                buttons=_botones_cotizacion(pedido["codigo"]),
            )
        else:
            dispatcher.utter_message(text=f"Aquí tiene la proforma de su pedido *{pedido['codigo']}*.")
        return []


class ActionRecibirUbicacion(Action):
    """"Le mando mi ubicación" sin la ubicación (durante la solicitud: se le explica cómo enviarla), o una ubicación fuera
    de la solicitud de un portón. Si en realidad pregunta dónde está el negocio ("mándeme su ubicación"), se le responde
    eso: las dos frases se parecen mucho y el modelo las confunde."""

    def name(self) -> Text:
        return "action_recibir_ubicacion"

    async def run(self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict) -> List[EventType]:
        texto = tracker.latest_message.get("text") or ""
        compartida = portones.ubicacion_compartida(tracker.latest_message.get("entities", []))
        if not compartida and re.search(PIDE_UBICACION_DEL_NEGOCIO, _texto(tracker)):
            return await ActionInformarNegocio().run(dispatcher, tracker, domain)
        formulario = tracker.active_loop.get("name")
        if formulario == "formulario_cotizacion":
            dispatcher.utter_message(response="utter_como_enviar_ubicacion")
            return []
        if formulario:
            # Confirmando la reunión: el lugar de la instalación se conversa con el asesor.
            dispatcher.utter_message(response="utter_no_entendi_formulario")
            return []
        inicio = "Recibí su ubicación." if compartida else "Con gusto."
        dispatcher.utter_message(
            text=f"{inicio} La ubicación se la pido al final de la solicitud de cotización de un portón, para calcular "
            "la instalación. ¿En qué le puedo ayudar?",
            buttons=[
                {"title": "Cotizar portón", "payload": "/cotizar_porton"},
                {"title": "Ver parques", "payload": "/consultar_parques"},
                {"title": "Hablar con asesor", "payload": "/hablar_con_asesor"},
            ],
        )
        logger.info("Ubicación fuera de una solicitud de %s: %s", tracker.sender_id, texto[:80])
        return []


class ActionInformarNegocio(Action):
    """Consultas generales (ubicación, horario, formas de pago, tiempo de fabricación, cobertura). Nunca hay cobro."""

    def name(self) -> Text:
        return "action_informar_negocio"

    async def run(self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict) -> List[EventType]:
        try:
            negocio = await backend.obtener_negocio()
        except backend.ErrorBackend:
            logger.exception("No se pudieron leer los datos del negocio")
            dispatcher.utter_message(response="utter_error_backend")
            return []
        dispatcher.utter_message(text=responder(tracker.latest_message.get("text") or "", negocio))
        return []


class ActionConsultarEstadoPedido(Action):
    """"¿Cómo va mi pedido?": estado, etapa y saldo de los pedidos del cliente que escribe (o de uno, por su código)."""

    def name(self) -> Text:
        return "action_consultar_estado_pedido"

    async def run(self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict) -> List[EventType]:
        codigo = _codigo_pedido(tracker)
        try:
            pedidos = await backend.estado_pedidos(tracker.sender_id, codigo)
        except backend.ErrorBackend:
            logger.exception("No se pudo consultar el estado de los pedidos de %s", tracker.sender_id)
            dispatcher.utter_message(response="utter_error_backend")
            return []
        if codigo and not pedidos:
            dispatcher.utter_message(text=f"No encuentro el pedido {codigo} a su nombre. Revise el código, por favor.")
            return []
        dispatcher.utter_message(text=describir_pedidos(pedidos))
        return []


class ActionDerivarAsesor(Action):
    """"Hablar con asesor" (o "Tengo dudas"): el backend avisa al encargado por WhatsApp con el nombre, el número, la
    consulta y el último pedido del cliente; el asesor lo contacta desde su propio teléfono."""

    def name(self) -> Text:
        return "action_derivar_asesor"

    async def run(self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict) -> List[EventType]:
        try:
            await backend.solicitar_asesor(tracker.sender_id, consulta_previa(tracker.events))
            avisado = True
        except backend.ErrorBackend:
            logger.exception("No se pudo avisar al encargado que %s pide un asesor", tracker.sender_id)
            avisado = False
        try:
            negocio = await backend.obtener_negocio()
        except backend.ErrorBackend:
            negocio = None
        dispatcher.utter_message(text=mensaje_asesor(negocio, avisado))
        return []


class ActionReiniciarCotizacion(Action):
    def name(self) -> Text:
        return "action_reiniciar_cotizacion"

    async def run(self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict) -> List[EventType]:
        return [SlotSet(slot, None) for slot in SLOTS_COTIZACION + SLOTS_PEDIDO]


class ActionRegistrarNoEntendido(Action):
    """Guarda en el backend el mensaje que no se entendió (nlu_fallback), con las intenciones más probables y el
    formulario activo, para reentrenar el NLU con frases reales. No responde nada: la respuesta la da la regla
    ("Disculpe, no le entendí"). Si el backend falla, la conversación sigue igual."""

    def name(self) -> Text:
        return "action_registrar_no_entendido"

    async def run(self, dispatcher: CollectingDispatcher, tracker: Tracker, domain: DomainDict) -> List[EventType]:
        mensaje = tracker.latest_message or {}
        texto = no_entendidos.texto_a_registrar(mensaje)
        if texto is None:
            return []
        try:
            await backend.registrar_no_entendido(
                tracker.sender_id,
                texto,
                no_entendidos.intenciones_probables(mensaje),
                tracker.active_loop.get("name"),
            )
        except backend.ErrorBackend:
            logger.warning("No se pudo registrar el mensaje no entendido de %s", tracker.sender_id, exc_info=True)
        return []
