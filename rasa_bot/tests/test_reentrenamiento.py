"""Pruebas de las herramientas del procedimiento de reentrenamiento (scripts/agregar_ejemplos.py y resumen_validacion.py).

Ejecutar desde rasa_bot/:  .venv\\Scripts\\python -m unittest discover -s tests -v
"""
import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

from scripts.agregar_ejemplos import ejemplos_existentes, insertar, leer_csv, main as main_agregar, normalizar, planificar
from scripts.resumen_validacion import main as main_resumir


def agregar(argv):
    with redirect_stdout(io.StringIO()):
        return main_agregar(argv)


def resumir(argv):
    with redirect_stdout(io.StringIO()):
        return main_resumir(argv)

NLU = """version: "3.1"

# Comentario que se conserva.
nlu:
  - intent: saludar
    examples: |
      - hola
      - buenas tardes

  - intent: consultar_parques
    examples: |
      - quiero un parque infantil
      - el [mini kinder](parque)

  - synonym: corredizo
    examples: |
      - corrediza
"""

DOMINIO = """version: "3.1"
intents:
  - saludar
  - consultar_parques
"""

ENCABEZADO = "Fecha;Cliente (id interno);Mensaje del cliente;Tipo;Intención detectada;Otras intenciones;Durante;Intención propuesta;Aprobada\r\n"


class Agregar(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        self.nlu = self.dir / "nlu.yml"
        self.nlu.write_text(NLU, encoding="utf-8")
        self.dominio = self.dir / "domain.yml"
        self.dominio.write_text(DOMINIO, encoding="utf-8")

    def csv(self, filas, codificacion="utf-8-sig"):
        ruta = self.dir / "no-entendidos.csv"
        ruta.write_text(ENCABEZADO + "".join(f"05/12/2026 10:00;7;{f}\r\n" for f in filas), encoding=codificacion)
        return ruta

    def test_solo_agrega_las_aprobadas_al_final_de_su_intencion(self):
        ruta = self.csv([
            "tienen juegos pa la escuela;No entendido;x (0,30);;;consultar_parques;sí",
            "wena;No entendido;x (0,30);;;saludar;",  # sin aprobar
            "buen día amigo;No entendido;x (0,30);;;saludar;X",
        ])
        self.assertEqual(agregar([str(ruta), "--nlu", str(self.nlu), "--dominio", str(self.dominio)]), 0)
        texto = self.nlu.read_text(encoding="utf-8")
        self.assertIn("      - buenas tardes\n      - buen día amigo\n\n  - intent: consultar_parques", texto)
        self.assertIn("      - el [mini kinder](parque)\n      - tienen juegos pa la escuela\n\n  - synonym:", texto)
        self.assertNotIn("wena", texto)
        self.assertIn("# Comentario que se conserva.", texto)

    def test_descarta_repetidas_e_intenciones_que_no_existen(self):
        filas = leer_csv(self.csv([
            "¡Hola!;No entendido;x (0,30);;;saludar;sí",  # ya existe como "hola"
            "el Mini Kinder;No entendido;x (0,30);;;consultar_parques;sí",  # ya existe, con la entidad anotada
            "quiero pagar;No entendido;x (0,30);;;pagar_en_linea;sí",
            "hola hola;No entendido;x (0,30);;;saludar;sí",
            "Hola hola;No entendido;x (0,30);;;saludar;sí",  # repetida dentro del mismo CSV
        ]))
        agregar_por_intencion, descartes = planificar(filas, ["saludar", "consultar_parques"], ejemplos_existentes(NLU))
        self.assertEqual(agregar_por_intencion, {"saludar": ["hola hola"]})
        self.assertEqual(len(descartes), 4)
        self.assertIn("ya está como ejemplo de saludar", descartes[0])
        self.assertIn("ya está como ejemplo de consultar_parques", descartes[1])
        self.assertIn("«pagar_en_linea» no existe en domain.yml", descartes[2])

    def test_simular_no_escribe(self):
        ruta = self.csv(["buen día amigo;No entendido;x (0,30);;;saludar;sí"])
        agregar([str(ruta), "--nlu", str(self.nlu), "--dominio", str(self.dominio), "--simular"])
        self.assertEqual(self.nlu.read_text(encoding="utf-8"), NLU)

    def test_lee_el_csv_guardado_por_excel_en_windows_1252(self):
        ruta = self.csv(["¿tienen tobogán?;No entendido;x (0,30);;;consultar_parques;sí"], codificacion="cp1252")
        self.assertEqual(leer_csv(ruta)[0]["Mensaje del cliente"], "¿tienen tobogán?")

    def test_normaliza_y_limpia(self):
        self.assertEqual(normalizar("  ¡Holá,   BUENAS! "), "hola buenas")
        nuevo = insertar("nlu:\r\n  - intent: saludar\r\n    examples: |\r\n      - hola\r\n", "saludar", ["que tal"])
        self.assertTrue(nuevo.endswith("      - hola\r\n      - que tal\r\n"))


class Resumen(unittest.TestCase):
    def carpeta(self, f1, intenciones):
        ruta = Path(tempfile.mkdtemp())
        reporte = {nombre: {"f1-score": valor, "support": 10} for nombre, valor in intenciones.items()}
        reporte["weighted avg"] = {"f1-score": f1, "support": 10 * len(intenciones)}
        reporte["accuracy"] = f1
        (ruta / "intent_report.json").write_text(json.dumps(reporte), encoding="utf-8")
        return ruta

    def test_cumple_desde_0_85(self):
        self.assertEqual(resumir([str(self.carpeta(0.918, {"saludar": 0.9, "consultar_parques": 0.93}))]), 0)
        self.assertEqual(resumir([str(self.carpeta(0.85, {"saludar": 0.85}))]), 0)

    def test_no_cumple_bajo_0_85(self):
        self.assertEqual(resumir([str(self.carpeta(0.84, {"saludar": 0.84}))]), 1)


if __name__ == "__main__":
    unittest.main()
