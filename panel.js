import { app, auth, db } from "./firebase.js";
import { comprimirImagen } from "./imagenes.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";
import {
  doc,
  getDoc,
  setDoc,
  writeBatch,
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

// Enlaces que no se pueden usar porque chocan con páginas o archivos del sitio
const RESERVADOS = ["cuenta", "cuentas", "panel", "pagina", "paginas", "index", "style", "app", "script", "firebase", "vercel", "logo", "imagenes", "404", "terminos", "privacidad", "contacto", "robots", "sitemap", "tienda", "precios", "planes", "invita", "api", "admin", "administrador", "ayuda", "soporte", "login", "registro", "entrar", "blog", "inicio", "home", "serviceplanet", "service-planet", "ofrezco", "oficial", "www", "mail", "correo", "pago", "pagos", "flow", "seguridad", "legal", "nosotros", "faq", "demo", "ejemplo", "functions", "favicon", "apple-touch-icon", "og-image"];

// Tamaño máximo de cada imagen (se achican antes de guardarlas)
const TAMANOS = {
  logo: { ancho: 320, alto: 320, formato: "image/webp", calidad: 0.85 },
  portada: { ancho: 1400, alto: 600 },
  servicio: { ancho: 800, alto: 800 }
};

const $ = (selector) => document.querySelector(selector);

let usuario = null;                           // usuario con sesión iniciada
let perfil = null;                            // perfil guardado en Firestore (null si aún no existe)
let imagenesPerfil = { logo: "", portada: "" }; // imágenes elegidas en el formulario de perfil
let imagenServicio = "";                      // imagen elegida en el formulario de servicio
let editandoId = null;                        // id del servicio que se está editando
let escuchandoProductos = false;
let slugEditado = false;                      // true cuando la persona escribe su enlace a mano

function mostrarMensaje(elemento, texto, ok = false) {
  elemento.textContent = texto;
  elemento.classList.toggle("ok", ok);
}

// Pone una imagen de fondo en un elemento (o la quita si no hay)
function pintarImagen(elemento, dataUrl) {
  elemento.style.backgroundImage = dataUrl ? `url("${dataUrl}")` : "";
  elemento.classList.toggle("has-image", Boolean(dataUrl));
}

// Conecta un <input type="file"> para que achique la imagen elegida
function alElegirImagen(input, tamano, alListo) {
  input.addEventListener("change", async () => {
    const archivo = input.files[0];
    input.value = "";
    if (!archivo) return;
    try {
      alListo(await comprimirImagen(archivo, tamano));
    } catch (error) {
      console.error(error);
      alert("No pudimos leer esa imagen. Prueba con otra en JPG o PNG.");
    }
  });
}

// ---------- Sesión ----------

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    location.href = "cuenta.html?modo=entrar";
    return;
  }
  usuario = user;
  $("#user-email").textContent = user.email;

  // Saludo con el nombre que dio al crear la cuenta (solo el primer nombre)
  const primerNombre = (user.displayName || "").trim().split(" ")[0];
  if (primerNombre) {
    $("#panel-greeting").textContent = `HOLA, ${primerNombre.toUpperCase()}`;
    $("#welcome-kicker").textContent = `HOLA, ${primerNombre.toUpperCase()}. TE DAMOS LA BIENVENIDA A SERVICE PLANET`;
  }

  const snap = await getDoc(doc(db, "perfiles", user.uid));
  if (snap.exists()) {
    perfil = snap.data();
    mostrarVistaPerfil();
    mostrarEnlace();
    activarProductos();
    pintarProximosPasos();
  } else {
    abrirCreacionRapida();
    mostrarBienvenida();
  }
  $("#panel").hidden = false;
  mostrarVista(!perfil ? "perfil" : location.hash === "#tienda" ? "tienda" : "inicio");
});

$("#logout").addEventListener("click", () => signOut(auth));

// ---------- Bienvenida ----------

function mostrarBienvenida() {
  try {
    if (localStorage.getItem("sp-bienvenida-vista")) return;
  } catch (error) {
    // Si el navegador bloquea localStorage, igual mostramos la bienvenida
  }
  $("#welcome").hidden = false;
}

$("#welcome-start").addEventListener("click", () => {
  $("#welcome").classList.add("closing");
  setTimeout(() => { $("#welcome").hidden = true; }, 500);
  try {
    localStorage.setItem("sp-bienvenida-vista", "1");
  } catch (error) {
    // Sin localStorage la bienvenida volverá a aparecer, no pasa nada
  }
});

// ---------- Perfil ----------

// "María Pastelería" → "maria-pasteleria"
function crearSlug(texto) {
  return texto
    .toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "") // quita tildes
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

// "+56 9 1234 5678" → "56912345678" (formato que usa wa.me)
function limpiarWhatsapp(texto) {
  let numero = texto.replace(/\D/g, "");
  if (numero.length === 9 && numero.startsWith("9")) numero = "56" + numero; // celular chileno sin código de país
  return numero;
}

function mostrarVistaPerfil() {
  pintarImagen($("#v-portada"), perfil.portada);
  const logo = $("#v-logo");
  pintarImagen(logo, perfil.logo);
  logo.textContent = perfil.logo ? "" : perfil.nombre.charAt(0).toUpperCase();
  $("#v-nombre").textContent = perfil.nombre;
  $("#v-zona").textContent = perfil.zona || "";
  $("#v-descripcion").textContent = perfil.descripcion;
  $("#v-whatsapp").textContent = `WhatsApp: +${perfil.whatsapp}`;

  $("#profile-view").hidden = false;
  $("#profile-form").hidden = true;
  $("#profile-edit").hidden = false;
}

function abrirFormularioPerfil() {
  if (perfil) {
    $("#p-nombre").value = perfil.nombre;
    $("#p-descripcion").value = perfil.descripcion;
    $("#p-zona").value = perfil.zona || "";
    $("#p-whatsapp").value = "+" + perfil.whatsapp;
    $("#p-slug").value = perfil.slug;
    slugEditado = true;
  }
  const redes = perfil?.redes || {};
  ["instagram", "tiktok", "facebook", "web", "email"].forEach((red) => { $(`#p-${red}`).value = redes[red] || ""; });
  const horario = perfil?.horario || {};
  document.querySelectorAll("#p-dias input").forEach((c) => { c.checked = (horario.dias || []).includes(Number(c.value)); });
  $("#p-abre").value = horario.abre || "";
  $("#p-cierra").value = horario.cierra || "";
  $("#p-carrito").checked = Boolean(perfil?.carrito);
  $("#p-reservas").checked = Boolean(perfil?.reservas);
  document.querySelectorAll("#p-modalidades input").forEach((c) => { c.checked = (perfil?.modalidades || []).includes(c.value); });
  $("#p-video").value = perfil?.enlaceVideo || "";
  const opcionesDiseno = [...document.querySelectorAll('input[name="diseno"]')];
  (opcionesDiseno.find((o) => o.value === perfil?.diseno) || opcionesDiseno[0]).checked = true;
  mostrarCampoVideo();
  $("#p-aviso").value = perfil?.aviso || "";
  $("#p-experiencia").value = perfil?.experiencia || "";
  $("#p-turno").value = String(perfil?.turno || 60);
  elegirColor(perfil?.color || "#1c56d9");
  imagenesPerfil = { logo: perfil?.logo || "", portada: perfil?.portada || "" };
  pintarImagenesPerfil();
  mostrarMensaje($("#profile-message"), "");

  irAPaso(1);
  $("#profile-view").hidden = true;
  $("#profile-form").hidden = false;
  $("#profile-edit").hidden = true;
  $("#profile-cancel").hidden = !perfil; // sin perfil no hay nada a qué volver
}

