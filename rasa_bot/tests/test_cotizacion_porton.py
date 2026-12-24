"""Pruebas de la solicitud de cotización de portones (pedido del dueño, 2026-12-22): el bot no da precios ni dice si hay
stock; arma la solicitud (diseño, medidas referenciales, madera, accesorios y ubicación) y Ventas envía la proforma.
Desde el 2026-12-23 el diseño define el material: uno de aluminio no pregunta el material; uno de madera ofrece maderas.

Ejecutar desde rasa_bot/:  .venv\\Scripts\\python -m unittest discover -s tests -v
"""
import asyncio
import json
import unittest
from unittest.mock import AsyncMock, patch

from rasa_sdk import Tracker
from rasa_sdk.events import SlotSet
from rasa_sdk.executor import CollectingDispatcher

from actions import backend, portones
from actions.actions import (
    SLOTS_COTIZACION,
    ActionAceptarCotizacion,
    ActionMostrarCatalogo,
    ActionPreguntarAccesorios,
    ActionPreguntarDiseno,
    ActionPreguntarMadera,
    ActionPreguntarUbicacion,
    ActionRecibirUbicacion,
    ActionSolicitarCotizacion,
    ActionVerCotizacion,
    ValidarFormularioConfirmarPedido,
    ValidarFormularioCotizacion,
    _normalizar_accesorios,
)

# Como lo devuelve GET /api/internal/catalogo: sin precios de portones ni de accesorios.
DISENOS = [
    {"codigo": "CLASICO", "tipo_porton": "CORREDIZO", "nombre": "Clásico", "descripcion": "Tablas verticales.",
     "material": "MADERA", "fotos": ["https://machobol.test/portones/clasico-1.jpg"]},
    {"codigo": "MODERNO", "tipo_porton": "CORREDIZO", "nombre": "Moderno", "descripcion": None, "material": "ALUMINIO",
     "fotos": []},
    {"codigo": "RUSTICO", "tipo_porton": "BATIENTE", "nombre": "Rústico", "descripcion": None, "material": None, "fotos": []},
]
ACCESORIOS = [
    {"codigo": "MOTOR_CORREDIZO", "nombre": "Motor para portón corredizo", "tipo_adicional": "ACCESORIO", "tipo_porton_compatible": "CORREDIZO"},
    {"codigo": "MOTOR_BATIENTE", "nombre": "Motor para portón batiente", "tipo_adicional": "ACCESORIO", "tipo_porton_compatible": "BATIENTE"},
    {"codigo": "PUERTA_INGRESO", "nombre": "Puerta de ingreso peatonal", "tipo_adicional": "ACCESORIO", "tipo_porton_compatible": None},
]
CATALOGO = {
    "categorias": [{
        "nombre": "Portones",
        "productos": [
            {"nombre": "Portón Corredizo", "modo_precio": "POR_M2", "tipo_porton": "CORREDIZO", "fotos": [],
             "maderas": [{"madera_id": 1, "madera": "Cedro 1″"}, {"madera_id": 2, "madera": "Tajibo 1″"}]},
        ],
    }],
    "disenos": DISENOS,
    "accesorios": ACCESORIOS,
}
SIN_DISENOS = {**CATALOGO, "disenos": []}
# Como lo devuelve GET /api/internal/maderas: nombres y material, sin precios.
MADERAS = [
    {"id": 1, "nombre": "Cedro 1″", "especie": "Cedro", "espesor_pulg": "1.00", "material": "MADERA"},
    {"id": 2, "nombre": "Tajibo 1″", "especie": "Tajibo", "espesor_pulg": "1.00", "material": "MADERA"},
]
ALUMINIO = {"id": 3, "nombre": "Aluminio", "especie": "Aluminio", "espesor_pulg": "1.00", "material": "ALUMINIO"}
PIN = [{"entity": "latitud", "value": -17.8058}, {"entity": "longitud", "value": -63.2072}]


def tracker(slots, texto="", entidades=None, pregunta=None, intent=None, eventos=None, formulario="formulario_cotizacion"):
    return Tracker(
        "59170000001", {**slots, "requested_slot": pregunta},
        {"text": texto, "entities": entidades or [], "intent": {"name": intent} if intent else {}},
        eventos if eventos is not None else [{"event": "user", "text": texto}], False, None, {"name": formulario}, None,
    )


def correr(corutina):
    return asyncio.run(corutina)


def con_catalogo(catalogo=CATALOGO):
    return patch("actions.backend.obtener_catalogo", AsyncMock(return_value=catalogo))


def slots_de(eventos):
    return {e["name"]: e["value"] for e in eventos if e.get("event") == "slot"}


