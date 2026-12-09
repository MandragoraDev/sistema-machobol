import { useEffect, useId, useRef } from 'react';

/**
 * Diálogo modal con el elemento <dialog> nativo: el navegador atrapa el foco dentro, lo devuelve al cerrar y lo cierra
 * con Esc (eso llama a onCerrar). Se abre y se cierra con `abierto`.
 */
export default function Dialogo({ abierto, titulo, onCerrar, children }) {
  const ref = useRef(null);
  const idTitulo = useId();

  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) dialogo.showModal();
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto]);

  return (
    <dialog
      ref={ref}
      onClose={onCerrar}
      aria-labelledby={idTitulo}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-lg border border-primary/15 bg-white p-0 text-stone-800 shadow-xl backdrop:bg-stone-900/40"
    >
      {abierto && (
        <div className="space-y-4 p-5">
          <h2 id={idTitulo} className="text-lg font-semibold text-primary">{titulo}</h2>
          {children}
        </div>
      )}
    </dialog>
  );
}
