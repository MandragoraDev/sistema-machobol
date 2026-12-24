"""Pruebas del reconocimiento de la madera que nombra el cliente.

Ejecutar desde rasa_bot/:  .venv\\Scripts\\python -m unittest discover -s tests -v
"""
import unittest

from actions.maderas import buscar_madera, material_nombrado, parecidas, por_material

# Como las devuelve GET /api/internal/maderas.
CEDRO_1 = {"id": 1, "nombre": "Cedro 1″", "especie": "Cedro", "espesor_pulg": "1.00", "precio_m2": "2470.00"}
CEDRO_2 = {"id": 3, "nombre": "Cedro 2″", "especie": "Cedro", "espesor_pulg": "2.00", "precio_m2": "2900.00"}
TAJIBO = {"id": 2, "nombre": "Tajibo 30″", "especie": "tajibo", "espesor_pulg": "30.00", "precio_m2": "2900.00"}
PALO_MARIA = {"id": 4, "nombre": "Palo maría 1,5″", "especie": "Palo maría", "espesor_pulg": "1.50", "precio_m2": "3100.00"}


class BuscarMadera(unittest.TestCase):
    def test_nombre_exacto_de_un_boton(self):
        self.assertIs(buscar_madera("Tajibo 30″", [CEDRO_1, TAJIBO]), TAJIBO)

    def test_especie_dentro_de_una_frase_sin_importar_tildes_ni_mayusculas(self):
        self.assertIs(buscar_madera("de TAJIBO por favor", [CEDRO_1, TAJIBO]), TAJIBO)
        self.assertIs(buscar_madera("quiero palo maria", [CEDRO_1, PALO_MARIA]), PALO_MARIA)

    def test_especie_que_el_modelo_nunca_vio(self):
        sirari = {"id": 9, "nombre": "Sirari 1″", "especie": "Sirari", "espesor_pulg": "1.00", "precio_m2": "2600.00"}
        self.assertIs(buscar_madera("sirari", [CEDRO_1, sirari]), sirari)

    def test_misma_especie_en_varios_espesores(self):
        maderas = [CEDRO_1, CEDRO_2, TAJIBO]
        self.assertIsNone(buscar_madera("cedro", maderas))  # ambiguo: el bot vuelve a preguntar
        self.assertIs(buscar_madera("cedro de 2 pulgadas", maderas), CEDRO_2)
        self.assertIs(buscar_madera("Palo maría 1.5", [PALO_MARIA]), PALO_MARIA)

    def test_sin_coincidencias(self):
        self.assertIsNone(buscar_madera("roble", [CEDRO_1, TAJIBO]))
        self.assertIsNone(buscar_madera("cedrillo", [CEDRO_1]))  # otra especie, no "cedro"
        self.assertIsNone(buscar_madera("", [CEDRO_1]))
        self.assertIsNone(buscar_madera(None, [CEDRO_1]))


# Las dos tararas de los portones del dueño (reunión del 2026-12-23) y el aluminio.
AMARILLA = {"id": 5, "nombre": "Tarara amarilla", "especie": "Tarara amarilla", "espesor_pulg": "1.00", "material": "MADERA"}
COLORADA = {"id": 6, "nombre": "Tarara colorada", "especie": "Tarara colorada", "espesor_pulg": "1.00", "material": "MADERA"}
ALUMINIO = {"id": 7, "nombre": "Aluminio", "especie": "Aluminio", "espesor_pulg": "1.00", "material": "ALUMINIO"}


class NombradasAMedias(unittest.TestCase):
    def test_una_palabra_que_comparten_varias(self):
        maderas = [AMARILLA, COLORADA, TAJIBO]
        self.assertEqual(parecidas("de tarara", maderas), [AMARILLA, COLORADA])
        self.assertEqual(parecidas("tarara morada", maderas), [AMARILLA, COLORADA])  # la que ya no se ofrece
        self.assertEqual(parecidas("cedro", [CEDRO_1, CEDRO_2, TAJIBO]), [CEDRO_1, CEDRO_2])
        self.assertIs(buscar_madera("tarara amarilla", maderas), AMARILLA)

    def test_una_sola_o_ninguna_no_cuenta(self):
        self.assertEqual(parecidas("tajibo", [AMARILLA, COLORADA, TAJIBO]), [])
        self.assertEqual(parecidas("pino", [AMARILLA, COLORADA]), [])
        self.assertEqual(parecidas(None, [AMARILLA, COLORADA]), [])


class Materiales(unittest.TestCase):
    def test_agrupa_primero_la_madera(self):
        self.assertEqual(por_material([ALUMINIO, AMARILLA, CEDRO_1]), {"MADERA": [AMARILLA, CEDRO_1], "ALUMINIO": [ALUMINIO]})
        self.assertEqual(list(por_material([CEDRO_1])), ["MADERA"])  # sin «material» es madera

    def test_material_nombrado(self):
        materiales = ["MADERA", "ALUMINIO"]
        self.assertEqual(material_nombrado("la quiero de MADERA", materiales), "MADERA")
        self.assertEqual(material_nombrado("Aluminio", materiales), "ALUMINIO")
        self.assertIsNone(material_nombrado("de madera", ["ALUMINIO"]))  # no es uno de los que se ofrecen
        # Exacto: el botón o "de madera", no una frase que lo menciona.
        self.assertEqual(material_nombrado("de madera", materiales, exacto=True), "MADERA")
        self.assertIsNone(material_nombrado("madera de roble", materiales, exacto=True))
        self.assertIsNone(material_nombrado(None, materiales))


if __name__ == "__main__":
    unittest.main()
