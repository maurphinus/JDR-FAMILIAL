// Selection des avatars pilotee par le catalogue.
const avatarHands = new Map();
let avatarCatalogue = [];
// Mode de diagnostic opt-in : aucun changement de PV, d'inventaire ou de stockage.
const avatarPreviewMode = new URLSearchParams(location.search).get('test-avatar') === '1';
if (avatarPreviewMode) document.body.classList.add('avatar-preview-mode');

function avatarValid(e) {
    return e?.status === 'validated' &&
        /^images\/avatars\/[a-z0-9/_-]+\.png$/.test(e.path);
}

function avatarObjectLabel(id) {
    return avatarCatalogue.find(o => o.id === id)?.label ||
        (id === 'libre' ? 'Main libre' : id.replace(/-/g, ' '));
}

function avatarConfigLabel(key, grouped) {
    const hands = /^([a-z0-9-]+)-D__([a-z0-9-]+)-G$/.exec(key);
    if (!hands) {
        const label = avatarCatalogue.find(o => o.id === key)?.label ||
            avatarObjectLabel(key.replace(/-2m$/, ''));
        return label + (key.endsWith('-2m') && !label.toLowerCase().includes('deux mains') ? ' (deux mains)' : '');
    }
    if (hands[1] === 'libre' && hands[2] === 'libre') return 'Mains libres';
    if (grouped) return hands.slice(1).filter(id => id !== 'libre')
        .map(avatarObjectLabel).join(' + ');
    return 'D : ' + avatarObjectLabel(hands[1]) + ' · G : ' + avatarObjectLabel(hands[2]);
}

function avatarVisualChoices(manifest) {
    const unique = new Map();
    for (const [key, entry] of Object.entries(manifest)) {
        if (!avatarValid(entry)) continue;
        const canon = entry.configuration_visuelle;
        const grouped = canon && avatarValid(manifest[canon]) &&
            manifest[canon].path === entry.path;
        if (!unique.has(entry.path) || grouped && key === canon) {
            unique.set(entry.path, {
                key: grouped ? canon : key,
                label: avatarConfigLabel(grouped ? canon : key, !!grouped)
            });
        }
    }
    return [...unique.values()].sort((a,b) =>
        Number(b.key === 'libre-D__libre-G') - Number(a.key === 'libre-D__libre-G') ||
        a.label.localeCompare(b.label, 'fr'));
}

function avatarTestSelection(panel, manifest) {
    if (!avatarPreviewMode) return null;
    const select = panel.querySelector('[data-avatar-test-config]');
    const range = panel.querySelector('[data-avatar-test-pv]');
    if (!select || !range) return null;
    const choices = avatarVisualChoices(manifest);
    const signature = JSON.stringify(choices);
    if (select.dataset.options !== signature) {
        const previous = select.value;
        select.replaceChildren(...choices.map(choice => {
            const option = document.createElement('option');
            option.value = choice.key;
            option.textContent = choice.label;
            return option;
        }));
        if (choices.some(choice => choice.key === previous)) select.value = previous;
        select.dataset.options = signature;
    }
    select.disabled = !choices.length;
    return {entry: manifest[select.value], pv: Number(range.value)};
}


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

function avatarSection(p) {
    const testPanel = avatarPreviewMode ?
        '<section class="avatar-test-panel" aria-label="Test des avatars">' +
        '<strong>Mode test avatar</strong>' +
        '<p class="muted">Aperçu uniquement : inventaire et PV réels inchangés.</p>' +
        '<label>Configuration publiée<select data-avatar-test-config disabled></select></label>' +
        '<label>Vie simulée <output data-avatar-test-value>100 %</output>' +
        '<input type="range" min="0" max="100" step="1" value="100" data-avatar-test-pv></label>' +
        '<a href="?perso=' + encodeURIComponent(p.id) + '">Quitter le mode test</a></section>' : '';
    return '<div data-avatar-id="' + safe(p.id) + '">' +
        '<img data-avatar-preview src="./portrait-' +
        safe(p.id) + '.jpg" alt="Avatar" ' +
        'style="display:block;width:100%;max-width:310px;' +
        'max-height:460px;object-fit:contain;' +
        'border-radius:12px;margin:auto">' +
        '<p data-avatar-message class="muted" role="status"></p>' +
        testPanel + '</div>';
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

    const test = avatarTestSelection(panel, manifest);
    const valid = avatarValid;
    let entry = test?.entry || null;

    if (!test && known && total <= 2) {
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
    const health = test ? avatarHealth(test.pv, 100) : avatarHealth(p?.pv, p?.pvMax);
    const testValue = test && panel.querySelector('[data-avatar-test-value]');
    if (testValue) testValue.textContent = test.pv + ' % · ' + health.label;

    const messages = [];

    let image = null;

    if (valid(entry)) {
        image = avatarHealthImage(entry, health.niveau);

        if (image.niveau !== health.niveau) {
            messages.push('Variante de santé à produire.');
        }

    } else if (valid(master)) {
        image = {path:master.path, niveau:'normal'};

        if (!test && selected.length) {
            messages.push('Avatar de cette combinaison à produire.');
        }
    }

    if (test && !valid(entry)) messages.push('Aucune configuration publiée.');

    const src = image
        ? './' + image.path
        : './portrait-' + id + '.jpg';

    if (img.getAttribute('src') !== src) {
        img.src = src;
    }

    // Les campagnes Renaissance publient des PNG avec transparence validee.
    // drop-shadow suit leur canal alpha plutot que le cadre de l'image.
    const displayedEntry = valid(entry) ? entry : valid(master) ? master : null;
    const transparent = !!(image && displayedEntry?.campagne);
    img.style.boxShadow = 'none';
    img.style.filter = transparent
        ? 'drop-shadow(0 0 3px ' + health.couleur + ') drop-shadow(0 0 8px ' + health.couleur + ')'
        : 'none';

    img.dataset.health = health.niveau;
    img.dataset.healthImage = image?.niveau || 'portrait';
    img.alt = 'Avatar : ' + health.label;

    const message = panel.querySelector('[data-avatar-message]');
    message.style.color = health.couleur;
    message.textContent =
        health.label +
        (messages.length ? ' · ' + messages.join(' ') : '');
}

if (avatarPreviewMode) {
    const refreshTest = event => {
        if (!event.target.matches('[data-avatar-test-config], [data-avatar-test-pv]')) return;
        const panel = event.target.closest('[data-avatar-id]');
        if (panel) updateAvatar(panel);
    };
    document.addEventListener('input', refreshTest);
    document.addEventListener('change', refreshTest);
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
