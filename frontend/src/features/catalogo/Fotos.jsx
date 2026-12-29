import { useState } from 'react';

/** Fotos de un modelo del catálogo (parque o diseño de portón): la grande abre en otra pestaña; debajo, las miniaturas. */
export default function Fotos({ fotos, nombre, vacio }) {
  const [actual, setActual] = useState(0);
  if (fotos.length === 0) {
    return (
      <div className="flex aspect-[4/3] items-center justify-center rounded-t-lg bg-surface/60 px-6 text-center text-sm text-stone-500">
        {vacio}
      </div>
    );
  }
  return (
    <div>
      <a href={fotos[actual]} target="_blank" rel="noopener noreferrer" title="Ver la foto en tamaño completo">
        <img
          src={fotos[actual]}
          alt={`${nombre}, foto ${actual + 1} de ${fotos.length}`}
          className="aspect-[4/3] w-full rounded-t-lg bg-stone-100 object-cover"
          loading="lazy"
        />
      </a>
      {fotos.length > 1 && (
        <div className="flex gap-2 px-4 pt-3">
          {fotos.map((foto, i) => (
            <button
              key={foto}
              type="button"
              onClick={() => setActual(i)}
              aria-label={`Ver foto ${i + 1}`}
              aria-pressed={i === actual}
              className={`size-12 overflow-hidden rounded-md ring-2 transition ${i === actual ? 'ring-primary' : 'ring-transparent hover:ring-primary/30'}`}
            >
              <img src={foto} alt="" className="size-full object-cover" loading="lazy" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
