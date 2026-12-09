"""Agrega a data/nlu.yml las frases reales APROBADAS del CSV de no entendidos (procedimiento de reentrenamiento).

El CSV es el que genera `npm run indicadores` (backend): no-entendidos-<desde>_<hasta>.csv. Para cada frase, el
asistente propone una intención en la columna "Intención propuesta" y el responsable la aprueba escribiendo "sí" en
"Aprobada" (puede corregir la intención antes). Solo las filas aprobadas entran al entrenamiento.

    .venv\\Scripts\\python scripts\\agregar_ejemplos.py ruta\\no-entendidos.csv --simular   (muestra qué haría)
    .venv\\Scripts\\python scripts\\agregar_ejemplos.py ruta\\no-entendidos.csv              (escribe data/nlu.yml)

No agrega frases repetidas (compara sin mayúsculas ni tildes, contra todas las intenciones) ni intenciones que no
existan en domain.yml. Respeta el formato y los comentarios de nlu.yml: inserta cada frase al final de su intención.
"""
import argparse
import csv
import re
import sys
import unicodedata
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import yaml

RAIZ = Path(__file__).resolve().parent.parent
APROBADA = {"si", "sí", "s", "x", "yes", "1", "ok"}
MAX_LARGO = 200


def normalizar(texto: str) -> str:
    """Minúsculas, sin tildes, sin signos de puntuación y con los espacios simples: para detectar repetidas."""
    sin_tildes = "".join(c for c in unicodedata.normalize("NFKD", texto.lower()) if not unicodedata.combining(c))
    return " ".join(re.sub(r"[^\w\s]", " ", sin_tildes).split())


def leer_csv(ruta: Path) -> List[Dict[str, str]]:
    """El CSV puede venir de Excel: UTF-8 con BOM, o Windows-1252 si se guardó como CSV común."""
    for codificacion in ("utf-8-sig", "cp1252"):
        try:
            with ruta.open(encoding=codificacion, newline="") as archivo:
                return list(csv.DictReader(archivo, delimiter=";"))
        except UnicodeDecodeError:
            continue
    raise ValueError(f"No se pudo leer {ruta}: guárdalo como CSV UTF-8.")


def intenciones_del_dominio(dominio: Path) -> List[str]:
    return list(yaml.safe_load(dominio.read_text(encoding="utf-8"))["intents"])


def ejemplos_existentes(nlu: str) -> Dict[str, str]:
    """{frase normalizada: intención} de todos los ejemplos de nlu.yml (sin las anotaciones de entidades)."""
    existentes: Dict[str, str] = {}
    for bloque in yaml.safe_load(nlu)["nlu"]:
        if "intent" not in bloque:
            continue
        for linea in bloque["examples"].splitlines():
            frase = re.sub(r"\[([^\]]+)\]\([^)]*\)|\[([^\]]+)\]\{[^}]*\}", lambda m: m.group(1) or m.group(2), linea.lstrip("- "))
            existentes[normalizar(frase)] = bloque["intent"]
    return existentes


def limpiar(frase: str) -> str:
    """Una sola línea, sin espacios de más. Los corchetes y paréntesis se quitan: Rasa los leería como entidades."""
    return " ".join(re.sub(r"[\[\]{}()]", " ", frase).split())


def insertar(nlu: str, intencion: str, frases: List[str]) -> str:
    """Inserta las frases al final de los ejemplos de la intención, con la misma sangría."""
    lineas = nlu.splitlines(keepends=True)
    fin = "\r\n" if nlu.count("\r\n") > 0 else "\n"
    inicio = next(i for i, l in enumerate(lineas) if re.match(rf"\s*- intent: {re.escape(intencion)}\s*$", l))
    ultimo = inicio
    sangria = "      "
    for i in range(inicio + 1, len(lineas)):
        if re.match(r"\s*- (intent|synonym|lookup|regex):", lineas[i]):
            break
        coincide = re.match(r"(\s+)- ", lineas[i])
        if coincide:
            ultimo, sangria = i, coincide.group(1)
    nuevas = [f"{sangria}- {frase}{fin}" for frase in frases]
    return "".join(lineas[: ultimo + 1] + nuevas + lineas[ultimo + 1 :])


def planificar(filas: List[Dict[str, str]], intenciones: List[str], existentes: Dict[str, str]) -> Tuple[Dict[str, List[str]], List[str]]:
    """Qué frases entran a cada intención, y por qué se descartan las demás."""
    agregar: Dict[str, List[str]] = {}
    descartes: List[str] = []
    vistas = dict(existentes)
    for numero, fila in enumerate(filas, start=2):
        aprobada = normalizar(fila.get("Aprobada") or "") in APROBADA
        if not aprobada:
            continue
        frase = limpiar(fila.get("Mensaje del cliente") or "")
        intencion = (fila.get("Intención propuesta") or "").strip()
        if not frase or len(frase) > MAX_LARGO:
            descartes.append(f"fila {numero}: frase vacía o de más de {MAX_LARGO} caracteres")
        elif intencion not in intenciones:
            descartes.append(f"fila {numero}: «{frase}»: la intención «{intencion}» no existe en domain.yml")
        elif normalizar(frase) in vistas:
            descartes.append(f"fila {numero}: «{frase}»: ya está como ejemplo de {vistas[normalizar(frase)]}")
        else:
            agregar.setdefault(intencion, []).append(frase)
            vistas[normalizar(frase)] = intencion
    return agregar, descartes


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("csv", type=Path)
    parser.add_argument("--nlu", type=Path, default=RAIZ / "data" / "nlu.yml")
    parser.add_argument("--dominio", type=Path, default=RAIZ / "domain.yml")
    parser.add_argument("--simular", action="store_true", help="solo muestra qué agregaría")
    args = parser.parse_args(argv)

    nlu = args.nlu.read_bytes().decode("utf-8")
    agregar, descartes = planificar(leer_csv(args.csv), intenciones_del_dominio(args.dominio), ejemplos_existentes(nlu))

    for intencion, frases in agregar.items():
        print(f"{intencion}: +{len(frases)}")
        for frase in frases:
            print(f"    - {frase}")
        nlu = insertar(nlu, intencion, frases)
    for descarte in descartes:
        print(f"Descartada: {descarte}")
    total = sum(len(f) for f in agregar.values())
    if args.simular:
        print(f"\nSimulación: se agregarían {total} frases. No se escribió nada.")
    elif total:
        args.nlu.write_bytes(nlu.encode("utf-8"))
        print(f"\nSe agregaron {total} frases a {args.nlu}. Ahora: rasa data validate, rasa train y la validación cruzada.")
    else:
        print("\nNo hay frases aprobadas nuevas.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