// ---------- Formularios por pasos ----------
// Convierte un formulario con bloques .step en un asistente con Atrás / Siguiente.
// puedeSaltar() dice si se puede ir directo a cualquier paso (al editar algo que ya existe).
function crearPasos(form, puedeSaltar) {
  const pasos = form.querySelectorAll(".step");
  const circulos = form.querySelectorAll(".stepper li");
  const atras = form.querySelector("[data-step-back]");
  const siguiente = form.querySelector("[data-step-next]");
  const guardar = form.querySelector("[type=submit]");
  const mensaje = form.querySelector(".form-message");
  let actual = 1;

  function irA(numero) {
    actual = numero;
    pasos.forEach((paso) => { paso.hidden = Number(paso.dataset.step) !== numero; });
    circulos.forEach((li, i) => {
      li.classList.toggle("active", i + 1 === numero);
      li.classList.toggle("done", i + 1 < numero);
    });
    const ultimo = numero === pasos.length;
    atras.hidden = numero === 1;
    siguiente.hidden = ultimo;
    guardar.hidden = !ultimo;
    mostrarMensaje(mensaje, "");
  }

  // Revisa los campos obligatorios de un paso; si falta algo, lo marca
  function valido(numero) {
    for (const campo of pasos[numero - 1].querySelectorAll("input, textarea, select")) {
      if (!campo.checkValidity()) {
        irA(numero);
        campo.reportValidity();
        return false;
      }
    }
    return true;
  }

  const subir = () => form.scrollIntoView({ behavior: "smooth", block: "start" });
  siguiente.addEventListener("click", () => { if (valido(actual)) { irA(actual + 1); subir(); } });
  atras.addEventListener("click", () => { irA(actual - 1); subir(); });

  circulos.forEach((li, i) => {
    li.addEventListener("click", () => {
      if (i + 1 < actual || (puedeSaltar() && valido(actual))) irA(i + 1);
    });
  });

  // Enter en un paso intermedio avanza en vez de guardar
  form.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.target.tagName === "INPUT" && actual < pasos.length) {
      event.preventDefault();
      siguiente.click();
    }
  });

  // Antes de guardar, revisa todos los pasos (se ejecuta antes que el guardado)
  form.addEventListener("submit", (event) => {
    for (let n = 1; n <= pasos.length; n++) {
      if (!valido(n)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
    }
  }, true);

  return irA;
}

const irAPaso = crearPasos($("#profile-form"), () => Boolean(perfil));
const irAPasoServicio = crearPasos($("#product-form"), () => Boolean(editandoId));

function pintarImagenesPerfil() {
  pintarImagen($("#logo-preview"), imagenesPerfil.logo);
  pintarImagen($("#cover-preview"), imagenesPerfil.portada);
  $("#logo-preview").textContent = imagenesPerfil.logo ? "" : "Tu logo";
  $("#cover-preview").textContent = imagenesPerfil.portada ? "" : "Tu imagen de portada";
  $("#logo-remove").hidden = !imagenesPerfil.logo;
  $("#cover-remove").hidden = !imagenesPerfil.portada;
}

$("#profile-edit").addEventListener("click", abrirFormularioPerfil);
$("#profile-cancel").addEventListener("click", mostrarVistaPerfil);

alElegirImagen($("#p-logo"), TAMANOS.logo, (url) => { imagenesPerfil.logo = url; pintarImagenesPerfil(); });
alElegirImagen($("#p-portada"), TAMANOS.portada, (url) => { imagenesPerfil.portada = url; pintarImagenesPerfil(); });
$("#logo-remove").addEventListener("click", () => { imagenesPerfil.logo = ""; pintarImagenesPerfil(); });
$("#cover-remove").addEventListener("click", () => { imagenesPerfil.portada = ""; pintarImagenesPerfil(); });

// ---------- Color de la página ----------
// Se puede elegir un color de la lista, uno libre con la rueda de colores, o escribir su código (#ff7b4a)

let colorElegido = "#1c56d9";

function elegirColor(color) {
  colorElegido = color.toLowerCase();
  const deLista = document.querySelector(`#p-color input[value="${colorElegido}"]`);
  document.querySelectorAll("#p-color input").forEach((r) => { r.checked = r === deLista; });
  $("#p-color-libre").value = colorElegido;
  $("#p-color-codigo").value = colorElegido;
  $(".color-wheel").classList.toggle("active", !deLista);
  $(".color-wheel").style.setProperty("--c", colorElegido);
}

// "f60" o "#FF6600" → "#ff6600" (null si no es un código válido)
function normalizarColor(texto) {
  let codigo = texto.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(codigo)) codigo = codigo.split("").map((c) => c + c).join("");
  return /^[0-9a-f]{6}$/.test(codigo) ? `#${codigo}` : null;
}

document.querySelectorAll("#p-color input").forEach((radio) => {
  radio.addEventListener("change", () => elegirColor(radio.value));
});
$("#p-color-libre").addEventListener("input", () => elegirColor($("#p-color-libre").value));
$("#p-color-codigo").addEventListener("input", () => {
  const color = normalizarColor($("#p-color-codigo").value);
  if (color) {
    colorElegido = color;
    $("#p-color-libre").value = color;
    document.querySelectorAll("#p-color input").forEach((r) => { r.checked = r.value === color; });
    $(".color-wheel").classList.toggle("active", !document.querySelector("#p-color input:checked"));
    $(".color-wheel").style.setProperty("--c", color);
  }
});
$("#p-color-codigo").addEventListener("change", () => {
  // Si escribió algo inválido, volvemos a mostrar el último color bueno
  $("#p-color-codigo").value = colorElegido;
});

// Mientras escribe el nombre, sugerimos el enlace (hasta que lo edite a mano)
$("#p-nombre").addEventListener("input", () => {
  if (!slugEditado) $("#p-slug").value = crearSlug($("#p-nombre").value);
});
$("#p-slug").addEventListener("input", () => { slugEditado = true; });
$("#p-slug").addEventListener("change", () => { $("#p-slug").value = crearSlug($("#p-slug").value); });

