"""Solicitud de cotización de un portón (pedidos del dueño, 2026-12-22 y 2026-12-23; accesorios, 2026-12-28): diseños,
lugar de la instalación y el resumen.

El bot no da precios de portones ni pregunta la madera. Arma la solicitud con el tipo (corredizo, batiente o elevadizo
de paneles), el diseño del catálogo (si hay diseños cargados para ese tipo), las medidas referenciales, los accesorios
que elige el cliente (uno, los dos o ninguno) y dónde se instala; la encargada de ventas arma la propuesta (material y
precio, con los accesorios) y se la envía al cliente en la proforma por este chat. Los diseños salen del catálogo del
backend, con sus fotos.
"""
import json
import re
from typing import Any, Dict, List, Optional

from .formato import formatear_metros
from .medidas import normalizar_texto

Diseno = Dict[str, Any]

# El cliente quiere un diseño que no está en el catálogo: se conversa con el asesor.
OTRO_DISENO = "OTRO"
# Cómo se nombra cada tipo en los mensajes ("Portón elevadizo de paneles").
NOMBRE_TIPO = {"corredizo": "corredizo", "batiente": "batiente", "elevadizo": "elevadizo de paneles"}
# Diseños que se muestran por tipo: tres, como pidió el dueño. Así también se respeta el límite de WhatsApp a los
# mensajes seguidos a un mismo cliente (ver parques.MAX_TARJETAS).
MAX_TARJETAS = 3
BOTON_OTRO_DISENO = {"title": "Otro diseño", "payload": '/elegir_diseno{"diseno": "OTRO"}'}
_OTRO = r"\b(otro|otra|propio|propia|mio|mia|diferente|distinto|a mi gusto|ninguno de esos|personalizado)\b"

# Localidades a 45 minutos o más de Santa Cruz de la Sierra y otras ciudades del país (texto sin tildes).
LOCALIDADES = (
    r"\b(montero|warnes|cotoca|la guardia|el torno|porongo|okinawa|portachuelo|minero|yapacani|san julian|samaipata|"
    r"camiri|puerto suarez|puerto quijarro|san ignacio|concepcion|cochabamba|la paz|el alto|sucre|tarija|oruro|potosi|"
    r"trinidad|cobija|riberalta)\b"
)
# Palabras que delatan una dirección escrita ("4to anillo y radial 10, calle 3 #45").
_DIRECCION = (
    r"\b(calle|av|avenida|anillo|barrio|zona|radial|urb|urbanizacion|condominio|km|kilometro|carretera|camino|entre|"
    r"esquina|esq|nro|numero|casa|mz|manzana|uv|edificio|plaza|mercado|frente|cerca|detras|lado|villa|plan|cuadras?|"
    r"surtidor|colegio|iglesia|modulo|puente|rotonda|parada|lote|equipetrol|centro)\b|#\s*\d|\bb/"
)
# Con estas intenciones, un texto sin palabras de dirección es otra cosa ("con motor", "hablar con un asesor", "no").
_INTENCIONES_QUE_PUEDEN_SER_DIRECCION = {None, "nlu_fallback", "consultar_informacion"}
MAX_DIRECCION = 500


def disenos_del_tipo(catalogo: Dict[str, Any], tipo: Optional[str]) -> List[Diseno]:
    """Diseños activos del catálogo para ese tipo de portón ("corredizo"), en el orden en que se cargaron."""
    tipo_catalogo = tipo.upper() if tipo else None
    return [d for d in catalogo.get("disenos", []) if tipo_catalogo is None or d.get("tipo_porton") == tipo_catalogo]


def buscar_diseno(texto: Optional[str], disenos: List[Diseno]) -> Optional[Diseno]:
    """El diseño que nombra el texto: su código (el del botón) o su nombre ("el clásico"). None si no o si es ambiguo."""
    if not isinstance(texto, str) or not texto.strip():
        return None
    normal = normalizar_texto(texto).strip()
    for diseno in disenos:
        if normal in (normalizar_texto(diseno["codigo"]), normalizar_texto(diseno["nombre"])):
            return diseno
    candidatos = [d for d in disenos if re.search(rf"\b{re.escape(normalizar_texto(d['nombre']))}\b", normal)]
    return candidatos[0] if len(candidatos) == 1 else None


def pide_otro_diseno(texto: Optional[str]) -> bool:
    """"Tengo mi propio diseño", "otro": quiere uno que no está en el catálogo."""
    if not texto:
        return False
    return texto.strip().upper() == OTRO_DISENO or bool(re.search(_OTRO, normalizar_texto(texto)))


