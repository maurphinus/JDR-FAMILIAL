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

    img.src = valid(entry)
        ? './' + entry.path
        : valid(master)
            ? './' + master.path
            : './portrait-' + id + '.jpg';

    panel.querySelector('[data-avatar-message]').textContent =
        valid(entry) ? '' :
        selected.length ? 'Avatar de cette combinaison à produire.' : '';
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