$("#profile-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const mensaje = $("#profile-message");
  const boton = $("#profile-submit");

  const datos = {
    nombre: $("#p-nombre").value.trim(),
    descripcion: $("#p-descripcion").value.trim(),
    zona: $("#p-zona").value.trim(),
    whatsapp: limpiarWhatsapp($("#p-whatsapp").value),
    slug: crearSlug($("#p-slug").value),
    logo: imagenesPerfil.logo,
    portada: imagenesPerfil.portada,
    redes: {
      instagram: $("#p-instagram").value.trim().replace(/^@/, ""),
      tiktok: $("#p-tiktok").value.trim().replace(/^@/, ""),
      facebook: $("#p-facebook").value.trim(),
      web: $("#p-web").value.trim(),
      email: $("#p-email").value.trim()
    },
    horario: {
      dias: [...document.querySelectorAll("#p-dias input:checked")].map((c) => Number(c.value)),
      abre: $("#p-abre").value,
      cierra: $("#p-cierra").value
    },
    carrito: $("#p-carrito").checked,
    reservas: $("#p-reservas").checked,
    modalidades: [...document.querySelectorAll("#p-modalidades input:checked")].map((c) => c.value),
    enlaceVideo: $("#p-video").value.trim(),
    turno: Number($("#p-turno").value),
    aviso: $("#p-aviso").value.trim(),
    experiencia: Math.min(80, Math.max(0, parseInt($("#p-experiencia").value, 10) || 0)),
    diseno: document.querySelector('input[name="diseno"]:checked')?.value || "profesional",
    color: colorElegido
  };
  $("#p-slug").value = datos.slug;
  await guardarPerfil(datos, mensaje, boton);
});

// Guarda el perfil y su enlace. Devuelve true si se guardó.
// "extras" son escrituras que van en el mismo lote (por ejemplo, servicios de ejemplo).
async function guardarPerfil(datos, mensaje, boton, extras = () => {}) {
  if (datos.nombre.length === 0) { mostrarMensaje(mensaje, "Escribe el nombre de tu negocio."); return false; }
  if (datos.slug.length < 3) { mostrarMensaje(mensaje, "El enlace debe tener al menos 3 letras o números."); return false; }
  if (RESERVADOS.includes(datos.slug)) { mostrarMensaje(mensaje, "Ese enlace no está disponible. Prueba otro."); return false; }
  if (datos.whatsapp.length < 10) { mostrarMensaje(mensaje, "Revisa el WhatsApp. Ejemplo: +56 9 1234 5678"); return false; }

  boton.disabled = true;
  mostrarMensaje(mensaje, "");

  try {
    // Guardamos perfil y enlace juntos: o se guarda todo, o nada.
    const batch = writeBatch(db);
    const slugAnterior = perfil ? perfil.slug : null;

    if (datos.slug !== slugAnterior) {
      const ocupado = await getDoc(doc(db, "slugs", datos.slug));
      if (ocupado.exists()) {
        mostrarMensaje(mensaje, "Ese enlace ya está ocupado. Prueba otro.");
        return false;
      }
      batch.set(doc(db, "slugs", datos.slug), { uid: usuario.uid });
      if (slugAnterior) batch.delete(doc(db, "slugs", slugAnterior));
    }

    batch.set(doc(db, "perfiles", usuario.uid), datos);
    extras(batch);
    await batch.commit();

    perfil = datos;
    mostrarVistaPerfil();
    mostrarEnlace();
    activarProductos();
    pintarProximosPasos();
    return true;
  } catch (error) {
    console.error(error);
    const texto = error.code === "permission-denied"
      ? "Ese enlace ya está ocupado. Prueba otro."
      : "No se pudo guardar. Inténtalo de nuevo.";
    mostrarMensaje(mensaje, texto);
    return false;
  } finally {
    boton.disabled = false;
  }
}

// ---------- Enlace disponible (se revisa mientras escribe) ----------

// Dice si un enlace se puede usar: { ok, texto }
async function revisarEnlace(slug) {
  if (slug.length < 3) return { ok: false, texto: "Usa al menos 3 letras o números." };
  if (RESERVADOS.includes(slug)) return { ok: false, texto: "Ese enlace no está disponible." };
  if (perfil && slug === perfil.slug) return { ok: true, texto: "✓ Es tu enlace actual." };
  try {
    const ocupado = await getDoc(doc(db, "slugs", slug));
    return ocupado.exists()
      ? { ok: false, texto: "✗ Ese enlace ya está ocupado. Prueba otro." }
      : { ok: true, texto: `✓ serviceplanet.cl/${slug} está disponible.` };
  } catch {
    return { ok: true, texto: "" }; // sin conexión: lo revisamos de nuevo al guardar
  }
}

// Muestra bajo el campo si el enlace está libre. Si "autoLibre" dice que el enlace se generó solo,
// y está ocupado, probamos agregándole un número (maria-pasteleria-2) para que no tenga que pensar en otro.
function vigilarEnlace(input, estado, autoLibre) {
  let espera;
  let turno = 0;
  const revisar = () => {
    clearTimeout(espera);
    const slug = crearSlug(input.value);
    if (!slug) { estado.textContent = ""; return; }
    espera = setTimeout(async () => {
      const mio = ++turno;
      let resultado = await revisarEnlace(slug);
      if (!resultado.ok && autoLibre() && slug.length >= 3 && !(perfil && slug === perfil.slug)) {
        for (let n = 2; n <= 9 && !resultado.ok; n++) {
          const alternativa = `${slug.slice(0, 37)}-${n}`;
          const prueba = await revisarEnlace(alternativa);
          if (prueba.ok) { if (mio === turno) input.value = alternativa; resultado = prueba; }
        }
      }
      if (mio !== turno) return; // llegó otra revisión más nueva
      estado.textContent = resultado.texto;
      estado.classList.toggle("ok", resultado.ok);
      estado.classList.toggle("error", !resultado.ok);
    }, 450);
  };
  input.addEventListener("input", revisar);
  input.addEventListener("revisar", revisar);
}

vigilarEnlace($("#p-slug"), $("#p-slug-estado"), () => !slugEditado);
$("#p-nombre").addEventListener("input", () => { if (!slugEditado) $("#p-slug").dispatchEvent(new Event("revisar")); });

// ---------- Creación rápida ----------
// Para empezar solo pedimos nombre, WhatsApp y enlace. Si elige su rubro, dejamos
// una descripción y servicios de ejemplo para que la página no parta vacía.