class Accesorios(unittest.TestCase):
    def test_motor_y_puerta_a_la_vez(self):
        self.assertEqual(_normalizar_accesorios("ambos"), ["motor", "puerta_ingreso"])
        self.assertEqual(_normalizar_accesorios(["los dos"]), ["motor", "puerta_ingreso"])
        self.assertEqual(_normalizar_accesorios(["motor", "puerta"]), ["motor", "puerta_ingreso"])
        self.assertEqual(_normalizar_accesorios("motor"), ["motor"])

    def test_escribir_los_dos_cuando_el_bot_pregunta_los_accesorios(self):
        formulario = ValidarFormularioCotizacion()
        for texto in ("los dos", "ambos por favor", "quiero motor y puerta"):
            resultado = correr(formulario.extract_accesorios(CollectingDispatcher(), tracker({}, texto, pregunta="accesorios"), {}))
            self.assertEqual(resultado, {"accesorios": ["motor", "puerta_ingreso"]}, texto)
        resultado = correr(formulario.extract_accesorios(CollectingDispatcher(), tracker({}, "ninguno", pregunta="accesorios"), {}))
        self.assertEqual(resultado, {"accesorios": []})

    def test_la_pregunta_ofrece_motor_puerta_ambos_y_ninguno_sin_precios(self):
        dispatcher = CollectingDispatcher()
        with con_catalogo():
            correr(ActionPreguntarAccesorios().run(dispatcher, tracker({"tipo_porton": "corredizo"}), {}))
        mensaje = dispatcher.messages[0]
        self.assertEqual([b["title"] for b in mensaje["buttons"]], ["Motor", "Puerta de ingreso", "Motor y puerta", "Ninguno"])
        self.assertIn('"ambos"', mensaje["buttons"][2]["payload"])
        self.assertNotIn("Bs", mensaje["text"])


class SinPreciosNiStock(unittest.TestCase):
    def test_la_pregunta_por_la_madera_solo_nombra_las_maderas(self):
        dispatcher = CollectingDispatcher()
        with patch("actions.backend.maderas_disponibles", AsyncMock(return_value=MADERAS)) as maderas:
            correr(ActionPreguntarMadera().run(dispatcher, tracker({"tipo_porton": "corredizo", "ancho": 4.0, "alto": 2.2}), {}))
        maderas.assert_awaited_once_with("corredizo", None)
        mensaje = dispatcher.messages[0]
        self.assertEqual(mensaje["text"], "¿En qué madera quiere su portón corredizo?")
        self.assertEqual([b["title"] for b in mensaje["buttons"]], ["Cedro 1″", "Tajibo 1″"])

    def test_el_catalogo_no_da_precios_de_portones(self):
        dispatcher = CollectingDispatcher()
        with con_catalogo():
            correr(ActionMostrarCatalogo().run(dispatcher, tracker({}, formulario=None), {}))
        texto = dispatcher.messages[0]["text"]
        self.assertIn("• Portón Corredizo: a medida, en Cedro 1″ o Tajibo 1″", texto)
        self.assertIn("• Motor para portón corredizo", texto)
        self.assertNotIn("Bs", texto)
        self.assertIn("se lo envía nuestra encargada de ventas", texto)


