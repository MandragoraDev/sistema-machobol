"""Resume la validación cruzada del NLU y comprueba el mínimo de la tesis (F1 ponderado de intenciones ≥ 0,85).

    .venv\\Scripts\\rasa test nlu --cross-validation --folds 5 --out results\\cv-AAAAMMDD
    .venv\\Scripts\\python scripts\\resumen_validacion.py results\\cv-AAAAMMDD [--anterior results\\cv-ANTERIOR]

Lee intent_report.json y DIETClassifier_report.json (los escribe `rasa test nlu`). Termina con código 1 si el F1
ponderado de intenciones queda bajo el mínimo: ese modelo no se despliega.
"""
import argparse
import json
import sys
from pathlib import Path
from typing import Dict, List, Optional

MINIMO = 0.85
NO_SON_INTENCIONES = {"accuracy", "macro avg", "weighted avg", "micro avg"}


def leer(carpeta: Path, archivo: str) -> Dict:
    ruta = carpeta / archivo
    return json.loads(ruta.read_text(encoding="utf-8")) if ruta.exists() else {}


def por_intencion(reporte: Dict) -> Dict[str, Dict]:
    return {k: v for k, v in reporte.items() if k not in NO_SON_INTENCIONES and isinstance(v, dict) and "f1-score" in v}


def coma(x: float) -> str:
    return f"{x:.3f}".replace(".", ",")


def resumir(carpeta: Path, anterior: Optional[Path] = None, minimo: float = MINIMO) -> List[str]:
    intenciones = leer(carpeta, "intent_report.json")
    if not intenciones:
        raise FileNotFoundError(f"No está {carpeta / 'intent_report.json'}: ¿corriste rasa test nlu --cross-validation?")
    entidades = leer(carpeta, "DIETClassifier_report.json")
    previas = por_intencion(leer(anterior, "intent_report.json")) if anterior else {}
    ponderado = intenciones["weighted avg"]
    filas = sorted(por_intencion(intenciones).items(), key=lambda kv: kv[1]["f1-score"])

    lineas = [
        f"Intenciones: {len(filas)} · ejemplos: {ponderado['support']}",
        f"F1 ponderado de intenciones: {coma(ponderado['f1-score'])} (mínimo {coma(minimo)})",
    ]
    if entidades.get("weighted avg"):
        lineas.append(f"F1 ponderado de entidades: {coma(entidades['weighted avg']['f1-score'])}")
    lineas.append("Por intención (de la más baja a la más alta):")
    for nombre, datos in filas:
        cambio = ""
        if nombre in previas:
            delta = datos["f1-score"] - previas[nombre]["f1-score"]
            cambio = f"  ({'+' if delta >= 0 else ''}{coma(delta)} respecto de la anterior)"
        lineas.append(f"  {nombre:<26} {coma(datos['f1-score'])}  n={datos['support']}{cambio}")
    return lineas


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("carpeta", type=Path)
    parser.add_argument("--anterior", type=Path)
    parser.add_argument("--minimo", type=float, default=MINIMO)
    args = parser.parse_args(argv)

    for linea in resumir(args.carpeta, args.anterior, args.minimo):
        print(linea)
    f1 = leer(args.carpeta, "intent_report.json")["weighted avg"]["f1-score"]
    if f1 < args.minimo:
        print(f"\nNO CUMPLE: el F1 ponderado ({coma(f1)}) está bajo {coma(args.minimo)}. No despliegues este modelo.")
        return 1
    print(f"\nCUMPLE: el F1 ponderado ({coma(f1)}) es de al menos {coma(args.minimo)}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