const RUBROS = {
  belleza: {
    nombre: "💇 Belleza",
    descripcion: "Cortes, color y cuidado para que te veas y te sientas bien.",
    servicios: [["✂️", "Corte de pelo"], ["🎨", "Coloración"], ["💅", "Manicure"]]
  },
  clases: {
    nombre: "📚 Clases",
    descripcion: "Clases a tu ritmo, presenciales u online, para aprender de verdad.",
    servicios: [["📚", "Clase particular"], ["💻", "Clase online"], ["📝", "Preparación de pruebas"]]
  },
  comida: {
    nombre: "🎂 Comida y repostería",
    descripcion: "Preparaciones caseras hechas con cariño, por encargo.",
    servicios: [["🎂", "Torta personalizada"], ["🧁", "Cupcakes por docena"], ["🍪", "Galletas decoradas"]]
  },
  hogar: {
    nombre: "🔧 Hogar y reparaciones",
    descripcion: "Arreglos y mantenciones para tu casa, con trabajo prolijo y garantizado.",
    servicios: [["📋", "Visita y presupuesto"], ["🔧", "Reparación"], ["🛠️", "Instalación"]]
  },
  bienestar: {
    nombre: "💆 Bienestar",
    descripcion: "Un momento para ti: relájate y recupera tu energía.",
    servicios: [["💆", "Masaje de relajación"], ["🧖", "Limpieza facial"], ["🧘", "Sesión de relajación"]]
  },
  eventos: {
    nombre: "📸 Fotos y eventos",
    descripcion: "Capturamos y hacemos inolvidables tus momentos importantes.",
    servicios: [["📸", "Sesión de fotos"], ["🎉", "Cobertura de evento"], ["🎬", "Video"]]
  },
  mascotas: {
    nombre: "🐶 Mascotas",
    descripcion: "Cuidamos a tu mascota como si fuera nuestra.",
    servicios: [["🐕", "Paseo"], ["🛁", "Baño y peluquería"], ["🏠", "Cuidado a domicilio"]]
  },
  otro: { nombre: "✨ Otro", descripcion: "", servicios: [] }
};

Object.entries(RUBROS).forEach(([clave, rubro]) => {
  const opcion = document.createElement("label");
  opcion.innerHTML = '<input type="radio" name="rubro"><span></span>';
  opcion.querySelector("input").value = clave;
  opcion.querySelector("span").textContent = rubro.nombre;
  $("#q-rubros").append(opcion);
});

let slugRapidoEditado = false;

function abrirCreacionRapida() {
  $("#profile-title").textContent = "Crea tu página";
  $("#quick-form").hidden = false;
  $("#profile-form").hidden = true;
  $("#profile-view").hidden = true;
  $("#profile-edit").hidden = true;
}

$("#q-nombre").addEventListener("input", () => {
  if (slugRapidoEditado) return;
  $("#q-slug").value = crearSlug($("#q-nombre").value);
  $("#q-slug").dispatchEvent(new Event("revisar"));
});
$("#q-slug").addEventListener("input", () => { slugRapidoEditado = true; });
$("#q-slug").addEventListener("change", () => { $("#q-slug").value = crearSlug($("#q-slug").value); });
vigilarEnlace($("#q-slug"), $("#q-slug-estado"), () => !slugRapidoEditado);

// Pasa lo que ya escribió al formulario completo
$("#quick-full").addEventListener("click", () => {
  $("#quick-form").hidden = true;
  $("#profile-title").textContent = "Tu perfil";
  abrirFormularioPerfil();
  $("#p-nombre").value = $("#q-nombre").value;
  $("#p-whatsapp").value = $("#q-whatsapp").value;
  $("#p-slug").value = $("#q-slug").value;
  slugEditado = slugRapidoEditado;
  const rubro = RUBROS[document.querySelector('input[name="rubro"]:checked')?.value];
  if (rubro && !$("#p-descripcion").value) $("#p-descripcion").value = rubro.descripcion;
});

$("#quick-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  for (const campo of ["#q-nombre", "#q-whatsapp", "#q-slug"]) {
    if (!$(campo).checkValidity()) { $(campo).reportValidity(); return; }
  }
  const rubro = RUBROS[document.querySelector('input[name="rubro"]:checked')?.value] || RUBROS.otro;
  const datos = {
    ...perfilVacio(),
    nombre: $("#q-nombre").value.trim(),
    descripcion: rubro.descripcion,
    whatsapp: limpiarWhatsapp($("#q-whatsapp").value),
    slug: crearSlug($("#q-slug").value)
  };
  $("#q-slug").value = datos.slug;

  const creado = await guardarPerfil(datos, $("#quick-message"), $("#quick-submit"), (batch) => {
    rubro.servicios.forEach(([emoji, nombre]) => {
      batch.set(doc(productosRef()), {
        emoji, nombre, precio: "A convenir", descripcion: "", categoria: "", duracion: "",
        destacado: false, oculto: false, imagen: "", ejemplo: true,
        anio: null, kilometraje: null, combustible: "", transmision: "",
        creado: serverTimestamp()
      });
    });
  });
  if (!creado) return;
  $("#quick-form").hidden = true;
  $("#profile-title").textContent = "Tu perfil";
  mostrarVista("inicio");
});

// Un perfil con todo en blanco (lo que el asistente completo guardaría sin tocar nada)
function perfilVacio() {
  return {
    nombre: "", descripcion: "", zona: "", whatsapp: "", slug: "", logo: "", portada: "",
    redes: { instagram: "", tiktok: "", facebook: "", web: "", email: "" },
    horario: { dias: [], abre: "", cierra: "" },
    carrito: false, reservas: false, modalidades: [], enlaceVideo: "", turno: 60,
    aviso: "", experiencia: 0, diseno: "profesional", color: "#1c56d9"
  };
}

// ---------- Próximos pasos ----------
// Una lista de tareas en el inicio que se va marcando sola. Desaparece cuando está todo listo.

let cantidadServicios = 0;

function compartioEnlace() {
  try { return localStorage.getItem("sp-compartido") === "1"; } catch { return false; }
}
function marcarCompartido() {
  try { localStorage.setItem("sp-compartido", "1"); } catch {}
  pintarProximosPasos();
}