class Disenos(unittest.TestCase):
    def test_solo_se_pregunta_el_diseno_si_hay_disenos_de_ese_tipo(self):
        formulario = ValidarFormularioCotizacion()
        dominio = ["tipo_porton", "diseno", "ancho", "alto", "medidas_confirmadas", "tipo_madera", "accesorios", "ubicacion"]
        with con_catalogo():
            con = correr(formulario.required_slots(dominio, CollectingDispatcher(), tracker({"tipo_porton": "corredizo"}), {}))
        with con_catalogo(SIN_DISENOS):
            sin = correr(formulario.required_slots(dominio, CollectingDispatcher(), tracker({"tipo_porton": "corredizo"}), {}))
        with patch("actions.backend.obtener_catalogo", AsyncMock(side_effect=backend.ErrorBackend("caído"))):
            caido = correr(formulario.required_slots(dominio, CollectingDispatcher(), tracker({"tipo_porton": "corredizo"}), {}))
        self.assertEqual(con, dominio)
        self.assertNotIn("diseno", sin)
        self.assertNotIn("diseno", caido)  # sin catálogo, la solicitud sigue sin el diseño
        self.assertEqual(len(sin), len(dominio) - 1)

    def test_la_pregunta_muestra_una_tarjeta_por_diseno_del_tipo_y_otro_diseno(self):
        dispatcher = CollectingDispatcher()
        with con_catalogo():
            eventos = correr(ActionPreguntarDiseno().run(dispatcher, tracker({"tipo_porton": "corredizo"}, pregunta="diseno"), {}))
        self.assertEqual(eventos, [])
        tarjetas = [m["custom"]["tarjeta"] for m in dispatcher.messages[:-1]]
        self.assertEqual([t["texto"] for t in tarjetas], ["*Clásico*\nTablas verticales.", "*Moderno*"])  # sin el batiente
        self.assertEqual(tarjetas[0]["imagen"], "https://machobol.test/portones/clasico-1.jpg")
        self.assertIsNone(tarjetas[1]["imagen"])
        self.assertEqual(json.loads(tarjetas[0]["botones"][0]["payload"][len("/elegir_diseno"):]), {"diseno": "CLASICO"})
        self.assertEqual(dispatcher.messages[-1]["buttons"], [portones.BOTON_OTRO_DISENO])
        self.assertNotIn("Bs", json.dumps(dispatcher.messages, ensure_ascii=False))

    def test_al_repetir_la_pregunta_no_reenvia_las_fotos(self):
        primera = CollectingDispatcher()
        with con_catalogo():
            correr(ActionPreguntarDiseno().run(primera, tracker({"tipo_porton": "corredizo"}, pregunta="diseno"), {}))
        eventos = [
            {"event": "slot", "name": "requested_slot", "value": "tipo_porton"},
            {"event": "slot", "name": "requested_slot", "value": "diseno"},
            *({"event": "bot", "text": m.get("text"), "data": {"custom": m.get("custom")}} for m in primera.messages),
            {"event": "user", "text": "el de la foto"},
        ]
        segunda = CollectingDispatcher()
        with con_catalogo():
            correr(ActionPreguntarDiseno().run(segunda, tracker({"tipo_porton": "corredizo"}, pregunta="diseno", eventos=eventos), {}))
        self.assertEqual(len(segunda.messages), 1)
        self.assertIn("debajo de la foto", segunda.messages[0]["text"])
        # En una solicitud nueva (el formulario pidió otro dato desde entonces) sí se muestran de nuevo.
        self.assertFalse(portones.ya_mostro_disenos(eventos + [{"event": "slot", "name": "requested_slot", "value": None}]))

    def test_si_el_catalogo_falla_al_preguntar_no_queda_en_silencio(self):
        dispatcher = CollectingDispatcher()
        with patch("actions.backend.obtener_catalogo", AsyncMock(side_effect=backend.ErrorBackend("caído"))):
            eventos = correr(ActionPreguntarDiseno().run(dispatcher, tracker({"tipo_porton": "corredizo"}, pregunta="diseno"), {}))
        self.assertEqual(eventos, [])  # no inventa «otro diseño»
        self.assertEqual(dispatcher.messages[0]["response"], "utter_error_backend")
        sin = CollectingDispatcher()
        with con_catalogo(SIN_DISENOS):
            correr(ActionPreguntarDiseno().run(sin, tracker({"tipo_porton": "corredizo"}, pregunta="diseno"), {}))
        self.assertEqual(sin.messages[0]["buttons"], [portones.BOTON_OTRO_DISENO])

    def test_el_boton_el_nombre_o_pedir_otro_diseno(self):
        formulario = ValidarFormularioCotizacion()
        casos = [
            (tracker({"tipo_porton": "corredizo"}, "/elegir_diseno", [{"entity": "diseno", "value": "MODERNO"}]), {"diseno": "MODERNO"}),
            (tracker({"tipo_porton": "corredizo"}, "me gusta el clásico", pregunta="diseno"), {"diseno": "CLASICO"}),
            (tracker({"tipo_porton": "corredizo"}, "tengo mi propio diseño", pregunta="diseno"), {"diseno": "OTRO"}),
            (tracker({"tipo_porton": "corredizo"}, "ninguno de esos", pregunta="diseno", intent="negar"), {"diseno": "OTRO"}),
            (tracker({"tipo_porton": "corredizo"}, "el de la foto", pregunta="diseno"), {}),
            # Si no se está preguntando el diseño, un texto no lo cambia.
            (tracker({"tipo_porton": "corredizo"}, "el clásico", pregunta="ancho"), {}),
        ]
        with con_catalogo():
            for t, esperado in casos:
                self.assertEqual(correr(formulario.extract_diseno(CollectingDispatcher(), t, {})), esperado, t.latest_message["text"])

    def test_valida_que_el_diseno_sea_de_ese_tipo_de_porton(self):
        formulario = ValidarFormularioCotizacion()
        dispatcher = CollectingDispatcher()
        with con_catalogo(), patch("actions.backend.maderas_disponibles", AsyncMock(return_value=MADERAS)):
            bien = correr(formulario.validate_diseno("CLASICO", dispatcher, tracker({"tipo_porton": "corredizo"}), {}))
            otro = correr(formulario.validate_diseno("OTRO", dispatcher, tracker({"tipo_porton": "corredizo"}), {}))
            batiente = correr(formulario.validate_diseno("RUSTICO", dispatcher, tracker({"tipo_porton": "corredizo"}), {}))
        self.assertEqual(bien, {"diseno": "CLASICO"})
        self.assertEqual(otro, {"diseno": "OTRO"})
        self.assertEqual(batiente, {"diseno": None})
        self.assertIn("ya no está en nuestro catálogo", dispatcher.messages[0]["text"])


