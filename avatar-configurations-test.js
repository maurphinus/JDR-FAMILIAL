// Selection des avatars pilotee par le catalogue.
const avatarHands = new Map();
let avatarCatalogue = [];

function avatarNorm(n) {
    return String(n ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

function avatarItem(n) {
    const name = avatarNorm(n);

    if (name.includes('pretee temporairement')) return null;

    const aliases = {
        'arc court gobelin': 'arc-court',
        'couteau nain (dague)': 'dague',
        'baton de soin': 'baton-magique',
        'epee de ben (pret temporaire, tenue en main)': 'epee'
    };

    const alias = aliases[name];

    return avatarCatalogue.find(o =>
        o.id === alias ||
        avatarNorm(o.label) === name ||
        avatarNorm(o.id) === name
    ) || null;
}


function avatarHealth(pv, pvMax) {
    if (!Number.isFinite(pv) ||
        !Number.isFinite(pvMax) || pvMax <= 0) {
        return {
            niveau: 'normal',
            couleur: '#888888',
            label: 'Santé inconnue'
        };
    }

    const ratio = Math.max(0, Math.min(1, pv / pvMax));

    if (ratio > 0.75)
        return {niveau:'normal', couleur:'#22c55e', label:'Normal'};

    if (ratio > 0.50)
        return {niveau:'blesse', couleur:'#eab308', label:'Blessé'};

    if (ratio > 0.25)
        return {niveau:'tres-blesse', couleur:'#f97316', label:'Très blessé'};

    return {niveau:'tres-blesse', couleur:'#dc2626', label:'Critique'};
}

function avatarHealthImage(entry, niveau) {
    const niveaux = niveau === 'tres-blesse'
        ? ['tres-blesse', 'blesse']
        : niveau === 'blesse' ? ['blesse'] : [];

    for (const n of niveaux) {
        const v = entry.variantes?.[n];
        const attendu = entry.path.replace('/normal/', '/' + n + '/');

        if (v?.path === attendu &&
            /^[a-f0-9]{64}$/.test(v.source_sha256 || '')) {
            return {path:v.path, niveau:n};
        }
    }

    return {path:entry.path, niveau:'normal'};
}


const avatarTestPV = new Map();

function avatarHealthTest(panel) {
    const id = panel.dataset.avatarId;
    const p = window.avatarPeople?.[id];

    if (!p || panel.querySelector('[data-health-test]')) return;

    const bloc = document.createElement('div');
    bloc.dataset.healthTest = '';
    bloc.style.cssText =
        'padding:10px;border:1px dashed #b38c51;border-radius:8px;margin:12px 0';

    const label = document.createElement('label');
    const valeur = document.createElement('span');

    valeur.textContent = 'Simulation PV : ' + p.pv + '/' + p.pvMax;

    const curseur = document.createElement('input');
    curseur.type = 'range';
    curseur.min = '0';
    curseur.max = String(p.pvMax);
    curseur.step = '1';
    curseur.value = String(avatarTestPV.get(id) ?? p.pv);
    curseur.style.width = '100%';

    label.append(valeur, curseur);
    bloc.append(label);
    panel.append(bloc);

    curseur.oninput = () => {
        avatarTestPV.set(id, Number(curseur.value));
        valeur.textContent =
            'Simulation PV : ' + curseur.value + '/' + p.pvMax;
        updateAvatar(panel);
    };
}
function avatarSection(p) {
    return '<div data-avatar-id="' + safe(p.id) + '">' +
        '<img data-avatar-preview src="./portrait-' +
        safe(p.id) + '.jpg" alt="Avatar" ' +
        'style="display:block;width:100%;max-width:310px;' +
        'max-height:460px;object-fit:contain;' +
        'border-radius:12px;margin:auto">' +
        '<p data-avatar-message class="muted" role="status"></p>' +
        '</div>';
}

function updateAvatar(panel) {
    const id = panel.dataset.avatarId;
    const parent = panel.closest('[data-equip-panel]');
    if (!parent) return;

    const selected = [...parent.querySelectorAll(
        '[data-equip-name]:checked'
    )].map(b => b.dataset.equipName)
      .filter(n => equipMeta(n)?.slot === 'mains');

    const objects = selected.map(avatarItem);
    const known = objects.every(Boolean);
    const ids = known ? objects.map(o => o.id) : [];
    const total = known
        ? objects.reduce((s, o) => s + o.hands, 0)
        : 0;

    const manifest = window.avatarManifest?.[id] || {};

    const valid = e =>
        e?.status === 'validated' &&
        /^images\/avatars\/[a-z0-9/_-]+\.png$/.test(e.path);

    let entry = null;

    if (known && total <= 2) {
        const twoHanded = objects.find(o => o.hands === 2);

        if (twoHanded && objects.length === 1) {
            const oid = twoHanded.id;
            const config = oid.endsWith('-2m')
                ? oid : oid + '-2m';

            entry = manifest[config];
            avatarHands.set(id, [oid, oid]);

        } else if (!twoHanded) {
            const prev = avatarHands.get(id) || [null, null];

            const hands = prev.map((x, i) =>
                x && ids.includes(x) && prev.indexOf(x) === i
                    ? x : null
            );

            for (const x of ids) {
                if (!hands.includes(x)) {
                    const i = hands.indexOf(null);
                    if (i >= 0) hands[i] = x;
                }
            }

            const config =
                (hands[0] || 'libre') + '-D__' +
                (hands[1] || 'libre') + '-G';

            const reverse =
                (hands[1] || 'libre') + '-D__' +
                (hands[0] || 'libre') + '-G';

            entry = manifest[config];

            if (!valid(entry) && valid(manifest[reverse])) {
                entry = manifest[reverse];
                hands.reverse();
            }

            avatarHands.set(id, hands);
        }
    }

    const master = manifest['libre-D__libre-G'];
    const img = panel.querySelector('[data-avatar-preview]');


    const p = window.avatarPeople?.[id];
    const health = avatarHealth(avatarTestPV.get(id) ?? p?.pv, p?.pvMax);

    const messages = [];

    let image = null;

    if (valid(entry)) {
        image = avatarHealthImage(entry, health.niveau);

        if (image.niveau !== health.niveau) {
            messages.push('Variante de santé à produire.');
        }

    } else if (valid(master)) {
        image = {path:master.path, niveau:'normal'};

        if (selected.length) {
            messages.push('Avatar de cette combinaison à produire.');
        }
    }

    const src = image
        ? './' + image.path
        : './portrait-' + id + '.jpg';

    if (img.getAttribute('src') !== src) {
        img.src = src;
    }

    img.style.boxShadow =
        '0 0 5px 2px ' + health.couleur +
        ', 0 0 18px 4px ' + health.couleur;

    img.dataset.health = health.niveau;
    img.dataset.healthImage = image?.niveau || 'portrait';
    img.alt = 'Avatar : ' + health.label;

    panel.querySelector('[data-avatar-message]').textContent =
        health.label +
        (messages.length ? ' · ' + messages.join(' ') : '');

    avatarHealthTest(panel);
}

window.avatarPeople = {};
window.avatarManifest = {};

Promise.all([
    fetch('./images/avatars/manifest.json', {cache:'no-store'})
        .then(r => r.ok ? r.json() : {})
        .catch(() => ({})),

    fetch('./images/objets/catalogue.json', {cache:'no-store'})
        .then(r => r.ok ? r.json() : {})
        .catch(() => ({}))
]).then(([manifest, catalogue]) => {
    window.avatarManifest = manifest;
    avatarCatalogue = catalogue.objects || [];

    document.querySelectorAll('[data-avatar-id]')
        .forEach(updateAvatar);
});
