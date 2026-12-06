/* =====================================================
   MÚSICA
   ===================================================== */
(function () {
    const musica = document.getElementById('musica');
    document.addEventListener('click', () => {
        musica.play().catch(() => { /* el navegador puede bloquearla; no es un error grave */ });
    });
})();

/* =====================================================
   INVITADO PERSONALIZADO POR URL
   Ejemplo: .../InvitacionBoda/?nombre=Juan&apellido=Perez
   - Si la URL no trae un nombre válido, la invitación se ve normal.
   ===================================================== */
function cleanName(value) {
    return (value || '')
        .replace(/[^\p{L}\s'’-]/gu, ' ')              // solo letras, espacios, ' y -
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 30)
        .replace(/(^|[\s'’-])(\p{L})/gu, (m, sep, letter) => sep + letter.toUpperCase());
}

function readGuestFromUrl() {
    try {
        const params = new URLSearchParams(window.location.search);
        const values = {};
        params.forEach((v, k) => { values[k.trim().toLowerCase()] = v; });

        const nombre = cleanName(values.nombre);
        const apellido = cleanName(values.apellido);

        if (!nombre) return null; // sin nombre válido: invitación normal
        return { nombre, apellido };
    } catch (e) {
        return null;
    }
}

function applyGuestGreeting(guest) {
    if (!guest) return;
    const p = document.getElementById('mensajeBienvenida');
    if (!p) return;

    const label = document.createElement('span');
    label.className = 'guest-label';
    label.textContent = 'Invitación para';

    const name = document.createElement('span');
    name.className = 'guest-name';
    name.textContent = [guest.nombre, guest.apellido].filter(Boolean).join(' ');

    p.replaceChildren(
        label,
        name,
        'Con la bendición de Dios,',
        document.createElement('br'),
        '¡le invitamos a nuestra boda!'
    );
}

const guest = readGuestFromUrl();
applyGuestGreeting(guest);

/* =====================================================
   NAVEGACIÓN Y ANIMACIÓN DE PÁGINAS
   ===================================================== */
let current = 0;
let turning = false;

const app = document.getElementById('app');
const screens = [...document.querySelectorAll('.screen')];
const dots = document.getElementById('dots');

function setActive(target) {
    screens.forEach(s => s.classList.toggle('active', s === target));
}

function updateDots() {
    document.querySelectorAll('.dot').forEach((d, i) => d.classList.toggle('on', i === current));
}

// Copia de una página para que gire como hoja de libro
function makeFace(src) {
    const face = src.cloneNode(true);
    face.removeAttribute('id');
    face.classList.add('active');

    // Los ids de los degradados de los anillos se renombran para no chocar con los originales
    face.querySelectorAll('svg [id]').forEach(el => {
        const old = el.id, nid = old + '-c', ref = 'url(#' + old + ')';
        el.id = nid;
        face.querySelectorAll('svg [fill], svg [stroke]').forEach(r => {
            if (r.getAttribute('fill') === ref) r.setAttribute('fill', 'url(#' + nid + ')');
            if (r.getAttribute('stroke') === ref) r.setAttribute('stroke', 'url(#' + nid + ')');
        });
    });
    face.querySelectorAll('[id]').forEach(el => { if (!el.closest('svg')) el.removeAttribute('id'); });

    const env = face.querySelector('.envelope');
    if (env) env.style.animation = 'none';

    // Conserva lo que la persona ya escribió o eligió en el formulario
    const srcFields = src.querySelectorAll('input, select');
    face.querySelectorAll('input, select').forEach((f, i) => { f.value = srcFields[i].value; });

    return face;
}

function go(n) {
    n = Math.max(0, Math.min(screens.length - 1, n));
    if (n === current || turning) return;

    // No se puede retroceder desde la confirmación hasta haber confirmado
    if (current === FORM_INDEX && n < current && !confirmed) {
        setStatus('Primero confirme su asistencia para poder regresar.');
        return;
    }

    const dir = n > current ? 'next' : 'prev';
    const from = screens[current];
    const to = screens[n];

    const leaf = document.createElement('div');
    leaf.className = 'leaf ' + dir;
    const shade = document.createElement('div');
    shade.className = 'shade';
    // Al avanzar gira la página actual; al retroceder, gira la página anterior de vuelta
    leaf.append(makeFace(dir === 'next' ? from : to), shade);

    turning = true;
    app.classList.add('turning');
    window.scrollTo(0, 0);

    if (dir === 'next') setActive(to);

    const envOrig = screens[0].querySelector('.envelope');
    if (envOrig) envOrig.style.animation = 'none';

    app.appendChild(leaf);

    current = n;
    updateDots();

    leaf.addEventListener('animationend', function (e) {
        if (e.target !== leaf) return;
        setActive(to);
        leaf.remove();
        app.classList.remove('turning');
        turning = false;
    });
}

function next() { go(current + 1); }
function prev() { go(current - 1); }

function openInvite() {
    if (turning) return;
    const env = document.querySelector('#s0 .envelope');
    env.style.animation = 'lift .35s ease forwards';
    setTimeout(() => go(1), 300);
}

screens.forEach((_, i) => {
    const d = document.createElement('span');
    d.className = 'dot' + (i === 0 ? ' on' : '');
    d.onclick = () => go(i);
    dots.appendChild(d);
});

/* =====================================================
   CONFIRMACIÓN DE ASISTENCIA
   ===================================================== */
const WHATSAPP_NUMBER = '50576362223';

// API de invitados (Render)
const API_URL = 'https://api-invitados-uycc.onrender.com/InsertarInvitado';

// Render (plan gratis) "duerme" la API y la primera llamada puede tardar ~30-60 s.
const API_TIMEOUT_MS = 60000;

// true  = si la API falla, NO se abre WhatsApp y se muestra el error.
// false = si la API falla, igual se abre WhatsApp para que la persona pueda confirmar.
const REQUIRE_API_SUCCESS = false;

const rsvpBtn = document.getElementById('rsvpBtn');
const rsvpStatus = document.getElementById('rsvpStatus');

function setStatus(text) {
    rsvpStatus.textContent = text || '';
}

/* ---- Una sola confirmación por invitado ---- */
const FORM_INDEX = screens.indexOf(document.getElementById('s5'));
const rsvpPrev = document.getElementById('rsvpPrev');
let confirmed = false;

// Cada invitado (según el nombre de la URL) tiene su propio registro en el navegador,
// así dos personas pueden confirmar desde el mismo celular con enlaces distintos.
const guestSlug = guest
    ? '_' + (guest.nombre + ' ' + guest.apellido)
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase().trim().replace(/\s+/g, '-')
    : '';
const CONFIRMED_KEY = 'boda_julio_ester_confirmado' + guestSlug;

function getStoredConfirmation() {
    try { return JSON.parse(localStorage.getItem(CONFIRMED_KEY)); }
    catch (e) { return null; }
}

function markConfirmed(data) {
    confirmed = true;
    try {
        localStorage.setItem(CONFIRMED_KEY, JSON.stringify({
            nombre: data.nombre,
            apellido: data.apellido,
            parentesco: data.parentesco,
            tipoRegalo: data.tipoRegalo,
            enviarWhatsapp: data.enviarWhatsapp ? 'SI' : 'NO',
            fecha: data.fechaConfirmacion
        }));
    } catch (e) { /* si el navegador no permite guardar, queda bloqueado solo en esta sesión */ }
}

// Bloquea el formulario y habilita el botón "Anterior"
function lockForm(message) {
    document.querySelectorAll('#s5 input, #s5 select').forEach(el => { el.disabled = true; });
    rsvpBtn.disabled = true;
    rsvpBtn.textContent = 'Invitación confirmada';
    rsvpPrev.disabled = false;
    setStatus(message || 'Ya has confirmado tu asistencia. ¡Gracias!');
}

// Estado inicial al abrir la página
(function initConfirmationState() {
    const stored = getStoredConfirmation();
    if (stored) {
        confirmed = true;
        document.getElementById('guestName').value = stored.nombre || '';
        document.getElementById('guestLastName').value = stored.apellido || '';
        document.getElementById('guestRelation').value = stored.parentesco || '';
        document.getElementById('guestGift').value = stored.tipoRegalo ?? '';
        document.getElementById('guestWhatsapp').value = stored.enviarWhatsapp || 'NO';
        lockForm();
    } else {
        rsvpPrev.disabled = true; // no puede retroceder sin confirmar
        // Si la URL trajo el nombre, se rellena el formulario (la persona aún puede corregirlo)
        if (guest) {
            document.getElementById('guestName').value = guest.nombre;
            document.getElementById('guestLastName').value = guest.apellido;
        }
    }
})();

// Lee y limpia los datos del formulario
function getRsvpData() {
    const relationSel = document.getElementById('guestRelation');
    const giftSel = document.getElementById('guestGift');

    return {
        nombre: document.getElementById('guestName').value.trim(),
        apellido: document.getElementById('guestLastName').value.trim(),
        parentesco: relationSel.value,                          // FAMILIAR | AMIGO | HERMANO IGLESIA
        parentescoTexto: relationSel.selectedOptions[0]?.text || '',
        tipoRegalo: giftSel.value,                              // "0" = físico | "1" = monetario
        tipoRegaloTexto: giftSel.selectedOptions[0]?.text || '',
        enviarWhatsapp: document.getElementById('guestWhatsapp').value === 'SI',
        pases: 1,
        fechaEvento: '2026-12-26',
        fechaConfirmacion: new Date().toISOString()
    };
}

function validateRsvp(data) {
    if (!data.nombre) return 'Por favor, escriba el nombre de la persona invitada.';
    if (!data.apellido) return 'Por favor, escriba el apellido de la persona invitada.';
    if (!data.parentesco) return 'Por favor, seleccione su parentesco.';
    if (data.tipoRegalo === '') return 'Por favor, seleccione el tipo de regalo.';
    return null; // todo correcto
}

// Guarda la confirmación en la API. Lanza un Error si algo falla.
async function saveConfirmation(data) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), API_TIMEOUT_MS);

    try {
        const res = await fetch(API_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                nombre: data.nombre,
                apellido: data.apellido,
                parentesco: data.parentesco,
                tipo_regalo: Number(data.tipoRegalo) // 0 = físico, 1 = monetario
            }),
            signal: controller.signal
        });

        // La API responde texto plano (no JSON)
        const text = await res.text();
        if (!res.ok) throw new Error(text || 'No se pudo guardar la confirmación.');
        return text;
    } catch (err) {
        if (err.name === 'AbortError') {
            throw new Error('El servidor tardó demasiado en responder. Intente de nuevo.');
        }
        throw err;
    } finally {
        clearTimeout(timer);
    }
}