class MaterialDelDiseno(unittest.TestCase):
    def test_un_diseno_de_aluminio_no_pregunta_el_material(self):
        formulario = ValidarFormularioCotizacion()
        with con_catalogo(), patch("actions.backend.maderas_disponibles", AsyncMock(return_value=[ALUMINIO])) as maderas:
            resultado = correr(formulario.validate_diseno("MODERNO", CollectingDispatcher(), tracker({"tipo_porton": "corredizo"}), {}))
        maderas.assert_awaited_once_with("corredizo", "MODERNO")
        self.assertEqual(resultado, {"diseno": "MODERNO", "tipo_madera": "Aluminio", "madera_id": 3})

    def test_un_diseno_de_madera_borra_el_aluminio_nombrado_antes(self):
        formulario = ValidarFormularioCotizacion()
        con_aluminio = tracker({"tipo_porton": "corredizo", "tipo_madera": "Aluminio", "madera_id": 3})
        con_tajibo = tracker({"tipo_porton": "corredizo", "tipo_madera": "Tajibo 1″", "madera_id": 2})
        with con_catalogo(), patch("actions.backend.maderas_disponibles", AsyncMock(return_value=MADERAS)):
            borra = correr(formulario.validate_diseno("CLASICO", CollectingDispatcher(), con_aluminio, {}))
            conserva = correr(formulario.validate_diseno("CLASICO", CollectingDispatcher(), con_tajibo, {}))
        self.assertEqual(borra, {"diseno": "CLASICO", "tipo_madera": None, "madera_id": None})
        self.assertEqual(conserva, {"diseno": "CLASICO"})

    def test_la_pregunta_ofrece_solo_el_material_del_diseno(self):
        con_diseno = CollectingDispatcher()
        with patch("actions.backend.maderas_disponibles", AsyncMock(return_value=MADERAS)) as maderas:
            correr(ActionPreguntarMadera().run(con_diseno, tracker({"tipo_porton": "corredizo", "diseno": "CLASICO"}), {}))
        maderas.assert_awaited_once_with("corredizo", "CLASICO")
        self.assertEqual(con_diseno.messages[0]["text"], "¿En qué madera quiere su portón corredizo?")
        # Con «Otro diseño» se ofrecen todos, y con aluminio entre ellos la pregunta es por el material.
        otro = CollectingDispatcher()
        with patch("actions.backend.maderas_disponibles", AsyncMock(return_value=[ALUMINIO, *MADERAS])) as maderas:
            correr(ActionPreguntarMadera().run(otro, tracker({"tipo_porton": "corredizo", "diseno": "OTRO"}), {}))
        maderas.assert_awaited_once_with("corredizo", None)
        self.assertEqual(otro.messages[0]["text"], "¿En qué material quiere su portón corredizo?")
        self.assertEqual([b["title"] for b in otro.messages[0]["buttons"]], ["Aluminio", "Cedro 1″", "Tajibo 1″"])

    def test_no_acepta_aluminio_para_un_diseno_de_madera(self):
        formulario = ValidarFormularioCotizacion()
        dispatcher = CollectingDispatcher()
        t = tracker({"tipo_porton": "corredizo", "diseno": "CLASICO"}, "aluminio", pregunta="tipo_madera")
        with patch("actions.backend.maderas_disponibles", AsyncMock(return_value=MADERAS)) as maderas:
            resultado = correr(formulario.validate_tipo_madera("aluminio", dispatcher, t, {}))
        maderas.assert_awaited_with("corredizo", "CLASICO")
        self.assertEqual(resultado, {"tipo_madera": None, "madera_id": None})
        self.assertEqual(dispatcher.messages[0]["text"], "No tenemos «aluminio» para ese diseño. Trabajamos con: Cedro 1″, Tajibo 1″.")

    def test_el_catalogo_nombra_todos_los_materiales(self):
        catalogo = {**CATALOGO, "categorias": [{"nombre": "Portones", "productos": [{
            **CATALOGO["categorias"][0]["productos"][0],
            "maderas": [{"madera_id": 3, "madera": "Aluminio"}, {"madera_id": 1, "madera": "Cedro 1″"}, {"madera_id": 2, "madera": "Tajibo 1″"}],
        }]}]}
        dispatcher = CollectingDispatcher()
        with con_catalogo(catalogo):
            correr(ActionMostrarCatalogo().run(dispatcher, tracker({}, formulario=None), {}))
        self.assertIn("• Portón Corredizo: a medida, en Aluminio, Cedro 1″ o Tajibo 1″", dispatcher.messages[0]["text"])

    def test_con_mas_de_diez_opciones_pregunta_primero_el_material(self):
        # Las 10 maderas de portón del dueño (reunión del 2026-12-23) y el aluminio no caben en una lista de WhatsApp.
        especies = ["Curupau", "Cuta", "Moradillo", "Paquio", "Roble", "Sirari", "Tajibo", "Tarara amarilla",
                    "Tarara colorada", "Verdolago"]
        opciones = [ALUMINIO] + [
            {"id": 10 + i, "nombre": e, "especie": e, "espesor_pulg": "1.00", "material": "MADERA"} for i, e in enumerate(especies)
        ]
        slots = {"tipo_porton": "corredizo", "diseno": "OTRO"}
        primera = CollectingDispatcher()
        with patch("actions.backend.maderas_disponibles", AsyncMock(return_value=opciones)):
            correr(ActionPreguntarMadera().run(primera, tracker(slots, "sí", pregunta="tipo_madera"), {}))
        self.assertEqual(primera.messages[0]["text"], "¿Su portón corredizo lo quiere de madera o de aluminio?")
        self.assertEqual(primera.messages[0]["buttons"], [
            {"title": "Madera", "payload": '/elegir_madera{"tipo_madera": "Madera"}'},
            {"title": "Aluminio", "payload": '/elegir_madera{"tipo_madera": "Aluminio"}'},
        ])

        # «Madera» no es una opción: no se avisa nada, y la pregunta siguiente lista solo las maderas (caben en la lista).
        boton = tracker(slots, '/elegir_madera{"tipo_madera": "Madera"}', [{"entity": "tipo_madera", "value": "Madera"}],
                        pregunta="tipo_madera")
        escrito = tracker(slots, "la quiero de madera", pregunta="tipo_madera")
        validacion, por_boton, por_texto = CollectingDispatcher(), CollectingDispatcher(), CollectingDispatcher()
        with patch("actions.backend.maderas_disponibles", AsyncMock(return_value=opciones)):
            resultado = correr(ValidarFormularioCotizacion().validate_tipo_madera("Madera", validacion, boton, {}))
            correr(ActionPreguntarMadera().run(por_boton, boton, {}))
            correr(ActionPreguntarMadera().run(por_texto, escrito, {}))
        self.assertEqual(resultado, {"tipo_madera": None, "madera_id": None})
        self.assertEqual(validacion.messages, [])
        for dispatcher in (por_boton, por_texto):
            self.assertEqual(dispatcher.messages[0]["text"], "¿En qué madera quiere su portón corredizo?")
            self.assertEqual([b["title"] for b in dispatcher.messages[0]["buttons"]], especies)

    def test_tarara_a_secas_pregunta_cual_de_las_dos(self):
        tararas = [
            {"id": 5, "nombre": "Tarara amarilla", "especie": "Tarara amarilla", "espesor_pulg": "1.00", "material": "MADERA"},
            {"id": 6, "nombre": "Tarara colorada", "especie": "Tarara colorada", "espesor_pulg": "1.00", "material": "MADERA"},
        ]
        t = tracker({"tipo_porton": "batiente"}, "de tarara", [{"entity": "tipo_madera", "value": "tarara"}], pregunta="tipo_madera")
        validacion, pregunta = CollectingDispatcher(), CollectingDispatcher()
        with patch("actions.backend.maderas_disponibles", AsyncMock(return_value=[*MADERAS, *tararas])):
            resultado = correr(ValidarFormularioCotizacion().validate_tipo_madera("tarara", validacion, t, {}))
            correr(ActionPreguntarMadera().run(pregunta, t, {}))
        # No dice «No tenemos tarara»: pregunta cuál, con solo esas dos.
        self.assertEqual(resultado, {"tipo_madera": None, "madera_id": None})
        self.assertEqual(validacion.messages, [])
        self.assertEqual(pregunta.messages[0]["text"], "Tenemos Tarara amarilla y Tarara colorada. ¿Cuál prefiere?")
        self.assertEqual([b["title"] for b in pregunta.messages[0]["buttons"]], ["Tarara amarilla", "Tarara colorada"])