function pintarProximosPasos() {
  if (!perfil) return;
  const pasos = [
    { hecho: true, texto: "Crea tu página", detalle: "¡Listo! Ya está en internet." },
    { hecho: Boolean(perfil.logo || perfil.portada), texto: "Sube tu logo o una portada", detalle: "Tu página se verá más profesional.", boton: "Subir", accion: () => { mostrarVista("perfil"); abrirFormularioPerfil(); } },
    { hecho: cantidadServicios > 0, texto: "Agrega tus servicios y precios", detalle: "Si elegiste un rubro, edita los de ejemplo.", boton: "Agregar", accion: () => mostrarVista("servicios") },
    { hecho: fotosGaleria > 0, texto: "Muestra fotos de tus trabajos", detalle: "Es lo que más confianza da.", boton: "Subir fotos", accion: () => mostrarVista("trabajos") },
    { hecho: Boolean(perfil.horario?.dias?.length || perfil.zona), texto: "Di dónde y cuándo atiendes", detalle: "Zona y horario de atención.", boton: "Completar", accion: () => { mostrarVista("perfil"); abrirFormularioPerfil(); irAPaso(2); } },
    { hecho: compartioEnlace(), texto: "Comparte tu enlace", detalle: "Por WhatsApp, redes o con tu código QR.", boton: "Compartir", accion: () => $("#share-whatsapp").click() }
  ];
  const listos = pasos.filter((p) => p.hecho).length;
  $("#next-steps").hidden = listos === pasos.length;
  $("#next-progress").textContent = `${listos} de ${pasos.length}`;
  const lista = $("#next-list");
  lista.innerHTML = "";
  pasos.forEach((paso) => {
    const item = document.createElement("li");
    item.classList.toggle("done", paso.hecho);
    item.innerHTML = '<span class="next-check" aria-hidden="true"></span><span class="next-text"><span></span><small></small></span>';
    item.querySelector(".next-check").textContent = paso.hecho ? "✓" : "";
    item.querySelector(".next-text span").textContent = paso.texto;
    item.querySelector("small").textContent = paso.detalle;
    if (paso.boton) {
      const boton = Object.assign(document.createElement("button"), { type: "button", className: "button button-small button-outline", textContent: paso.boton });
      boton.addEventListener("click", paso.accion);
      item.append(boton);
    }
    lista.append(item);
  });
}

["#copy-link", "#share-whatsapp", "#download-qr"].forEach((id) => $(id).addEventListener("click", marcarCompartido));

// ---------- Enlace para compartir ----------

function enlacePublico(slug) {
  // En tu computador no existen los enlaces "bonitos" (eso lo hace Vercel), así que usamos pagina.html?u=
  const esLocal = ["localhost", "127.0.0.1"].includes(location.hostname);
  return esLocal ? `${location.origin}/pagina.html?u=${slug}` : `${location.origin}/${slug}`;
}

