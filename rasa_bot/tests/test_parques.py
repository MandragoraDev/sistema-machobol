"""Pruebas del catálogo de parques: reconocer el modelo que nombra el cliente y los mensajes del asistente.

Ejecutar desde rasa_bot/:  .venv\\Scripts\\python -m unittest discover -s tests -v
"""
import json
import unittest

from actions.parques import (
    MAX_PARQUES_EN_LISTA,
    botones_lista,
    botones_tarjeta,
    buscar_parque,
    parques_del_catalogo,
    resumen_para_catalogo,
    texto_lista,
    texto_tarjeta,
)


def _parque(codigo, nombre, linea, precio, descripcion=None, fotos=1):
    slug = codigo.lower().replace("_", "-")
    return {
        "codigo": codigo,
        "nombre": nombre,
        "linea": linea,
        "descripcion": descripcion,
        "tipo_porton": None,
        "modo_precio": "FIJO",
        "precio_fijo": f"{precio}.00",
        "fotos": [f"https://machobol.duckdns.org/parques/{slug}-{i + 1}.jpg" for i in range(fotos)],
        "precios": [],
    }


# Como lo devuelve GET /api/internal/catalogo (el catálogo real cargado por el seed).
PARQUES = [
    _parque("MINI_KINDER", "Parque Mini Kinder", "Gama Kinder", 8000, fotos=3),
    _parque("KINDER_ESPECIAL", "Parque Kinder Especial", "Gama Kinder", 15000),
    _parque("KINDER_MEDIANO", "Parque Kinder Mediano", "Gama Kinder", 25000),
    _parque("KINDER_GRANDE", "Parque Kinder Grande", "Gama Kinder", 45000),
    _parque("ESTANDAR_MEDIANO", "Parque Estándar Mediano", "Estándar / Especial", 20000),
    _parque("ESTANDAR_GRANDE", "Parque Estándar Grande", "Estándar / Especial", 28000),
    _parque("ESPECIAL_MEDIANO", "Parque Especial Mediano", "Estándar / Especial", 22000),
    _parque("MUNICIPAL_MEDIANO", "Parque Municipal Mediano", "Parques municipales", 58000, "Con resbalines de plancha.", 0),
]
CATALOGO = {
    "categorias": [
        {
            "nombre": "Portones",
            "productos": [{"nombre": "Portón Corredizo", "codigo": None, "modo_precio": "POR_M2", "tipo_porton": "CORREDIZO"}],
        },
        {"nombre": "Parques infantiles", "productos": PARQUES},
    ],
    "accesorios": [],
}


def _codigo(texto):
    parque = buscar_parque(texto, PARQUES)
    return parque["codigo"] if parque else None


class BuscarParque(unittest.TestCase):
    def test_el_codigo_de_los_botones(self):
        self.assertEqual(_codigo("MINI_KINDER"), "MINI_KINDER")
        self.assertEqual(_codigo("municipal_mediano"), "MUNICIPAL_MEDIANO")

    def test_el_nombre_que_escribe_el_cliente(self):
        self.assertEqual(_codigo("me interesa el mini kinder"), "MINI_KINDER")
        self.assertEqual(_codigo("Parque Kinder Grande"), "KINDER_GRANDE")
        self.assertEqual(_codigo("el estandar mediano"), "ESTANDAR_MEDIANO")
        self.assertEqual(_codigo("ESTÁNDAR GRANDE"), "ESTANDAR_GRANDE")

    def test_no_confunde_modelos_con_palabras_en_comun(self):
        # "especial" está en dos modelos y "mediano" en cuatro: deciden todas las palabras del nombre.
        self.assertEqual(_codigo("kinder especial"), "KINDER_ESPECIAL")
        self.assertEqual(_codigo("el especial mediano"), "ESPECIAL_MEDIANO")
        self.assertEqual(_codigo("kinder mediano"), "KINDER_MEDIANO")

    def test_una_palabra_que_solo_tiene_un_modelo(self):
        self.assertEqual(_codigo("info del municipal"), "MUNICIPAL_MEDIANO")
        self.assertEqual(_codigo("el mini"), "MINI_KINDER")

    def test_ambiguo_o_desconocido(self):
        self.assertIsNone(_codigo("el kinder"))
        self.assertIsNone(_codigo("un parque grande"))
        self.assertIsNone(_codigo("un mirador"))
        self.assertIsNone(_codigo(""))
        self.assertIsNone(_codigo(None))
        self.assertIsNone(buscar_parque("mini kinder", []))


class Catalogo(unittest.TestCase):
    def test_solo_los_productos_de_precio_fijo_con_codigo(self):
        self.assertEqual([p["codigo"] for p in parques_del_catalogo(CATALOGO)], [p["codigo"] for p in PARQUES])
        self.assertEqual(parques_del_catalogo({"categorias": []}), [])

    def test_resumen_para_el_catalogo_general(self):
        self.assertEqual(resumen_para_catalogo(PARQUES), "• 8 modelos, desde 8.000 Bs")
        self.assertEqual(resumen_para_catalogo(PARQUES[-1:]), "• 1 modelo, desde 58.000 Bs")


class Mensajes(unittest.TestCase):
    def test_lista_por_gama_con_precios(self):
        texto = texto_lista(PARQUES)
        self.assertIn("*Gama Kinder*\n• Parque Mini Kinder: 8.000 Bs", texto)
        self.assertIn("*Parques municipales*\n• Parque Municipal Mediano: 58.000 Bs", texto)
        self.assertIn("miradores", texto)
        self.assertNotIn("\n\n", texto)  # el canal REST de Rasa partiría el mensaje

    def test_botones_de_la_lista_caben_en_whatsapp(self):
        botones = botones_lista(PARQUES)
        self.assertEqual(len(botones), len(PARQUES) + 1)
        self.assertLessEqual(len(botones), 10)  # filas de una lista
        self.assertTrue(all(len(b["title"]) <= 24 for b in botones))  # título de una fila
        self.assertEqual(json.loads(botones[0]["payload"].removeprefix("/elegir_parque")), {"parque": "MINI_KINDER"})
        self.assertEqual(botones[-1]["payload"], "/hablar_con_asesor")

    def test_la_lista_se_recorta_si_hay_muchos_modelos(self):
        muchos = [_parque(f"P{i}", f"Parque {i}", "Gama", 1000 + i) for i in range(12)]
        self.assertEqual(len(botones_lista(muchos)), MAX_PARQUES_EN_LISTA + 1)

    def test_tarjeta_con_precio_y_descripcion(self):
        texto = texto_tarjeta(PARQUES[-1])
        self.assertTrue(texto.startswith("*Parque Municipal Mediano* · Parques municipales\nCon resbalines de plancha."))
        self.assertIn("Precio referencial: *58.000 Bs*.", texto)
        self.assertNotIn("None", texto_tarjeta(PARQUES[0]))

    def test_botones_de_la_tarjeta(self):
        botones = botones_tarjeta(PARQUES[0])
        self.assertEqual(len(botones), 3)  # botones de respuesta: máximo 3
        self.assertTrue(all(len(b["title"]) <= 20 for b in botones))
        self.assertEqual(json.loads(botones[0]["payload"].removeprefix("/cotizar_parque")), {"parque": "MINI_KINDER"})
        self.assertEqual(botones[1]["payload"], "/consultar_parques")


if __name__ == "__main__":
    unittest.main()