class Ubicacion(unittest.TestCase):
    def test_la_ubicacion_de_whatsapp_se_toma_en_cualquier_momento(self):
        formulario = ValidarFormularioCotizacion()
        entidades = PIN + [{"entity": "direccion", "value": "Casa Pérez, Urb. Las Palmas"}]
        for pregunta in ("ubicacion", "tipo_madera", None):
            resultado = correr(formulario.extract_ubicacion(
                CollectingDispatcher(), tracker({}, "/compartir_ubicacion", entidades, pregunta=pregunta, intent="compartir_ubicacion"), {}
            ))
            self.assertEqual(resultado, {"ubicacion": {"lat": -17.8058, "lng": -63.2072, "direccion": "Casa Pérez, Urb. Las Palmas"}})

    def test_la_direccion_escrita_solo_cuando_se_la_pidio(self):
        formulario = ValidarFormularioCotizacion()
        direccion = "Barrio Las Palmas, calle 3 #45, frente al colegio"
        casos = [
            (tracker({}, direccion, pregunta="ubicacion", intent="informar_medidas"), {"ubicacion": {"direccion": direccion}}),
            (tracker({}, "Plan 3000, cerca del mercado", pregunta="ubicacion", intent="nlu_fallback"),
             {"ubicacion": {"direccion": "Plan 3000, cerca del mercado"}}),
            (tracker({}, "Los Lotes", pregunta="ubicacion", intent="nlu_fallback"), {"ubicacion": {"direccion": "Los Lotes"}}),
            (tracker({}, direccion, pregunta="accesorios", intent="informar_medidas"), {}),
            # Otra cosa, no una dirección: "con motor", un botón, "le mando mi ubicación" sin la ubicación.
            (tracker({}, "con motor", pregunta="ubicacion", intent="agregar_accesorio"), {}),
            (tracker({}, "/hablar_con_asesor", pregunta="ubicacion", intent="hablar_con_asesor"), {}),
            (tracker({}, "le mando mi ubicación", pregunta="ubicacion", intent="compartir_ubicacion"), {}),
            (tracker({}, "sí", pregunta="ubicacion", intent="confirmar"), {}),
        ]
        for t, esperado in casos:
            self.assertEqual(correr(formulario.extract_ubicacion(CollectingDispatcher(), t, {})), esperado, t.latest_message["text"])

    def test_los_numeros_de_la_direccion_no_cambian_las_medidas_ni_la_madera(self):
        formulario = ValidarFormularioCotizacion()
        eventos = [
            {"event": "slot", "name": "ancho", "value": 4.0},
            {"event": "slot", "name": "alto", "value": 2.2},
            {"event": "slot", "name": "tipo_porton", "value": "corredizo"},
            {"event": "slot", "name": "accesorios", "value": ["motor"]},
            {"event": "slot", "name": "tipo_madera", "value": "Cedro 1″"},
            {"event": "slot", "name": "madera_id", "value": 1},
            {"event": "user", "text": "calle 21 y 3er anillo, casa de rejas"},
        ]
        t = tracker({"ancho": 21.0, "alto": 3.0, "tipo_porton": "corredizo", "accesorios": ["puerta_ingreso"]},
                    "calle 21 y 3er anillo, casa de rejas", pregunta="ubicacion", intent="informar_medidas", eventos=eventos)
        dispatcher = CollectingDispatcher()
        self.assertEqual(formulario.validate_ancho(21.0, dispatcher, t, {}), {"ancho": 4.0})
        self.assertEqual(formulario.validate_alto(3.0, dispatcher, t, {}), {"alto": 2.2})
        self.assertEqual(formulario.validate_accesorios(["puerta_ingreso"], dispatcher, t, {}), {"accesorios": ["motor"]})
        self.assertEqual(correr(formulario.validate_tipo_porton("corredizo", dispatcher, t, {})), {"tipo_porton": "corredizo"})
        self.assertEqual(correr(formulario.validate_tipo_madera("cedro", dispatcher, t, {})),
                         {"tipo_madera": "Cedro 1″", "madera_id": 1})
        self.assertEqual(dispatcher.messages, [])  # ni "la medida debe estar entre…" ni otros avisos

    def test_de_acuerdo_leido_como_aceptar_confirma_las_medidas(self):
        formulario = ValidarFormularioCotizacion()
        leido_mal = tracker({}, "de acuerdo", pregunta="medidas_confirmadas", intent="aceptar_cotizacion")
        boton = tracker({}, "/aceptar_cotizacion", [{"entity": "codigo_pedido", "value": "MCH-2026-0050"}],
                        pregunta="medidas_confirmadas", intent="aceptar_cotizacion")
        otra_pregunta = tracker({}, "de acuerdo", pregunta="accesorios", intent="aceptar_cotizacion")
        self.assertEqual(correr(formulario.extract_medidas_confirmadas(CollectingDispatcher(), leido_mal, {})),
                         {"medidas_confirmadas": True})
        self.assertEqual(correr(formulario.extract_medidas_confirmadas(CollectingDispatcher(), boton, {})), {})
        self.assertEqual(correr(formulario.extract_medidas_confirmadas(CollectingDispatcher(), otra_pregunta, {})), {})

    def test_le_mando_mi_ubicacion_durante_la_solicitud_explica_como(self):
        dispatcher = CollectingDispatcher()
        correr(ActionRecibirUbicacion().run(dispatcher, tracker({}, "le mando mi ubicación", pregunta="accesorios"), {}))
        self.assertEqual(dispatcher.messages[0]["response"], "utter_como_enviar_ubicacion")
        with patch("actions.actions.ActionInformarNegocio.run", AsyncMock(return_value=[])) as informar:
            correr(ActionRecibirUbicacion().run(CollectingDispatcher(), tracker({}, "mándeme su ubicación", pregunta="accesorios"), {}))
        informar.assert_awaited_once()

    def test_valida_la_ubicacion(self):
        formulario = ValidarFormularioCotizacion()
        t = tracker({})
        self.assertEqual(formulario.validate_ubicacion({"lat": -17.8, "lng": -63.2}, CollectingDispatcher(), t, {}),
                         {"ubicacion": {"lat": -17.8, "lng": -63.2}})
        self.assertEqual(formulario.validate_ubicacion({"direccion": "Calle 3"}, CollectingDispatcher(), t, {}),
                         {"ubicacion": {"direccion": "Calle 3"}})
        self.assertEqual(formulario.validate_ubicacion({}, CollectingDispatcher(), t, {}), {"ubicacion": None})
        self.assertEqual(formulario.validate_ubicacion("x", CollectingDispatcher(), t, {}), {"ubicacion": None})

    def test_la_pregunta_explica_las_dos_formas(self):
        dispatcher = CollectingDispatcher()
        correr(ActionPreguntarUbicacion().run(dispatcher, tracker({}), {}))
        self.assertIn("Ubicación", dispatcher.messages[0]["text"])
        self.assertIn("escríbame la dirección", dispatcher.messages[0]["text"])

    def test_coordenadas_invalidas_no_son_una_ubicacion(self):
        self.assertIsNone(portones.ubicacion_compartida([{"entity": "latitud", "value": 120}, {"entity": "longitud", "value": -63.2}]))
        self.assertIsNone(portones.ubicacion_compartida([{"entity": "latitud", "value": "-17.8"}, {"entity": "longitud", "value": -63.2}]))
        self.assertIsNone(portones.ubicacion_compartida([{"entity": "latitud", "value": True}, {"entity": "longitud", "value": -63.2}]))
        self.assertEqual(portones.ubicacion_compartida(PIN), {"lat": -17.8058, "lng": -63.2072})

    def test_fuera_de_la_solicitud(self):
        dispatcher = CollectingDispatcher()
        correr(ActionRecibirUbicacion().run(dispatcher, tracker({}, "/compartir_ubicacion", PIN, intent="compartir_ubicacion", formulario=None), {}))
        self.assertTrue(dispatcher.messages[0]["text"].startswith("Recibí su ubicación."))
        # "Mándeme su ubicación" pregunta dónde está el negocio.
        with patch("actions.actions.ActionInformarNegocio.run", AsyncMock(return_value=[])) as informar:
            correr(ActionRecibirUbicacion().run(CollectingDispatcher(), tracker({}, "mándeme su ubicación", formulario=None), {}))
        informar.assert_awaited_once()