function mostrarEnlace() {
  const url = enlacePublico(perfil.slug);
  $("#share-link").href = url;
  $("#share-link").textContent = url.replace(/^https?:\/\//, "");
  $("#share-whatsapp").href = `https://wa.me/?text=${encodeURIComponent(`Mira mi página: ${url}`)}`;
  $("#share-box").hidden = false;
  dibujarQR(url);
  actualizarVistaPrevia();
}

// ---------- Vista previa (PC / móvil) ----------
const ANCHO_PC = 1280; // la página se dibuja como en una pantalla de PC y se achica para caber

function actualizarVistaPrevia() {
  if (!perfil) return;
  $("#preview-card").hidden = false;
  // el ?v= obliga al navegador a cargarla de nuevo con los cambios
  $("#preview-iframe").src = `${enlacePublico(perfil.slug)}${enlacePublico(perfil.slug).includes("?") ? "&" : "?"}v=${Date.now()}`;
  ajustarVistaPrevia();
}

function ajustarVistaPrevia() {
  const escenario = $("#preview-stage");
  const marco = escenario.querySelector(".preview-frame");
  if (!escenario.clientWidth) return; // todavía no se ve en pantalla
  if (escenario.dataset.device === "pc") {
    const escala = Math.min(1, escenario.clientWidth / ANCHO_PC);
    marco.style.setProperty("--escala", escala);
    escenario.style.height = `${800 * escala}px`;
  } else {
    marco.style.setProperty("--escala", 1);
    escenario.style.height = "";
  }
}

document.querySelectorAll(".preview-tabs [data-device]").forEach((boton) => {
  boton.addEventListener("click", () => {
    document.querySelectorAll(".preview-tabs [data-device]").forEach((b) => b.classList.toggle("active", b === boton));
    $("#preview-stage").dataset.device = boton.dataset.device;
    ajustarVistaPrevia();
  });
});
$("#preview-reload").addEventListener("click", actualizarVistaPrevia);
window.addEventListener("resize", ajustarVistaPrevia);
// ---------- Barra lateral: cada sección se ve por separado ----------
const dash = $("#panel");
const ES_MOVIL = window.matchMedia("(max-width: 780px)");

function mostrarVista(nombre) {
  dash.querySelectorAll(".dash-main [data-view]").forEach((s) => s.classList.toggle("view-active", s.dataset.view === nombre));
  dash.querySelectorAll(".side-item[data-go]").forEach((b) => b.classList.toggle("active", b.dataset.go === nombre));
  dash.classList.remove("menu-open");
  window.scrollTo({ top: 0 });
  if (nombre === "inicio") ajustarVistaPrevia();
}

dash.querySelectorAll(".side-item[data-go]").forEach((boton) => {
  boton.addEventListener("click", () => mostrarVista(boton.dataset.go));
});

// En PC achica/expande la barra; en el celular la cierra
try { if (localStorage.getItem("barraAchicada") === "1") dash.classList.add("collapsed"); } catch {}
$("#side-toggle").addEventListener("click", () => {
  if (ES_MOVIL.matches) { dash.classList.remove("menu-open"); return; }
  const achicada = dash.classList.toggle("collapsed");
  try { localStorage.setItem("barraAchicada", achicada ? "1" : "0"); } catch {}
  setTimeout(ajustarVistaPrevia, 220); // cuando termina la animación
});
$("#side-open").addEventListener("click", () => dash.classList.add("menu-open"));
$("#side-backdrop").addEventListener("click", () => dash.classList.remove("menu-open"));

// Trabajos y agenda aparecen en el menú solo cuando su sección está disponible
[["#gallery-card", "trabajos"], ["#bookings-card", "agenda"]].forEach(([tarjeta, vista]) => {
  const sincronizar = () => {
    const boton = dash.querySelector(`.side-item[data-go="${vista}"]`);
    boton.hidden = $(tarjeta).hidden;
    if (boton.hidden && boton.classList.contains("active")) mostrarVista("inicio");
  };
  new MutationObserver(sincronizar).observe($(tarjeta), { attributes: true, attributeFilter: ["hidden"] });
  sincronizar();
});

// Vista cliente: tu página a pantalla completa. El mismo botón sirve para volver.
$("#client-toggle").addEventListener("click", () => {
  if (!perfil) { mostrarVista("perfil"); return; }
  const activa = dash.classList.toggle("cliente");
  $("#client-view").hidden = !activa;
  $("#client-toggle-text").textContent = activa ? "Vista propietario" : "Vista cliente";
  $("#client-toggle").querySelector(".side-icon").textContent = activa ? "🛠️" : "👁️";
  document.body.style.overflow = activa ? "hidden" : "";
  dash.classList.remove("menu-open");
  if (activa) $("#client-iframe").src = $("#preview-iframe").src || enlacePublico(perfil.slug);
});


// Si cambian los servicios o las fotos, se recarga (esperando un poco para no recargar muchas veces seguidas)
let esperaVistaPrevia;
function refrescarVistaPreviaLuego() {
  clearTimeout(esperaVistaPrevia);
  esperaVistaPrevia = setTimeout(actualizarVistaPrevia, 800);
}

// Código QR para imprimir en el local, tarjetas o flyers
function dibujarQR(url) {
  if (typeof qrcode !== "function") return; // si la librería no cargó, simplemente no mostramos el QR
  const qr = qrcode(0, "M");
  qr.addData(url);
  qr.make();
  $("#share-qr").innerHTML = qr.createSvgTag({ cellSize: 3, margin: 2, scalable: true });
}

$("#download-qr").addEventListener("click", () => {
  if (typeof qrcode !== "function") return alert("No pudimos crear el QR. Recarga la página.");
  const qr = qrcode(0, "M");
  qr.addData($("#share-link").href);
  qr.make();
  const enlace = document.createElement("a");
  enlace.href = qr.createDataURL(12, 4);
  enlace.download = `qr-${perfil.slug}.gif`;
  enlace.click();
});

$("#copy-link").addEventListener("click", async () => {
  await navigator.clipboard.writeText($("#share-link").href);
  $("#copy-link").textContent = "¡Copiado!";
  setTimeout(() => { $("#copy-link").textContent = "Copiar enlace"; }, 2000);
});

// ---------- Servicios ----------

function productosRef() {
  return collection(db, "perfiles", usuario.uid, "productos");
}

function activarProductos() {
  $("#products-locked").hidden = true;
  if ($("#product-form").hidden) $("#product-new").hidden = false;
  $("#bookings-card").hidden = !perfil.reservas;
  if (escuchandoProductos) return;
  escuchandoProductos = true;
  escucharReservas();
  escucharGaleria();
  // onSnapshot vuelve a dibujar la lista cada vez que algo cambia en Firestore
  let primeraVez = true; // la primera lectura no cuenta como cambio
  onSnapshot(query(productosRef(), orderBy("creado")), (snap) => {
    mostrarProductos(snap.docs);
    if (!primeraVez) refrescarVistaPreviaLuego();
    primeraVez = false;
  });
}

function mostrarProductos(docs) {
  // Los servicios de ejemplo no cuentan hasta que la persona los edita
  cantidadServicios = docs.filter((d) => !d.data().ejemplo).length;
  pintarProximosPasos();
  const lista = $("#product-list");
  lista.innerHTML = "";

  // Sugerimos las categorías que ya usó para que no las escriba distinto cada vez
  const categorias = [...new Set(docs.map((d) => d.data().categoria).filter(Boolean))];
  $("#categorias").innerHTML = "";
  categorias.forEach((c) => $("#categorias").append(new Option(c)));

  if (docs.length === 0) {
    lista.innerHTML = '<li class="panel-hint">Aún no has agregado servicios.</li>';
    return;
  }

  docs.forEach((documento) => {
    const producto = documento.data();
    const item = $("#product-item").content.firstElementChild.cloneNode(true);
    const miniatura = item.querySelector(".product-thumb");
    pintarImagen(miniatura, producto.imagen);
    miniatura.textContent = producto.imagen ? "" : (producto.emoji || producto.nombre.charAt(0).toUpperCase());
    item.querySelector("strong").textContent = producto.nombre;
    item.querySelector(".price").textContent = producto.precio;
    item.querySelector(".row-tags").textContent = [
      producto.ejemplo && "✏️ Ejemplo: edítalo con tu precio",
      producto.destacado && "⭐ Destacado",
      producto.oculto && "⏸ Pausado",
      producto.categoria,
      producto.duracion && `⏱ ${producto.duracion}`,
      ...fichaVehiculo(producto)
    ].filter(Boolean).join(" · ");
    item.classList.toggle("paused", Boolean(producto.oculto));
    item.querySelector('[data-action="editar"]').addEventListener("click", () => abrirFormularioServicio(documento.id, producto));
    item.querySelector('[data-action="eliminar"]').addEventListener("click", () => eliminarProducto(documento.id, producto.nombre));
    lista.append(item);
  });
}

// Año, kilómetros, combustible y transmisión de un vehículo, listos para mostrar
function fichaVehiculo(producto) {
  return [
    producto.anio && String(producto.anio),
    Number.isFinite(producto.kilometraje) && `${producto.kilometraje.toLocaleString("es-CL")} km`,
    producto.combustible,
    producto.transmision
  ].filter(Boolean);
}

// "45000" → 45000; vacío o fuera de rango → null
function entero(texto, minimo, maximo) {
  const n = parseInt(texto, 10);
  return Number.isFinite(n) && n >= minimo && n <= maximo ? n : null;
}

function pintarImagenServicio() {
  pintarImagen($("#item-preview"), imagenServicio);
  $("#item-preview").textContent = imagenServicio ? "" : "Imagen";
  $("#item-remove").hidden = !imagenServicio;
}

function abrirFormularioServicio(id = null, producto = {}) {
  editandoId = id;
  $("#pr-emoji").value = producto.emoji || "";
  $("#pr-nombre").value = producto.nombre || "";
  $("#pr-precio").value = producto.precio || "";
  $("#pr-descripcion").value = producto.descripcion || "";
  $("#pr-categoria").value = producto.categoria || "";
  $("#pr-duracion").value = producto.duracion || "";
  $("#pr-destacado").checked = Boolean(producto.destacado);
  $("#pr-oculto").checked = Boolean(producto.oculto);
  $("#pr-anio").value = producto.anio || "";
  $("#pr-km").value = producto.kilometraje ?? "";
  $("#pr-combustible").value = producto.combustible || "";
  $("#pr-transmision").value = producto.transmision || "";
  // La ficha del vehículo aparece con el diseño "Venta de vehículos", o si el servicio ya tiene datos de ficha
  $("#pr-vehiculo").hidden = perfil?.diseno !== "vehiculos" && !fichaVehiculo(producto).length;
  imagenServicio = producto.imagen || "";
  pintarImagenServicio();
  $("#product-form-title").textContent = id ? "Editar servicio" : "Nuevo servicio";
  $("#product-submit").textContent = id ? "Guardar cambios" : "Agregar servicio";
  irAPasoServicio(1);

  $("#product-form").hidden = false;
  $("#product-new").hidden = true;
  mostrarVista("servicios");
  $("#pr-nombre").focus({ preventScroll: true });
}

function cerrarFormularioServicio() {
  editandoId = null;
  imagenServicio = "";
  $("#product-form").reset();
  $("#product-form").hidden = true;
  $("#product-new").hidden = false;
}

// ---------- Precio en pesos chilenos ----------
// "5000 la hora" → "$5.000 la hora", "Desde 24000" → "Desde $24.000".
// Solo toca números de 3 o más cifras (o que ya tengan $), así "2 horas" queda igual.
function formatearPesos(texto) {
  return texto.replace(/(\$\s*)?(\d[\d.]*)/g, (todo, signo, numero) => {
    const cifras = numero.replace(/\./g, "");
    if (!signo && cifras.length < 3) return todo;
    return "$" + Number(cifras).toLocaleString("es-CL");
  });
}

$("#pr-precio").addEventListener("input", () => {
  const campo = $("#pr-precio");
  // Recordamos cuántas letras/cifras "reales" hay antes del cursor para dejarlo en el mismo lugar
  const antes = campo.value.slice(0, campo.selectionStart).replace(/[$.\s]/g, "").length;
  const nuevo = formatearPesos(campo.value);
  if (nuevo === campo.value) return;
  campo.value = nuevo;
  let posicion = 0;
  for (let contadas = 0; posicion < nuevo.length && contadas < antes; posicion++) {
    if (!/[$.\s]/.test(nuevo[posicion])) contadas++;
  }
  campo.setSelectionRange(posicion, posicion);
});

$("#product-new").addEventListener("click", () => abrirFormularioServicio());
$("#product-cancel").addEventListener("click", cerrarFormularioServicio);
alElegirImagen($("#pr-imagen"), TAMANOS.servicio, (url) => { imagenServicio = url; pintarImagenServicio(); });
$("#item-remove").addEventListener("click", () => { imagenServicio = ""; pintarImagenServicio(); });

$("#product-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const boton = $("#product-submit");
  const datos = {
    emoji: $("#pr-emoji").value.trim(),
    nombre: $("#pr-nombre").value.trim(),
    precio: $("#pr-precio").value.trim(),
    descripcion: $("#pr-descripcion").value.trim(),
    categoria: $("#pr-categoria").value.trim(),
    duracion: $("#pr-duracion").value.trim(),
    destacado: $("#pr-destacado").checked,
    oculto: $("#pr-oculto").checked,
    imagen: imagenServicio,
    ejemplo: false, // al guardarlo deja de ser un servicio de ejemplo
    // Ficha del vehículo (vacía si no se usa)
    anio: entero($("#pr-anio").value, 1900, 2100),
    kilometraje: entero($("#pr-km").value, 0, 2000000),
    combustible: $("#pr-combustible").value,
    transmision: $("#pr-transmision").value
  };

  boton.disabled = true;
  try {
    if (editandoId) {
      await updateDoc(doc(productosRef(), editandoId), datos);
    } else {
      await addDoc(productosRef(), { ...datos, creado: serverTimestamp() });
    }
    cerrarFormularioServicio();
  } catch (error) {
    console.error(error);
    mostrarMensaje($("#product-message"), "No se pudo guardar. Inténtalo de nuevo.");
  } finally {
    boton.disabled = false;
  }
});

