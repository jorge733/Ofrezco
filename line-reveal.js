// Revelado de líneas: cada línea visual del título aparece de izquierda a derecha tapada
// por un bloque de color, que luego se retira hacia la derecha y deja el texto.
// Se activa con data-line-reveal en el título. Opcional: data-line-reveal="left" invierte el sentido.
// El color del bloque se cambia con la variable CSS --line-reveal-block (style.css).
(() => {
  const titulos = document.querySelectorAll("[data-line-reveal]");
  if (!titulos.length) return;

  const sinMovimiento = window.matchMedia("(prefers-reduced-motion: reduce)");

  titulos.forEach((titulo) => {
    const original = titulo.innerHTML; // el mismo texto, siempre una sola copia
    let estado = "pendiente"; // pendiente → animando → listo
    let anchoMedido = 0;
    let marco = 0;
    let finAnimacion = 0;
    let observador = null;

    titulo.classList.add("line-reveal");
    if (titulo.dataset.lineReveal === "left") titulo.classList.add("line-reveal--left");

    // Agrupa las palabras según la línea en que realmente quedaron renderizadas,
    // conservando los elementos en línea (em, strong…) de cada palabra.
    const dividir = () => {
      titulo.innerHTML = original;
      const palabras = [];
      const nodos = [];
      const recorrido = document.createTreeWalker(titulo, NodeFilter.SHOW_TEXT);
      while (recorrido.nextNode()) nodos.push(recorrido.currentNode);
      nodos.forEach((nodo) => {
        const fragmento = document.createDocumentFragment();
        nodo.textContent.split(/(\s+)/).forEach((parte) => {
          if (!parte) return;
          if (/^\s+$/.test(parte)) { fragmento.append(" "); return; }
          const palabra = document.createElement("span");
          palabra.textContent = parte;
          palabras.push(palabra);
          fragmento.append(palabra);
        });
        nodo.replaceWith(fragmento);
      });

      const lineas = [];
      let arriba = null;
      palabras.forEach((palabra) => {
        const top = Math.round(palabra.getBoundingClientRect().top);
        if (arriba === null || Math.abs(top - arriba) > 2) { lineas.push([]); arriba = top; }
        lineas[lineas.length - 1].push(palabra);
      });

      const resultado = document.createDocumentFragment();
      lineas.forEach((grupo, i) => {
        const fila = document.createElement("span");
        fila.className = "line-reveal__row";
        const linea = document.createElement("span");
        linea.className = "line-reveal__line";
        linea.style.setProperty("--i", i);
        let cadena = []; // [originalAncestro, clon] desde el título hacia adentro
        grupo.forEach((palabra, j) => {
          const ancestros = [];
          for (let el = palabra.parentElement; el && el !== titulo; el = el.parentElement) ancestros.unshift(el);
          let comun = 0;
          while (comun < cadena.length && comun < ancestros.length && cadena[comun][0] === ancestros[comun]) comun++;
          cadena = cadena.slice(0, comun);
          if (j > 0) (cadena.length ? cadena[cadena.length - 1][1] : linea).append(" ");
          for (let k = comun; k < ancestros.length; k++) {
            const clon = ancestros[k].cloneNode(false);
            (cadena.length ? cadena[cadena.length - 1][1] : linea).append(clon);
            cadena.push([ancestros[k], clon]);
          }
          (cadena.length ? cadena[cadena.length - 1][1] : linea).append(palabra.textContent);
        });
        const bloque = document.createElement("span");
        bloque.className = "line-reveal__block";
        bloque.setAttribute("aria-hidden", "true");
        linea.append(bloque);
        fila.append(linea);
        if (i > 0) resultado.append(" "); // separa las líneas al leer el texto
        resultado.append(fila);
      });
      titulo.replaceChildren(resultado);
      titulo.dataset.lines = lineas.length;
      anchoMedido = titulo.clientWidth;
    };

    const terminar = () => {
      clearTimeout(finAnimacion);
      estado = "listo";
      titulo.classList.remove("is-animating");
      titulo.classList.add("is-done");
    };

    const revelar = () => {
      if (estado !== "pendiente") return;
      if (sinMovimiento.matches) { terminar(); return; }
      estado = "animando";
      titulo.getBoundingClientRect(); // fija el estado inicial antes de animar
      titulo.classList.add("is-animating");
      const lineas = Number(titulo.dataset.lines) || 1;
      // última línea: (n-1)·0,15 s + 0,3 s + 0,6 s
      finAnimacion = setTimeout(terminar, ((lineas - 1) * 0.15 + 0.9) * 1000 + 50);
    };

    const preparar = () => {
      marco = 0;
      // Si cambia el diseño a mitad de la animación, se muestra el estado final correcto.
      if (estado === "animando") terminar();
      dividir();
    };
    const programar = () => { if (!marco) marco = requestAnimationFrame(preparar); };

    preparar();
    if (sinMovimiento.matches) terminar();

    if ("IntersectionObserver" in window) {
      observador = new IntersectionObserver((entradas) => {
        if (!entradas.some((e) => e.isIntersecting)) return;
        observador.disconnect();
        observador = null;
        revelar();
      }, { rootMargin: "0px 0px -10% 0px" });
      observador.observe(titulo);
    } else {
      terminar();
    }

    let observadorTamano = null;
    if ("ResizeObserver" in window) {
      observadorTamano = new ResizeObserver(() => { if (titulo.clientWidth !== anchoMedido) programar(); });
      observadorTamano.observe(titulo);
    }
    if (document.fonts) {
      document.fonts.ready.then(programar);
      document.fonts.addEventListener?.("loadingdone", programar);
    }
    const alCambiarPreferencia = () => { if (sinMovimiento.matches) terminar(); };
    sinMovimiento.addEventListener?.("change", alCambiarPreferencia);

    // Limpieza (por si la sección se retira de la página)
    titulo.lineRevealDestroy = () => {
      observador?.disconnect();
      observadorTamano?.disconnect();
      cancelAnimationFrame(marco);
      clearTimeout(finAnimacion);
      document.fonts?.removeEventListener?.("loadingdone", programar);
      sinMovimiento.removeEventListener?.("change", alCambiarPreferencia);
      titulo.innerHTML = original;
      titulo.classList.remove("line-reveal", "line-reveal--left", "is-animating", "is-done");
    };
  });
})();