SOLICITUD = {
    "tipo_porton": "corredizo", "diseno": "CLASICO", "ancho": 5.0, "alto": 2.4, "medidas_confirmadas": True,
    "tipo_madera": "Cedro 1″", "madera_id": 1, "accesorios": ["motor", "puerta_ingreso"],
    "ubicacion": {"lat": -17.8058, "lng": -63.2072, "direccion": "Urb. Las Palmas, calle 3 #45"},
}


class Solicitud(unittest.TestCase):
    def solicitar(self, slots, catalogo=CATALOGO, respuesta=None, error=None):
        dispatcher = CollectingDispatcher()
        enviar = AsyncMock(return_value=respuesta or {"codigo": "MCH-2026-0050", "estado": "COTIZACION_SOLICITADA"}, side_effect=error)
        with con_catalogo(catalogo), patch("actions.backend.solicitar_cotizacion_porton", enviar):
            eventos = correr(ActionSolicitarCotizacion().run(dispatcher, tracker(slots, formulario=None), {}))
        return dispatcher, enviar, eventos

    def test_envia_la_solicitud_a_ventas_y_no_da_precio(self):
        dispatcher, enviar, eventos = self.solicitar(SOLICITUD)
        enviar.assert_awaited_once_with({
            "wa_id": "59170000001", "tipo_porton": "CORREDIZO", "madera_id": 1, "ancho_m": 5.0, "alto_m": 2.4,
            "accesorios": ["MOTOR_CORREDIZO", "PUERTA_INGRESO"], "diseno": "CLASICO",
            "direccion": "Urb. Las Palmas, calle 3 #45", "ubicacion": {"lat": -17.8058, "lng": -63.2072},
        })
        self.assertEqual(dispatcher.messages[0]["text"], "\n".join([
            "¡Listo! Registré su solicitud de cotización *MCH-2026-0050*:",
            "• Portón corredizo «Clásico» de 5,00 m × 2,40 m (medidas referenciales)",
            "• Material: Cedro 1″",
            "• Con motor para portón corredizo y puerta de ingreso peatonal",
            "• Instalación: Urb. Las Palmas, calle 3 #45 (y la ubicación que me envió)",
            "Nuestra encargada de ventas la revisará y le enviará la proforma con el precio por este chat en menos de 24 horas.",
        ]))
        self.assertEqual(len(dispatcher.messages), 1)  # sin proforma: la envía Ventas con el precio
        self.assertNotIn("\n\n", dispatcher.messages[0]["text"])
        reiniciados = slots_de(eventos)
        self.assertTrue(all(reiniciados[s] is None for s in SLOTS_COTIZACION))

    def test_otro_diseno_y_solo_la_ubicacion_de_whatsapp(self):
        slots = {**SOLICITUD, "diseno": "OTRO", "accesorios": [], "ubicacion": {"lat": -17.8, "lng": -63.2}}
        dispatcher, enviar, _ = self.solicitar(slots)
        datos = enviar.await_args.args[0]
        self.assertNotIn("diseno", datos)
        self.assertNotIn("direccion", datos)
        self.assertEqual(datos["ubicacion"], {"lat": -17.8, "lng": -63.2})
        self.assertIn("otro diseño", datos["observaciones"])
        self.assertIn("• Portón corredizo de 5,00 m", dispatcher.messages[0]["text"])
        self.assertIn("• Sin accesorios", dispatcher.messages[0]["text"])
        self.assertIn("• Instalación: la ubicación que me envió", dispatcher.messages[0]["text"])

    def test_sin_disenos_en_el_catalogo_y_solo_la_direccion(self):
        slots = {**SOLICITUD, "diseno": None, "ubicacion": {"direccion": "Calle Los Cedros 12, Equipetrol"}}
        _, enviar, _ = self.solicitar(slots, catalogo=SIN_DISENOS)
        datos = enviar.await_args.args[0]
        self.assertNotIn("diseno", datos)
        self.assertNotIn("observaciones", datos)
        self.assertNotIn("ubicacion", datos)
        self.assertEqual(datos["direccion"], "Calle Los Cedros 12, Equipetrol")

    def test_si_el_backend_falla_conserva_los_datos(self):
        dispatcher, _, eventos = self.solicitar(SOLICITUD, error=backend.ErrorBackend("caído"))
        self.assertEqual(dispatcher.messages[0]["response"], "utter_error_backend")
        self.assertEqual(eventos, [SlotSet("pedido_codigo", None)])