def tarjeta_diseno(diseno: Diseno) -> Dict[str, Any]:
    """Tarjeta con la foto del diseño, su nombre y descripción, y el botón para elegirlo."""
    fotos = diseno.get("fotos") or []
    texto = f"*{diseno['nombre']}*" + (f"\n{diseno['descripcion']}" if diseno.get("descripcion") else "")
    payload = "/elegir_diseno" + json.dumps({"diseno": diseno["codigo"]})
    return {"imagen": fotos[0] if fotos else None, "texto": texto, "botones": [{"title": "Elegir este", "payload": payload}]}


def ya_mostro_disenos(eventos: List[Dict[str, Any]]) -> bool:
    """Si las tarjetas de diseños ya se enviaron en esta pregunta: se busca hacia atrás hasta que el formulario pidió
    otro dato (o terminó)."""
    for evento in reversed(eventos):
        if evento.get("event") == "slot" and evento.get("name") == "requested_slot" and evento.get("value") != "diseno":
            return False
        if evento.get("event") == "bot":
            tarjeta = ((evento.get("data") or {}).get("custom") or {}).get("tarjeta") or {}
            if any(str(b.get("payload", "")).startswith("/elegir_diseno") for b in tarjeta.get("botones", [])):
                return True
    return False


def _coordenada(valor: Any, maximo: float) -> Optional[float]:
    if isinstance(valor, bool) or not isinstance(valor, (int, float)) or abs(valor) > maximo:
        return None
    return round(float(valor), 6)


def ubicacion_compartida(entidades: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """La ubicación que el cliente envió desde WhatsApp (el backend la convierte en /compartir_ubicacion{...})."""
    valores = {e.get("entity"): e.get("value") for e in entidades}
    lat, lng = _coordenada(valores.get("latitud"), 90), _coordenada(valores.get("longitud"), 180)
    if lat is None or lng is None:
        return None
    ubicacion: Dict[str, Any] = {"lat": lat, "lng": lng}
    direccion = valores.get("direccion")
    if isinstance(direccion, str) and direccion.strip():
        ubicacion["direccion"] = direccion.strip()[:MAX_DIRECCION]
    return ubicacion


def parece_direccion(texto: Optional[str]) -> bool:
    normal = normalizar_texto(texto or "")
    return bool(re.search(_DIRECCION, normal) or re.search(LOCALIDADES, normal))


def direccion_escrita(texto: Optional[str], intencion: Optional[str]) -> Optional[str]:
    """El texto del cliente como dirección de la instalación (cuando el bot la pidió), o None si es otra cosa: un botón,
    un "sí", o algo que el modelo reconoce con otra intención y no tiene palabras de dirección ("con motor")."""
    texto = (texto or "").strip()
    if not texto or texto.startswith("/") or len(texto) < 5 or not re.search(r"[^\W\d_]", texto):
        return None
    if intencion not in _INTENCIONES_QUE_PUEDEN_SER_DIRECCION and not parece_direccion(texto):
        return None
    return texto[:MAX_DIRECCION]


def describir_lugar(ubicacion: Dict[str, Any]) -> str:
    direccion = ubicacion.get("direccion")
    if direccion and ubicacion.get("lat") is not None:
        return f"{direccion} (y la ubicación que me envió)"
    return direccion or "la ubicación que me envió"


def mensaje_solicitud(
    codigo: str,
    tipo: str,
    diseno: Optional[Diseno],
    ancho: Any,
    alto: Any,
    accesorios: List[str],
    preferencias: List[str],
    ubicacion: Dict[str, Any],
) -> str:
    """Resumen de la solicitud para el cliente: qué pidió y cuándo le llega la propuesta. Sin líneas en blanco: el canal
    REST de Rasa parte el texto en varios mensajes en cada "\\n\\n"."""
    porton = f"Portón {NOMBRE_TIPO.get(tipo, tipo)}" + (f" «{diseno['nombre']}»" if diseno else "")
    lineas = [
        f"¡Listo! Registré su solicitud de cotización *{codigo}*:",
        f"• {porton} de {formatear_metros(ancho)} m × {formatear_metros(alto)} m (medidas referenciales)",
        f"• Con {' y '.join(accesorios)}" if accesorios else "• Sin accesorios",
        f"• Instalación: {describir_lugar(ubicacion)}",
    ]
    if preferencias:
        lineas.append(f"• Le paso a ventas lo que me comentó: {', '.join(preferencias)}")
    lineas.append(
        "Nuestra encargada de ventas le enviará por este chat, en menos de 24 horas, la proforma con su propuesta: "
        "la madera y el precio."
    )
    return "\n".join(lineas)