async function eliminarProducto(id, nombre) {
  if (!confirm(`¿Eliminar "${nombre}"?`)) return;
  await deleteDoc(doc(productosRef(), id));
  if (editandoId === id) cerrarFormularioServicio();
}

// ---------- Galería de trabajos ----------
// Cada foto es un documento aparte (perfiles/{uid}/galeria) para no llenar el perfil, que tiene límite de 1 MB.

const MAX_FOTOS = 12;
let fotosGaleria = 0;

function galeriaRef() {
  return collection(db, "perfiles", usuario.uid, "galeria");
}

function escucharGaleria() {
  $("#gallery-card").hidden = false;
  let primeraVez = true;
  onSnapshot(query(galeriaRef(), orderBy("creado")), (snap) => {
    if (!primeraVez) refrescarVistaPreviaLuego();
    primeraVez = false;
    fotosGaleria = snap.size;
    pintarProximosPasos();
    const grilla = $("#gallery-grid");
    grilla.innerHTML = "";
    snap.docs.forEach((documento) => {
      const foto = document.createElement("div");
      foto.className = "gallery-item";
      pintarImagen(foto, documento.data().imagen);
      const quitar = Object.assign(document.createElement("button"), { type: "button", className: "gallery-remove", textContent: "✕" });
      quitar.setAttribute("aria-label", "Quitar esta foto");
      quitar.addEventListener("click", async () => {
        if (confirm("¿Quitar esta foto de tu página?")) await deleteDoc(documento.ref);
      });
      foto.append(quitar);
      grilla.append(foto);
    });
    $("#gallery-add").hidden = fotosGaleria >= MAX_FOTOS;
  }, (error) => {
    console.error(error);
    mostrarMensaje($("#gallery-message"), "No pudimos cargar tu galería. Revisa que las reglas de Firestore estén publicadas.");
  });
}

$("#g-imagenes").addEventListener("change", async () => {
  const input = $("#g-imagenes");
  const archivos = [...input.files].slice(0, MAX_FOTOS - fotosGaleria);
  input.value = "";
  const mensaje = $("#gallery-message");
  mostrarMensaje(mensaje, archivos.length ? "Subiendo fotos…" : "");
  try {
    for (const archivo of archivos) {
      const imagen = await comprimirImagen(archivo, TAMANOS.servicio);
      await addDoc(galeriaRef(), { imagen, creado: serverTimestamp() });
    }
    mostrarMensaje(mensaje, archivos.length ? "Fotos agregadas." : "", true);
  } catch (error) {
    console.error(error);
    mostrarMensaje(mensaje, "No pudimos subir una de las fotos. Prueba con otra en JPG o PNG.");
  }
});

// ---------- Agenda ----------

// Cada reserva tiene el mismo id que su hora ocupada: "2026-10-15_14-30"
const NOMBRES_MODALIDAD = { presencial: "🤝 Presencial", videollamada: "💻 Videollamada", llamada: "📞 Llamada" };

function escucharReservas() {
  const reservasRef = collection(db, "perfiles", usuario.uid, "reservas");
  // El id ya está en orden cronológico, así que basta con ordenar por id (sin índices extra)
  registrarDispositivo(); // renueva el token de notificaciones de este dispositivo
  let primeraLectura = true; // las reservas que ya existían no se avisan
  onSnapshot(reservasRef, (snap) => {
    if (!primeraLectura) {
      snap.docChanges().filter((c) => c.type === "added").forEach((c) => avisarReserva(c.doc.data()));
    }
    primeraLectura = false;
    const lista = $("#booking-list");
    lista.innerHTML = "";
    const hoy = new Date().toLocaleDateString("en-CA"); // AAAA-MM-DD
    const proximas = snap.docs.filter((d) => d.data().fecha >= hoy).sort((a, b) => a.id.localeCompare(b.id));
    if (proximas.length === 0) {
      lista.innerHTML = '<li class="panel-hint">No tienes reservas próximas.</li>';
      return;
    }
    proximas.forEach((documento) => {
      const r = documento.data();
      const fecha = new Date(`${r.fecha}T00:00`).toLocaleDateString("es-CL", { weekday: "short", day: "numeric", month: "short" });
      const item = document.createElement("li");
      item.className = "product-row";
      item.innerHTML = '<span class="product-thumb booking-time"></span><div class="product-row-info"><strong></strong><small class="row-tags"></small></div><div class="product-row-actions"><button class="link-button danger" type="button">Cancelar</button></div>';
      item.querySelector(".booking-time").textContent = r.hora;
      item.querySelector("strong").textContent = `${fecha} · ${r.nombre}`;
      item.querySelector(".row-tags").textContent = [NOMBRES_MODALIDAD[r.modalidad], r.servicio, r.nota].filter(Boolean).join(" · ");
      item.querySelector("button").addEventListener("click", () => cancelarReserva(documento.id, r));
      lista.append(item);
    });
  });
}