def pedido(codigo, estado):
    return {"codigo": codigo, "estado": estado, "estado_nombre": estado.title(), "fase": None, "fecha_reunion": None,
            "fecha_instalacion": None, "precio": None, "pagado": "0.00", "saldo": None}


class RespuestaALaCotizacion(unittest.TestCase):
    def aceptar(self, pedidos, texto="/aceptar_cotizacion", entidades=None):
        dispatcher = CollectingDispatcher()
        with patch("actions.backend.estado_pedidos", AsyncMock(return_value=pedidos)) as estado:
            eventos = correr(ActionAceptarCotizacion().run(
                dispatcher, tracker({}, texto, entidades, intent="aceptar_cotizacion", formulario=None), {}
            ))
        return dispatcher, slots_de(eventos), estado

    def test_si_agendar_deja_lista_la_pregunta_del_horario(self):
        entidades = [{"entity": "codigo_pedido", "value": "MCH-2026-0050"}]
        dispatcher, slots, estado = self.aceptar([pedido("MCH-2026-0050", "COTIZADO")], entidades=entidades)
        estado.assert_awaited_once_with("59170000001", "MCH-2026-0050")
        self.assertEqual(slots, {"pedido_codigo": "MCH-2026-0050", "pedido_confirmado": True, "preferencia_reunion": None})
        self.assertEqual(dispatcher.messages, [])

    def test_sin_codigo_acepta_la_ultima_cotizada(self):
        pedidos = [pedido("MCH-2026-0051", "COTIZACION_SOLICITADA"), pedido("MCH-2026-0050", "COTIZADO")]
        _, slots, _ = self.aceptar(pedidos, texto="acepto la cotización")
        self.assertEqual(slots["pedido_codigo"], "MCH-2026-0050")

    def test_una_solicitud_en_revision_todavia_no_se_acepta(self):
        dispatcher, slots, _ = self.aceptar([pedido("MCH-2026-0051", "COTIZACION_SOLICITADA")], texto="acepto")
        self.assertIn("todavía está en revisión", dispatcher.messages[0]["text"])
        self.assertIsNone(slots["pedido_codigo"])

    def test_ya_pidio_la_reunion_o_no_hay_cotizacion(self):
        dispatcher, slots, _ = self.aceptar([pedido("MCH-2026-0050", "REUNION_SOLICITADA")], texto="acepto MCH-2026-0050")
        self.assertIn("reunión solicitada", dispatcher.messages[0]["text"])
        self.assertIsNone(slots["pedido_codigo"])
        dispatcher, slots, _ = self.aceptar([], texto="acepto la cotización")
        self.assertIn("No encuentro una cotización a su nombre", dispatcher.messages[0]["text"])
        self.assertIsNone(slots["pedido_codigo"])

    def test_ver_proforma_la_adjunta_y_ofrece_la_reunion(self):
        dispatcher = CollectingDispatcher()
        entidades = [{"entity": "codigo_pedido", "value": "MCH-2026-0050"}]
        with patch("actions.backend.estado_pedidos", AsyncMock(return_value=[pedido("MCH-2026-0050", "COTIZADO")])):
            correr(ActionVerCotizacion().run(dispatcher, tracker({}, "/ver_cotizacion", entidades, intent="ver_cotizacion", formulario=None), {}))
        self.assertEqual(dispatcher.messages[0]["custom"], {"adjunto": "proforma", "pedido": "MCH-2026-0050"})
        botones = dispatcher.messages[1]["buttons"]
        self.assertEqual([b["title"] for b in botones], ["Sí, agendar", "Tengo dudas", "Ahora no"])
        self.assertEqual(botones[0]["payload"], '/aceptar_cotizacion{"codigo_pedido": "MCH-2026-0050"}')

    def test_ver_proforma_de_una_solicitud_en_revision(self):
        dispatcher = CollectingDispatcher()
        with patch("actions.backend.estado_pedidos", AsyncMock(return_value=[pedido("MCH-2026-0051", "COTIZACION_SOLICITADA")])):
            correr(ActionVerCotizacion().run(dispatcher, tracker({}, "quiero ver mi proforma", intent="ver_cotizacion", formulario=None), {}))
        self.assertEqual(len(dispatcher.messages), 1)
        self.assertIn("todavía está en revisión", dispatcher.messages[0]["text"])

    def test_si_agendar_de_otra_cotizacion_mientras_confirma_un_parque(self):
        formulario = ValidarFormularioConfirmarPedido()
        entidades = [{"entity": "codigo_pedido", "value": "MCH-2026-0050"}]
        t = tracker({"pedido_codigo": "MCH-2026-0049"}, "/aceptar_cotizacion", entidades, pregunta="pedido_confirmado",
                    intent="aceptar_cotizacion", formulario="formulario_confirmar_pedido")
        self.assertEqual(formulario.validate_pedido_confirmado(True, CollectingDispatcher(), t, {}),
                         {"pedido_confirmado": True, "pedido_codigo": "MCH-2026-0050"})
        mismo = tracker({"pedido_codigo": "MCH-2026-0049"}, "sí", pregunta="pedido_confirmado", intent="confirmar",
                        formulario="formulario_confirmar_pedido")
        self.assertEqual(formulario.validate_pedido_confirmado(True, CollectingDispatcher(), mismo, {}), {"pedido_confirmado": True})

    def test_un_boton_no_es_el_horario_de_la_reunion(self):
        formulario = ValidarFormularioConfirmarPedido()
        t = tracker({}, formulario="formulario_confirmar_pedido")
        self.assertEqual(formulario.validate_preferencia_reunion("/hablar_con_asesor", CollectingDispatcher(), t, {}),
                         {"preferencia_reunion": None})
        self.assertEqual(formulario.validate_preferencia_reunion("el jueves en la tarde", CollectingDispatcher(), t, {}),
                         {"preferencia_reunion": "el jueves en la tarde"})


if __name__ == "__main__":
    unittest.main()