function buildWhatsAppMessage(data) {
    return `Hola, ¡claro que sí estaré en esta honorable celebración! Confirmo mi asistencia: ${data.nombre} ${data.apellido}`;
}

async function rsvp() {
    if (confirmed) {
        lockForm();
        return;
    }

    setStatus('');
    const data = getRsvpData();

    const error = validateRsvp(data);
    if (error) {
        alert(error);
        return;
    }

    rsvpBtn.disabled = true;
    setStatus('Guardando su confirmación… puede tardar unos segundos.');

    // Se abre la ventana ahora (con el toque del usuario) para que el
    // navegador del celular no bloquee WhatsApp después de esperar la API.
    const waWindow = data.enviarWhatsapp ? window.open('about:blank', '_blank') : null;
    if (waWindow) {
        waWindow.document.write('<p style="font-family:sans-serif;padding:24px">Guardando su confirmación…</p>');
    }

    try {
        await saveConfirmation(data);
        markConfirmed(data); // solo se marca como confirmado si la API lo guardó
        setStatus('¡Confirmación guardada!');
    } catch (err) {
        console.error(err);
        // Si no va a WhatsApp, la API es la única vía: si falla, se debe reintentar
        if (REQUIRE_API_SUCCESS || !data.enviarWhatsapp) {
            if (waWindow) waWindow.close();
            setStatus(err.message || 'Ocurrió un error al guardar su confirmación. Intente de nuevo.');
            rsvpBtn.disabled = false;
            return;
        }
        setStatus('No pudimos guardar su confirmación en línea, pero puede enviarla por WhatsApp.');
    }

    if (data.enviarWhatsapp) {
        const url = 'https://wa.me/' + WHATSAPP_NUMBER + '?text=' + encodeURIComponent(buildWhatsAppMessage(data));
        if (waWindow) waWindow.location.href = url;
        else window.location.href = url;
    }

    if (confirmed) lockForm('¡Confirmación enviada! Gracias por acompañarnos.');
    else rsvpBtn.disabled = false;
}

/* =====================================================
   CUENTA REGRESIVA
   ===================================================== */
function countdown() {
    const target = new Date('2026-12-26T16:30:00-06:00').getTime();
    const now = Date.now();
    const diff = Math.max(0, target - now);

    document.getElementById('days').textContent = Math.floor(diff / 86400000);
    document.getElementById('hours').textContent = Math.floor((diff % 86400000) / 3600000);
    document.getElementById('mins').textContent = Math.floor((diff % 3600000) / 60000);
    document.getElementById('secs').textContent = Math.floor((diff % 60000) / 1000);
}

countdown();
setInterval(countdown, 1000);