async function cancelarReserva(id, reserva) {
  if (!confirm(`¿Cancelar la reserva de ${reserva.nombre} (${reserva.fecha} ${reserva.hora})? Recuerda avisarle por WhatsApp.`)) return;
  const batch = writeBatch(db);
  batch.delete(doc(db, "perfiles", usuario.uid, "reservas", id));
  batch.delete(doc(db, "perfiles", usuario.uid, "ocupados", id));
  await batch.commit();
}

// El enlace de videollamada solo tiene sentido si se ofrece videollamada
function mostrarCampoVideo() {
  $("#p-video-campo").hidden = !document.querySelector('#p-modalidades input[value="videollamada"]').checked;
}
document.querySelectorAll("#p-modalidades input").forEach((c) => c.addEventListener("change", mostrarCampoVideo));

// ---------- Avisos de reservas nuevas ----------
// Dos tipos de aviso:
// 1) Con el panel abierto: sonido + cuadro flotante (escucharReservas → avisarReserva).
// 2) En segundo plano (panel cerrado o celular bloqueado): notificación "push" que envía
//    la Cloud Function de la carpeta functions/ usando Firebase Cloud Messaging.
// Clave pública "Web Push" (Firebase → Configuración del proyecto → Cloud Messaging → Certificados web push)
const CLAVE_VAPID = "BCcGnEAj8PwYddZWSIrQy4HpIu5juTJpctTPmr8XXaaixwetcC2IuS2NiCRbMPzpAcBDiQ9x49nLAbScOYFXz2I";

const puedeNotificar = "Notification" in window && "serviceWorker" in navigator;
let pushActivo = false;
let reservasSinVer = 0;
const tituloOriginal = document.title;

function pintarEstadoAvisos() {
  const boton = $("#notif-activar");
  const estado = $("#notif-estado");
  if (!puedeNotificar) {
    boton.hidden = true;
    estado.textContent = "🔔 Este navegador no permite notificaciones. Te avisaremos aquí con un sonido mientras tengas el panel abierto.";
  } else if (Notification.permission === "granted") {
    boton.hidden = true;
    estado.textContent = pushActivo
      ? "🔔 Notificaciones activadas en este dispositivo: te avisamos de cada reserva, aunque tengas el panel cerrado."
      : "🔔 Avisos activados mientras tengas el panel abierto.";
  } else if (Notification.permission === "denied") {
    boton.hidden = true;
    estado.textContent = "🔕 Bloqueaste los avisos en este navegador. Puedes permitirlos desde el candado junto a la dirección.";
  } else {
    boton.hidden = false;
    estado.textContent = "Activa los avisos para enterarte de cada reserva, aunque tengas el panel cerrado.";
  }
}
pintarEstadoAvisos();

// Registra este navegador/celular para recibir notificaciones push.
// Su "token" se guarda en perfiles/{uid}/dispositivos, de donde lo lee la Cloud Function.
async function registrarDispositivo() {
  if (!puedeNotificar || Notification.permission !== "granted" || !usuario || CLAVE_VAPID.startsWith("PEGA")) return;
  try {
    const { getMessaging, getToken, isSupported } = await import("https://www.gstatic.com/firebasejs/12.0.0/firebase-messaging.js");
    if (!(await isSupported())) return;
    const registro = await navigator.serviceWorker.register("/firebase-messaging-sw.js");
    const token = await getToken(getMessaging(app), { vapidKey: CLAVE_VAPID, serviceWorkerRegistration: registro });
    if (!token) return;
    await setDoc(doc(db, "perfiles", usuario.uid, "dispositivos", token), {
      token,
      navegador: navigator.userAgent.slice(0, 200),
      actualizado: serverTimestamp()
    });
    pushActivo = true;
  } catch (error) {
    console.error("No se pudo activar las notificaciones push", error);
  }
  pintarEstadoAvisos();
}

$("#notif-activar").addEventListener("click", async () => {
  await Notification.requestPermission();
  await registrarDispositivo();
  pintarEstadoAvisos();
});

// Un "ding" corto hecho con el navegador (sin archivos de audio)
function sonarAviso() {
  try {
    const audio = new AudioContext();
    [880, 1320].forEach((frecuencia, i) => {
      const nota = audio.createOscillator();
      const volumen = audio.createGain();
      nota.frequency.value = frecuencia;
      volumen.gain.setValueAtTime(0.2, audio.currentTime + i * 0.15);
      volumen.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + i * 0.15 + 0.4);
      nota.connect(volumen).connect(audio.destination);
      nota.start(audio.currentTime + i * 0.15);
      nota.stop(audio.currentTime + i * 0.15 + 0.4);
    });
  } catch { /* algunos navegadores no dejan sonar sin un clic previo */ }
}

function avisarReserva(r) {
  const fecha = new Date(`${r.fecha}T00:00`).toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long" });
  const texto = `${r.nombre} reservó el ${fecha} a las ${r.hora}${r.modalidad ? ` · ${NOMBRES_MODALIDAD[r.modalidad]}` : ""}`;

  // Aviso dentro del panel
  const toast = $("#toast");
  toast.innerHTML = "<strong>📅 ¡Nueva reserva!</strong><span></span>";
  toast.querySelector("span").textContent = texto;
  toast.hidden = false;
  clearTimeout(toast.espera);
  toast.espera = setTimeout(() => { toast.hidden = true; }, 8000);
  sonarAviso();

  // Si estás en otra pestaña: aviso del sistema y contador en el título
  if (document.hidden) {
    reservasSinVer++;
    document.title = `(${reservasSinVer}) ${tituloOriginal}`;
    // Si el push está activo, la notificación ya la manda la Cloud Function (así no llega repetida)
    if (!pushActivo && puedeNotificar && Notification.permission === "granted") {
      const aviso = new Notification("📅 ¡Nueva reserva!", { body: texto, icon: "apple-touch-icon.png" });
      aviso.onclick = () => { window.focus(); mostrarVista("agenda"); aviso.close(); };
    }
  }
}

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) { reservasSinVer = 0; document.title = tituloOriginal; }
});
