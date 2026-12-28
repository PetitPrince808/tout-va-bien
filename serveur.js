// Tout va bien ! : le serveur du jeu. Il se lance avec « node serveur.js », sans rien installer.
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const C = require('./contenu.js'), qr = require('./qr.js');
const VITE = +(process.env.VITE || 1), PORT0 = +(process.env.PORT || 8080), RAC = __dirname;
const DUREE = { roles: 45, equipe: 10, regle: 14, motIndice: 25, motReponse: 30, dessin: 35, devine: 30, memo: 9, bombe: 60, compte: 90, chaine: 120, canapeVote: 20, canapeReponse: 30, resultat: 9, debat: 90, vote: 25, revote: 15, sondage: 15, decision: 7, trappe: 13, verdict: 9, rancune: 18, courrier: 10, sonnerie: 7, appel: 25, apresAppel: 30, repechage: 11, happening: 9, nomination: 25, finaleIntro: 9, finaleDebat: 120, finaleVote: 35, noir: 8, fin: 16, palmares: 40 };

const hasard = a => a[Math.floor(Math.random() * a.length)], melange = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1));[a[i], a[j]] = [a[j], a[i]] } return a };
const attends = ms => new Promise(r => setTimeout(r, ms / VITE)), id6 = () => crypto.randomBytes(6).toString('hex');
const simple = s => { s = String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/g, 'oe').trim().replace(/^(l'|l’|le |la |les |un |une |des |du |d'|d’)/, ''); return s.replace(/[^a-z0-9]/g, '') };
const lev = (a, b) => { let p = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++)q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] != b[j - 1])); p = q } return p[b.length] };
const pareil = (a, b) => { a = simple(a); b = simple(b); if (!a) return false; return a == b || a == b + 's' || a + 's' == b || (b.length >= 5 && lev(a, b) <= 1) || (b.length >= 9 && lev(a, b) <= 2) };

// ---------- état
const G = { joueurs: [], scene: null, cle: 0, fin: 0, pause: false, saut: false, epoque: 0, enJeu: false, tour: 0, tours: 0, audimat: 12, chutes: 0, duree: 0, partie: 0, dejaVu: { mot: [], dessin: [], question: [], canape: [] } };
const clients = new Set(); let tabletteLe = 0;
const J = id => G.joueurs.find(p => p.id == id), vivants = () => G.joueurs.filter(p => p.vivant), jouants = () => G.joueurs.filter(p => p.joue && !p.parti), acteurs = () => vivants().filter(p => p.camp == 'acteur'), candidats = () => vivants().filter(p => p.camp == 'candidat');
const carte = p => p && ({ id: p.id, nom: p.nom, photo: p.photo ? `/photo/${p.id}?${p.photoV}` : null, vivant: !!p.vivant, coul: p.coul });
const tabletteOk = () => [...clients].some(c => c.type == 'tablette');
const pioche = (k, liste, f = x => x) => { const vu = G.dejaVu[k]; let l = liste.filter(x => !vu.includes(f(x))); if (!l.length) { vu.length = 0; l = liste } const x = hasard(l); vu.push(f(x)); return x };
const voix = () => { try { return fs.readdirSync(path.join(RAC, 'voix')) } catch { return [] } };
const derniere = {}; const dit = (id, extra) => { const l = C.REPLIQUES[id] || []; let n = Math.floor(Math.random() * l.length); if (l.length > 1 && n == derniere[id]) n = (n + 1) % l.length; derniere[id] = n; const f = voix().find(v => new RegExp(`^${id}-${n + 1}\\.(mp3|wav|m4a)$`, 'i').test(v)); return { id, texte: l[n] || '', son: f ? '/voix/' + encodeURIComponent(f) : null, ...extra } };

// ---------- diffusion
const reste = () => G.fin ? Math.max(0, G.fin - Date.now()) : null;
const commun = () => ({ cle: G.cle, reste: reste(), pause: G.pause, enJeu: G.enJeu });
const vueTele = () => ({ ...commun(), scene: G.scene ? { type: G.scene.type, ...(G.scene.tele?.() || {}) } : vueSalon(), tour: G.tour, tours: G.tours, audimat: G.audimat, chutes: G.chutes, joueurs: G.joueurs.filter(p => !p.parti && (!G.enJeu || p.joue)).map(carte) });
const vueSalon = () => ({ type: 'salon', adresse: G.adresse, qr: G.qr, partie: G.partie, musique: musique() });
const musique = () => { try { const l = fs.readdirSync(path.join(RAC, 'musique')); const t = n => { const f = l.find(x => x.toLowerCase().startsWith(n) && /\.(mp3|wav|m4a|ogg)$/i.test(x)); return f ? '/musique/' + encodeURIComponent(f) : null }; return { generique: t('generique') || t('générique'), court: t('court'), suspense: t('suspense'), debat: t('debat') } } catch { return {} } };
const ATT = { ecran: 'attente', titre: 'Regarde la télé', texte: '' };
// Le chef est le premier téléphone connecté ; pendant une partie il ne change plus.
const chefId = () => { const l = G.joueurs.filter(p => !p.robot && !p.parti); if (G.enJeu && l.some(p => p.id == G.chef)) return G.chef; return G.chef = (l.find(p => [...clients].some(c => c.id == p.id)) || l[0])?.id };
const vueJoueur = p => {
  const chef = chefId() == p.id, base = { ...commun(), moi: { ...carte(p), joue: !!p.joue, chef }, carte: p.joue && G.enJeu && p.camp ? monContrat(p) : null };
  if (p.parti) return { ...base, ecran: { ecran: 'sorti' } };
  if (!G.scene) return { ...base, ecran: { ecran: 'salon', nb: G.joueurs.filter(q => !q.parti).length } };
  if (!p.joue) return { ...base, ecran: { ecran: 'attente', titre: 'Partie en cours', texte: 'Tu joues à la prochaine. En attendant, regarde la télé et moque-toi.' } };
  let e = G.scene.pour?.(p); if (!e && G.scene.tab && !tabletteOk() && G.scene.designe == p.id) { const t = G.scene.tab(); if (t) e = { ...t, tab: true } }
  if (!e) e = p.vivant ? { ...ATT, ...(G.scene.attente || {}) } : { ecran: 'attente', titre: 'Tu es au sous-sol', texte: 'Tu ne votes plus, mais tu peux encore répondre au sondage, arbitrer et juger tout le monde.' };
  return { ...base, ecran: e };
};
const monContrat = p => ({ camp: p.camp, contrat: p.contrat ? { nom: C.CONTRATS[p.contrat].nom, texte: C.CONTRATS[p.contrat].texte.replace('{lien}', J(p.lien)?.nom || '') } : null, complices: p.camp == 'acteur' ? G.joueurs.filter(q => q.joue && q.camp == 'acteur' && q != p).map(q => q.nom) : [], notes: p.notes || [] });
const vueTablette = () => ({ ...commun(), ecran: G.scene?.tab ? { ...(G.scene.tab() || { ecran: 'veille' }), joueur: carte(J(G.scene.designe)) } : { ecran: 'veille' } });
const vueRegie = () => ({ ...commun(), scene: G.scene?.type || 'salon', adresse: G.adresse, adresseTablette: urlTab(), tablette: tabletteOk(), tele: [...clients].some(c => c.type == 'tele'), tour: G.tour, tours: G.tours, joueurs: G.joueurs.filter(p => !p.parti).map(p => ({ ...carte(p), robot: !!p.robot, enLigne: p.robot || [...clients].some(c => c.id == p.id), joue: !!p.joue })) });
const envoie = (c, ev, d) => { try { c.res.write(`event: ${ev}\ndata: ${JSON.stringify(d)}\n\n`) } catch { } };
const vueDe = c => c.type == 'tele' ? vueTele() : c.type == 'tablette' ? vueTablette() : c.type == 'regie' ? vueRegie() : (J(c.id) ? vueJoueur(J(c.id)) : { inconnu: true });
let prevu = false; const diffuse = () => { if (prevu) return; prevu = true; setImmediate(() => { prevu = false; for (const c of clients) { const s = vueDe(c), k = JSON.stringify({ ...s, reste: 0 }); if (k == c.der && Math.abs((c.fin || 0) - G.fin) < 30) continue; c.der = k; c.fin = G.fin; envoie(c, 'vue', s) } }) };

// ---------- déroulé
class Stop extends Error { }
const phase = async (scene, sec, fini) => {
  const ep = G.epoque; G.cle++; G.scene = scene; G.saut = false; G.fin = sec ? Date.now() + sec * 1000 / VITE : 0; diffuse(); robots(scene, sec || 8);
  let av = Date.now(); for (; ;) { await new Promise(r => setTimeout(r, Math.max(8, 80 / VITE))); if (G.epoque != ep) throw new Stop(); const n = Date.now(); if (G.pause) { if (G.fin) G.fin += n - av; av = n; continue } av = n; if (fini?.() || G.saut || (sec && n >= G.fin)) break }
  scene.clos = true; G.saut = false;
};
const robots = (scene, sec) => { if (!scene.robot) return; const cle = G.cle; for (const p of jouants().filter(p => p.robot)) setTimeout(() => { if (G.cle == cle && !scene.clos) { try { scene.robot(p) } catch (e) { console.error(e) } diffuse() } }, (.15 + Math.random() * .45) * Math.min(sec, 12) * 1000 / VITE) };
const parle = (type, rep, sec, tele = {}, plus = {}) => phase({ type, tele: () => ({ dit: rep, ...tele }), ...plus }, sec);

const TOURS = n => n <= 8 ? 3 : n <= 10 ? 4 : 5, NBA = n => n <= 7 ? 1 : 2;
const EPREUVES = { mot: 'Le Mot', dessin: 'Le Dessin', bombe: 'La Bombe', compte: 'Le Compte', chaine: 'La Chaîne', canape: 'Le Canapé a parlé' };
const REGLES = { mot: 'Chacun découvre le mot à son tour et donne un seul mot d\'indice. Le dernier répond seul.', dessin: 'Le premier dessine, le suivant devine, et ainsi de suite. Il faut retomber sur le mot du départ.', bombe: 'Chacun a un bout du mode d\'emploi. Dites-lui quel fil couper.', compte: 'Comptez de 1 à 15 à voix haute, les yeux fermés. Jamais deux en même temps, jamais deux fois de suite le même.', chaine: 'Cinq bonnes réponses d\'affilée. Une erreur, et on repart à zéro.', canape: 'Ceux qui sont restés assis donnent leur avis en secret. L\'équipe devine l\'avis le plus choisi. Il faut trouver deux fois sur trois.' };

async function partie() {
  G.enJeu = true; G.tour = 0; G.chutes = 0; G.audimat = 12; G.partie++; G.journal = []; G.repeche = false; G.happening = false; G.forces = null;
  const js = melange(G.joueurs.filter(p => !p.parti)); js.forEach(p => Object.assign(p, { joue: true, vivant: true, camp: 'candidat', contrat: null, lien: null, passages: 0, immun: null, contratOral: null, marche: null, notes: [], contre: [], st: { bons: 0, mauvais: 0, recus: 0, irma: 0, soi: 0, amis: 0 }, lu: false, appele: false }));
  const n = js.length; G.tours = TOURS(n); js.slice(0, NBA(n)).forEach(p => p.camp = 'acteur');
  const inno = melange(js.filter(p => p.camp == 'candidat')); inno.pop().contrat = 'taupe'; inno.pop().contrat = 'rancunier'; if (n >= 8) inno.pop().contrat = 'vendu';
  if (n >= 10) { const a = inno.pop(), b = Math.random() < .35 ? hasard(js.filter(p => p.camp == 'acteur')) : inno.pop(); a.contrat = b.contrat = 'inseparable'; a.lien = b.id; b.lien = a.id }

  const m = musique(), gen = G.partie == 1 ? m.generique : m.court || null;
  if (gen) { G.genFini = false; await phase({ type: 'generique', tele: () => ({ musique: gen }) }, 300, () => G.genFini) }
  await parle('accueil', dit('accueil'), 9);
  await phase({ type: 'roles', tele: () => ({ dit: rRoles, prets: jouants().filter(p => p.lu).length, total: n, acteurs: NBA(n) }), pour: p => ({ ecran: 'role', ...monContrat(p), lu: p.lu }), action: (p, a) => { if (a.type == 'lu') p.lu = true }, robot: p => p.lu = true }, DUREE.roles, () => jouants().every(p => p.lu)); 

  const ordre = []; while (ordre.length < G.tours) ordre.push(...melange(Object.keys(EPREUVES)));
  for (G.tour = 1; G.tour <= G.tours; G.tour++) {
    const reussi = await epreuve(ordre[G.tour - 1]);
    if (reussi) await vote(); else await sondage();
    if (fini()) return conclusion();
    if (!reussi) await courrier();
    if (G.tour < G.tours) { const morts = jouants().filter(p => !p.vivant && p.camp == 'candidat'); if (!G.repeche && morts.length >= 2) await repechage(morts); if (G.tours == 3 ? G.tour == 1 : G.tour % 2 == 1) await producteur() }
  }
  G.tour = G.tours; await finale(); await conclusion();
}
let rRoles; const fini = () => !acteurs().length || acteurs().length >= candidats().length;

// ---------- équipe et épreuve
const choisirEquipe = () => {
  const v = vivants(), taille = Math.min(v.length, jouants().length >= 7 ? 4 : 3); let l = melange(v).sort((a, b) => a.passages - b.passages); const f = l.filter(p => p.marche); l = [...f, ...l.filter(p => !p.marche)].slice(0, taille); f.forEach(p => p.marche = null);
  l.forEach(p => p.passages++); return melange(l);
};
const canapeDe = eq => jouants().filter(p => !eq.includes(p));
async function epreuve(nom) {
  const eq = choisirEquipe(); if (nom == 'canape' && canapeDe(eq).filter(p => !p.robot || 1).length < 2) nom = 'mot'; if ((nom == 'compte' || nom == 'chaine') && !canapeDe(eq).length) nom = 'mot';
  G.equipe = eq; const cartes = eq.map(carte), titre = EPREUVES[nom];
  await parle('equipe', dit('equipe'), DUREE.equipe, { equipe: cartes }, { pour: p => eq.includes(p) ? { ecran: 'attente', titre: 'C\'est à toi !', texte: 'Lève-toi et va sur le plateau. Si vous ratez, l\'un de vous tombe.', alerte: true } : null });
  await parle('regle', dit(nom), DUREE.regle, { epreuve: nom, titre, regle: REGLES[nom], equipe: cartes });
  const ok = await JEUX[nom](eq, cartes);
  jouants().forEach(p => { if (p.contratOral) { if ((p.contratOral == 'vote') != !!ok) p.immun = null; p.contratOral = null } });
  G.journal.push({ nom, ok, equipe: eq.map(p => p.nom) });
  G.audimat = Math.max(1, G.audimat + (ok ? 3 + Math.floor(Math.random() * 9) : -4 - Math.floor(Math.random() * 5)));
  await parle('resultat', dit(ok ? 'reussi' : 'rate'), DUREE.resultat, { ok, epreuve: nom, titre, equipe: cartes, ...(G.bilan || {}) }); G.bilan = null; return !!ok;
}
const JEUX = {
  async mot(eq, equipe) {
    const mot = pioche('mot', C.MOTS), rep = []; G.bilan = { mot, reponses: rep };
    for (let i = 0; i < eq.length - 1; i++) {
      const p = eq[i], cherchent = eq.slice(i + 1); let vu = false, dit1 = false;
      await phase({ type: 'mot', designe: p.id, tele: () => ({ equipe, etape: 'indice', joueur: carte(p), reste: cherchent.map(carte), reponses: rep, vu }), tab: () => vu ? { ecran: 'mot', mot } : { ecran: 'seul', titre: `À toi, ${p.nom}`, texte: 'Personne d\'autre ne doit voir l\'écran.' }, pour: q => q == p && tabletteOk() ? { ecran: 'attente', titre: 'Va à la tablette', texte: 'Tu seras seul à voir le mot.', alerte: true } : null, tabAction: a => { if (a.type == 'voir') vu = true; if (a.type == 'donne') dit1 = true }, robot: q => { if (q == p) { vu = true; dit1 = true } } }, DUREE.motIndice, () => dit1);
      const porte = hasard(cherchent), der = i == eq.length - 2; let r = null;
      await phase({ type: 'mot', tele: () => ({ equipe, etape: 'reponse', porte: carte(porte), reste: cherchent.map(carte), reponses: rep, der }), pour: q => q == porte ? { ecran: 'texte', titre: der ? 'Réponse finale' : 'Réponse du groupe', texte: der ? 'Tu es seul. C\'est cette réponse qui compte.' : 'Mettez-vous d\'accord, c\'est toi qui écris.', bouton: 'Valider' } : cherchent.includes(q) ? { ecran: 'attente', titre: 'Concertez-vous', texte: `${porte.nom} écrit la réponse.` } : null, action: (q, a) => { if (q == porte && a.type == 'texte' && String(a.texte).trim()) r = String(a.texte).trim().slice(0, 40) }, robot: q => { if (q == porte) r = Math.random() < .8 ? mot : hasard(C.MOTS) } }, DUREE.motReponse, () => r !== null);
      rep.push({ nom: porte.nom, texte: r || '…' });
    }
    return pareil(rep.at(-1).texte, mot);
  },
  async dessin(eq, equipe) {
    const mot = pioche('dessin', C.DESSINS), chaine = []; G.bilan = { mot, chaine }; let courant = mot, traitsAvant = null;
    for (let i = 0; i < eq.length; i++) {
      const p = eq[i], der = i == eq.length - 1, dessine = !der && (eq.length == 4 ? i % 2 == 0 : true), copie = eq.length == 3 && i == 1; let ok = false, vu = false, vuLe = 0, r = null; G.traits = [];
      await phase({ type: 'dessin', designe: p.id, tele: () => ({ equipe, joueur: carte(p), dessine, avant: dessine ? null : traitsAvant, etape: i }), pour: q => q == p && tabletteOk() ? { ecran: 'attente', titre: 'Va à la tablette', texte: dessine ? 'C\'est à toi de dessiner.' : 'C\'est à toi de deviner.', alerte: true } : eq.indexOf(q) > i ? { ecran: 'attente', titre: 'Dos à la télé !', texte: 'Tu ne dois rien voir avant ton tour.' } : null,
        tab: () => !vu ? { ecran: 'seul', titre: `À toi, ${p.nom}`, texte: dessine ? 'Tu vas dessiner. Interdit d\'écrire des lettres.' : 'Tu vas deviner le dessin.' } : dessine ? { ecran: 'dessin', mot: copie ? null : courant, modele: copie ? traitsAvant : null, vuLe } : { ecran: 'devine', traits: traitsAvant, der },
        tabAction: a => { if (a.type == 'voir') { vu = true; vuLe = Date.now() } if (a.type == 'traits' && dessine && Array.isArray(a.traits) && a.traits.length < 400) { G.traits = a.traits; for (const c of clients) if (c.type == 'tele') envoie(c, 'traits', G.traits) } if (a.type == 'donne' && dessine) ok = true; if (a.type == 'texte' && !dessine && String(a.texte).trim()) { r = String(a.texte).trim().slice(0, 40); ok = true } },
        robot: q => { if (q != p) return; vu = true; if (dessine) { G.traits = gribouille(); for (const c of clients) if (c.type == 'tele') envoie(c, 'traits', G.traits) } else r = Math.random() < .75 ? courant : hasard(C.DESSINS); ok = true } }, dessine ? DUREE.dessin : DUREE.devine, () => ok);
      if (dessine) { traitsAvant = G.traits; chaine.push({ nom: p.nom, traits: G.traits }) } else { courant = r || '…'; chaine.push({ nom: p.nom, texte: courant }) }
    }
    const ok = pareil(courant, mot); await phase({ type: 'chaineDessin', tele: () => ({ mot, chaine, ok }) }, 5 + chaine.length * 4); return ok;
  },
  async bombe(eq, equipe) {
    const [coupeur, ...lecteurs] = eq, noms = ['rouge', 'bleu', 'jaune', 'vert', 'violet', 'orange', 'blanc', 'noir'], fils = melange(noms).map((c, i) => ({ n: i + 1, c, etoile: false })); melange(fils).slice(0, 3).forEach(f => f.etoile = true);
    const bon = hasard(fils), mauvais = melange(fils.filter(f => f != bon)), memo = lecteurs.map(() => []); const regle = f => { const g = fils[f.n - 2], d = fils[f.n], o = [`Pas le fil ${f.c}.`, `Pas le fil numéro ${f.n}.`]; if (g) o.push(`Pas celui juste à droite du ${g.c}.`); if (d) o.push(`Pas celui juste à gauche du ${d.c}.`); return hasard(o) };
    mauvais.forEach((f, i) => memo[i % lecteurs.length].push(regle(f))); let coupe = null;
    const base = () => ({ equipe, fils, coupeur: carte(coupeur), lecteurs: lecteurs.map(carte) });
    await phase({ type: 'bombe', designe: coupeur.id, tele: () => ({ ...base(), etape: 'memo' }), tab: () => ({ ecran: 'bombe', fils, attente: true }), pour: q => lecteurs.includes(q) ? { ecran: 'memo', titre: 'Retiens vite !', lignes: memo[lecteurs.indexOf(q)] } : null }, DUREE.memo);
    await phase({ type: 'bombe', designe: coupeur.id, tele: () => ({ ...base(), etape: 'coupe' }), tab: () => ({ ecran: 'bombe', fils }), pour: q => lecteurs.includes(q) ? { ecran: 'attente', titre: 'Trop tard, c\'est effacé', texte: `Dis à ${coupeur.nom} ce que tu as retenu. À voix haute !` } : null, tabAction: a => { const f = a.type == 'coupe' && fils.find(f => f.n == a.n); if (f) coupe = f }, robot: q => { if (q == coupeur) coupe = Math.random() < .75 ? bon : hasard(fils) } }, DUREE.bombe, () => coupe);
    G.bilan = { fil: coupe ? coupe.c : null }; return coupe == bon;
  },
  async compte(eq, equipe) {
    const arb = arbitre(eq); let n = 0, rec = 0, rates = 0;
    await phase({ type: 'compte', tele: () => ({ equipe, n, rec, rates, arbitre: carte(arb) }), pour: q => q == arb ? { ecran: 'arbitre', titre: `Ils en sont à ${n}`, texte: 'Appuie à chaque chiffre correct. « Raté » si deux parlent ensemble, si le même parle deux fois de suite, ou s\'ils tournent toujours dans le même ordre.', oui: `${n + 1} validé`, non: 'Raté !' } : eq.includes(q) ? { ecran: 'attente', titre: 'Yeux fermés', texte: 'De 1 à 15. Pas de signe, pas d\'ordre.' } : null, action: (q, a) => { if (q != arb) return; if (a.type == 'oui') { n++; rec = Math.max(rec, n) } if (a.type == 'non') { n = 0; rates++ } }, robot: q => { if (q == arb) boucle(() => { if (n >= 15) return false; if (Math.random() < .95) { n++; rec = Math.max(rec, n) } else { n = 0; rates++ } return true }, 900) } }, DUREE.compte, () => n >= 15);
    G.bilan = { score: `${rec} sur 15` }; return n >= 15;
  },
  async chaine(eq, equipe) {
    const arb = arbitre(eq); let n = 0, rec = 0, i = 0, q = pioche('question', C.QUESTIONS, x => x[0]), montre = null, tMontre = 0;
    const juge = ok => { if (montre) return; montre = { ok, r: q[1], nom: eq[i % eq.length].nom }; n = ok ? n + 1 : 0; rec = Math.max(rec, n); tMontre = Date.now() + 1900 / VITE; diffuse() };
    await phase({ type: 'chaine', tele: () => ({ equipe, n, but: 5, question: q[0], joueur: carte(eq[i % eq.length]), montre, arbitre: carte(arb) }), pour: p => p == arb ? { ecran: 'arbitre', titre: q[0], reponse: q[1], texte: `C'est à ${eq[i % eq.length].nom} de répondre.`, oui: 'Bonne réponse', non: 'Faux ou trop long', bloque: !!montre } : eq[i % eq.length] == p ? { ecran: 'attente', titre: 'C\'est à toi !', texte: 'Réponds à voix haute.', alerte: true } : null, action: (p, a) => { if (p == arb) { if (a.type == 'oui') juge(true); if (a.type == 'non') juge(false) } }, robot: p => { if (p == arb) boucle(() => { if (n >= 5) return false; juge(Math.random() < .78); return true }, 3500) } }, DUREE.chaine, () => { if (montre && Date.now() > tMontre) { if (n >= 5) return true; montre = null; i++; q = pioche('question', C.QUESTIONS, x => x[0]); diffuse() } return false });
    G.bilan = { score: `${rec} d'affilée` }; return n >= 5;
  },
  async canape(eq, equipe) {
    let bons = 0; const canape = canapeDe(eq), res = []; G.bilan = { res };
    for (let t = 0; t < 3; t++) {
      const s = pioche('canape', C.SONDAGES, x => x.q), opts = s.o.length ? s.o.map((x, i) => ({ id: 'o' + i, nom: x })) : melange(jouants()).slice(0, 4).map(p => ({ ...carte(p) })), votes = {};
      await phase({ type: 'canape', tele: () => ({ equipe, etape: 'vote', question: s.q, options: opts, n: t + 1, bons, recus: Object.keys(votes).length, total: canape.length }), pour: p => canape.includes(p) ? { ecran: 'choix', titre: s.q, sousTitre: 'Donne ton avis, il n\'y a pas de bonne réponse. L\'équipe devra deviner ce que vous avez le plus choisi.', options: opts, choisi: votes[p.id] ? [votes[p.id]] : [], max: 1 } : { ecran: 'attente', titre: 'Le canapé donne son avis', texte: 'Attends. Tu devras deviner la réponse que les joueurs assis ont le plus choisie.' }, action: (p, a) => { if (canape.includes(p) && a.type == 'choix' && opts.some(o => o.id == a.ids?.[0])) votes[p.id] = a.ids[0] }, robot: p => { if (canape.includes(p)) votes[p.id] = opts[Math.random() < .6 ? 0 : Math.floor(Math.random() * opts.length)].id } }, DUREE.canapeVote, () => canape.every(p => votes[p.id]));
      const nb = {}; Object.values(votes).forEach(v => nb[v] = (nb[v] || 0) + 1); const mx = Math.max(0, ...Object.values(nb)), tete = opts.filter(o => mx && nb[o.id] == mx).map(o => o.id), porte = eq[(t + G.tour) % eq.length]; let r = null;
      await phase({ type: 'canape', tele: () => ({ equipe, etape: 'reponse', question: s.q, options: opts, porte: carte(porte), n: t + 1, bons }), pour: p => p == porte ? { ecran: 'choix', titre: s.q, sousTitre: 'Pas ton avis à toi ! Quelle réponse les joueurs assis ont-ils le plus choisie ?', options: opts, choisi: [], max: 1, direct: true } : eq.includes(p) ? { ecran: 'attente', titre: 'Concertez-vous', texte: `${porte.nom} donne la réponse.` } : null, action: (p, a) => { if (p == porte && a.type == 'choix' && opts.some(o => o.id == a.ids?.[0])) r = a.ids[0] }, robot: p => { if (p == porte) r = Math.random() < .75 && tete.length ? tete[0] : hasard(opts).id } }, DUREE.canapeReponse, () => r);
      const ok = tete.includes(r); if (ok) bons++; res.push({ q: s.q, ok });
      await phase({ type: 'canape', tele: () => ({ equipe, etape: 'revele', question: s.q, options: opts.map(o => ({ ...o, voix: nb[o.id] || 0, tete: tete.includes(o.id) })), choix: r, ok, n: t + 1, bons }) }, 8); if (bons == 2 || t + 1 - bons == 2) break;
    }
    return bons >= 2;
  },
};
const arbitre = eq => { const c = canapeDe(eq), h = c.filter(p => !p.robot); return hasard(h.length ? h : c) };
const boucle = (f, ms) => { const cle = G.cle; const g = () => setTimeout(() => { if (G.cle != cle) return; if (!G.pause && f() === false) { diffuse(); return } diffuse(); g() }, ms / VITE); g() };
const gribouille = () => [...Array(4)].map(() => { let x = .2 + Math.random() * .6, y = .2 + Math.random() * .6; return { c: hasard(['#1d1024', '#e21c2c', '#2f7bff']), l: .012, p: [...Array(24)].map(() => [x = Math.min(.95, Math.max(.05, x + (Math.random() - .5) * .12)), y = Math.min(.95, Math.max(.05, y + (Math.random() - .5) * .12))].map(v => +v.toFixed(3))) } });

// ---------- votes et sondage
const urne = async ({ type, titre, sousTitre, options, max = 1, sec, rep, tele = {}, ouvert = false }) => {
  const votes = {}, el = vivants(); const opt = p => options.filter(o => o != p).map(carte);
  await phase({ type, tele: () => ({ dit: rep, ...tele, options: options.map(o => ({ ...carte(o), ...(ouvert ? { par: el.filter(e => votes[e.id]?.includes(o.id)).map(e => e.nom) } : {}) })), recus: el.filter(p => votes[p.id]?.length == Math.min(max, opt(p).length)).length, total: el.length, max }), pour: p => el.includes(p) ? { ecran: 'choix', titre, sousTitre, options: opt(p), choisi: votes[p.id] || [], max } : null, action: (p, a) => { if (el.includes(p) && a.type == 'choix' && Array.isArray(a.ids)) votes[p.id] = [...new Set(a.ids)].filter(i => i != p.id && options.some(o => o.id == i)).slice(0, max) }, robot: p => { if (!el.includes(p)) return; let l = options.filter(o => o != p); if (p.camp == 'acteur') { const b = l.filter(o => o.camp != 'acteur'); if (b.length) l = b } votes[p.id] = melange(l).slice(0, max).map(o => o.id) } }, sec, () => el.every(p => !p.vivant || votes[p.id]?.length == Math.min(max, opt(p).length)));
  const nb = new Map(options.map(o => [o, 0])); for (const [v, l] of Object.entries(votes)) for (const i of l) { nb.set(J(i), nb.get(J(i)) + 1) } return { votes, nb };
};
const compteStats = votes => { for (const [v, l] of Object.entries(votes)) for (const i of l) { const q = J(i), s = J(v).st; q.st.recus++; if (q.camp == 'acteur') s.bons++; else s.mauvais++ } };
const tetes = nb => { const m = Math.max(...nb.values()); return [...nb].filter(([, v]) => v == m).map(([p]) => p) };
async function vote() {
  let options = vivants(), duree = DUREE.debat, ouvert = false;
  if (!G.happening && G.tour >= Math.ceil(G.tours / 2) && Math.random() < .8) {
    const h = hasard(vivants().length >= 6 ? ['nomines', 'nomines', 'decouvert', 'coupure'] : ['decouvert', 'coupure']); G.happening = true;
    if (h == 'nomines') { const p = hasard(vivants()); let ch = []; const l = vivants().filter(q => q != p); await parle('happening', dit('nomines'), DUREE.happening, { titre: 'L\'horoscope de la chaîne', joueur: carte(p) });
      await phase({ type: 'nomination', tele: () => ({ joueur: carte(p) }), pour: q => q == p ? { ecran: 'choix', titre: 'Désigne deux personnes', sousTitre: 'Le public éliminera l\'une des deux.', options: l.map(carte), choisi: ch, max: 2 } : null, action: (q, a) => { if (q == p && a.type == 'choix' && Array.isArray(a.ids)) ch = [...new Set(a.ids)].filter(i => l.some(x => x.id == i)).slice(0, 2) }, robot: q => { if (q == p) ch = melange(l).slice(0, 2).map(x => x.id) } }, DUREE.nomination, () => ch.length == 2);
      const reste2 = melange(l.filter(x => !ch.includes(x.id))); while (ch.length < 2) ch.push(reste2.pop().id); options = ch.map(J); duree = 60 }
    if (h == 'decouvert') { ouvert = true; await parle('happening', dit('decouvert'), DUREE.happening, { titre: 'Panne d\'anonymat' }) }
    if (h == 'coupure') { duree = 45; await parle('happening', dit('coupure'), DUREE.happening, { titre: 'Page de pub' }) }
  }
  await debat(duree, dit('debat'), options.length < vivants().length ? options : null);
  let { votes, nb } = await urne({ type: 'vote', titre: 'Qui tombe ?', sousTitre: ouvert ? 'Attention : ton vote s\'affiche à l\'écran.' : 'Vote secret. Mais si la personne tombe, tout le monde saura.', options, sec: DUREE.vote, rep: dit('vote'), ouvert }); compteStats(votes);
  let t = tetes(nb); if (t.length > 1 && t.length < 6 && Math.max(...nb.values()) > 0) { const r = await urne({ type: 'vote', titre: 'Égalité : qui tombe ?', sousTitre: 'Second tour. Sinon, ce sera le hasard.', options: t, sec: DUREE.revote, rep: dit('egalite'), ouvert, tele: { second: true } }); compteStats(r.votes); for (const v in r.votes) votes[v] = [...new Set([...(votes[v] || []), ...r.votes[v]])]; t = tetes(r.nb) }
  let v = hasard(t), sauve = null; if (v.immun == 'vote') { sauve = v; v.immun = null; const autres = new Map([...nb].filter(([p]) => p != v)); v = hasard(tetes(autres.size ? autres : new Map(vivants().filter(p => p != v).map(p => [p, 0])))) } vivants().forEach(p => { if (p.immun == 'vote') p.immun = null });
  if (sauve) await parle('intouchable', dit('intouchable'), 8, { joueur: carte(sauve) });
  await chute(v, { votants: Object.entries(votes).filter(([, l]) => l.includes(v.id)).map(([i]) => J(i)) });
}
const debat = async (sec, rep, cibles) => { const passe = new Set(); const type = 'debat'; await phase({ type, tele: () => ({ dit: rep, joueurs: vivants().map(carte), cibles: cibles?.map(carte), passe: passe.size, besoin: Math.floor(vivants().length / 2) + 1, finale: rep.id == 'finale' }), pour: p => p.vivant ? { ecran: 'debat', titre: 'Débattez !', passe: passe.has(p.id), nb: passe.size, besoin: Math.floor(vivants().length / 2) + 1 } : null, action: (p, a) => { if (p.vivant && a.type == 'passer') passe.has(p.id) ? passe.delete(p.id) : passe.add(p.id) }, robot: p => { if (p.vivant) passe.add(p.id) } }, sec, () => passe.size > vivants().length / 2) };

async function sondage() {
  const eq = G.equipe.filter(p => p.vivant), rep = {}, faux = {}, ac = acteurs();
  const temoin = p => { if (ac.includes(p)) { const q = ac.find(x => x != p); if (q) return rep[q.id] || null } const t = Math.floor((Date.now() - deb) * VITE / 2600); const g = (p.graine + t * 7919) >>> 0; return t < 1 + p.graine % 3 ? null : eq[(g >>> (t % 5)) % eq.length].id }; const deb = Date.now(); jouants().forEach(p => p.graine = crypto.randomBytes(3).readUIntBE(0, 3));
  const ordre = Object.fromEntries(jouants().map(p => [p.id, melange(eq)])); const h = setInterval(diffuse, 650 / VITE);
  try { await phase({ type: 'sondage', tele: () => ({ dit: rSond, equipe: G.equipe.map(carte) }), pour: p => ({ ecran: 'choix', titre: 'Qui doit partir ?', sousTitre: 'Tu peux changer d\'avis jusqu\'à la fin.', options: ordre[p.id].map(carte), choisi: rep[p.id] ? [rep[p.id]] : [], max: 1, temoin: temoin(p), sondage: true }), action: (p, a) => { if (a.type == 'choix' && eq.some(q => q.id == a.ids?.[0])) rep[p.id] = a.ids[0] }, robot: p => { const l = p.camp == 'acteur' && p.vivant ? eq.filter(q => q.camp != 'acteur') : eq; rep[p.id] = hasard(l.length ? l : eq).id } }, DUREE.sondage) } finally { clearInterval(h) }
  let eligibles = eq.filter(p => p.camp != 'acteur' && p.immun != 'sondage'); if (!eligibles.length) eligibles = eq.filter(p => p.immun != 'sondage'); if (!eligibles.length) eligibles = eq;
  const voeux = ac.map(p => J(rep[p.id])).filter(v => v && eligibles.includes(v)), v = voeux.length ? hasard(voeux) : hasard(eligibles);
  jouants().forEach(p => { if (p.camp != 'acteur' && rep[p.id] == v.id) p.st.irma++; if (rep[p.id] == p.id) p.st.soi++; if (p.immun == 'sondage') p.immun = null });
  await parle('decision', dit('decision'), DUREE.decision, { equipe: G.equipe.map(carte), victime: v.id }); await chute(v, { production: true });
}
let rSond;

// ---------- la trappe
async function chute(v, { votants = [], production = false, cause = null, finale = false } = {}) {
  if (!v?.vivant) return; const rep = dit('trappe');
  await phase({ type: 'trappe', tele: () => ({ dit: rep, joueur: carte(v), finale }) }, finale ? DUREE.trappe - 1 : DUREE.trappe);
  v.vivant = false; v.contre = votants.map(p => p.id); if (!finale) G.chutes++;
  if (finale) return;
  const vd = v.camp == 'acteur' ? 'acteur' : v.contrat == 'vendu' ? 'vendu' : 'innocent', r2 = dit(vd);
  await phase({ type: 'verdict', tele: () => ({ dit: r2, joueur: carte(v), camp: v.camp, verdict: vd, contrat: v.contrat ? C.CONTRATS[v.contrat].nom : null, votants: votants.map(carte), production, cause }) }, DUREE.verdict + (votants.length > 4 ? 2 : 0));
  if (fini()) return;
  if (v.contrat == 'inseparable') { const l = J(v.lien); if (l?.vivant) { await parle('clause', dit('lien'), 8, { titre: 'Les Inséparables', joueurs: [carte(v), carte(l)] }); await chute(l, { cause: `lié à ${v.nom} par contrat` }) } }
  if (v.contrat == 'rancunier' && !v.rancuneFaite) {
    v.rancuneFaite = true; let c = null; const l = vivants(); if (l.length > 2) {
      await phase({ type: 'clause', tele: () => ({ dit: rR, titre: 'Le Rancunier', joueurs: [carte(v)] }), pour: p => p == v ? { ecran: 'choix', titre: 'Qui tombe avec toi ?', sousTitre: votants.length ? 'Ont voté contre toi : ' + votants.map(p => p.nom).join(', ') : 'C\'est la production qui t\'a viré.', options: l.map(carte), choisi: [], max: 1, direct: true } : null, action: (p, a) => { if (p == v && a.type == 'choix' && l.some(q => q.id == a.ids?.[0])) c = J(a.ids[0]) }, robot: p => { if (p == v) c = hasard(l) } }, DUREE.rancune, () => c); await chute(c || hasard(l), { cause: `emporté par ${v.nom}` })
    }
  }
}
let rR;

// ---------- courrier, producteur, repêchage
async function courrier() {
  const t = jouants().find(p => p.contrat == 'taupe' && p.vivant); let info = null; if (t) { const l = vivants().filter(p => p != t && !t.connus?.includes(p.id)); const q = hasard(l.length ? l : vivants().filter(p => p != t)); (t.connus ||= []).push(q.id); info = `${q.nom} est ${q.camp == 'acteur' ? 'un ACTEUR' : 'un CANDIDAT'}.`; t.notes.push(info) }
  const lettre = Object.fromEntries(jouants().map(p => [p.id, p == t ? info : hasard(C.COURRIER)])); await parle('courrier', dit('courrier'), DUREE.courrier, {}, { pour: p => ({ ecran: 'lettre', titre: 'Courrier de la production', texte: lettre[p.id] }) });
}
async function producteur() {
  const v = vivants(), l = v.filter(p => !p.appele), p = hasard(l.length ? l : v); p.appele = true; const genres = p.camp == 'acteur' ? ['info', 'marcheA', 'dilemme'] : ['info', 'info', 'marche', 'dilemme', 'marche'], g = hasard(genres); let e, rep = null, autre = null;
  if (g == 'info') { const autres = v.filter(q => q != p), trio = melange(autres).slice(0, 3), n = trio.filter(q => q.camp == 'acteur').length; e = { titre: 'Le Producteur', texte: `Parmi ${liste(trio.map(q => q.nom))}, il y a ${n ? `exactement ${n} Acteur${n > 1 ? 's' : ''}` : 'aucun Acteur'}. Faites-en ce que vous voulez.`, boutons: [{ id: 'ok', txt: 'Raccrocher' }] }; p.notes.push('Le Producteur : ' + e.texte) }
  if (g == 'marche') e = { titre: 'Le Producteur', texte: 'Je vous propose un marché. Vous jouerez la prochaine épreuve. Faites-la rater, et vous ne tomberez pas ce tour-ci. Personne ne le saura… sauf si vous en parlez.', boutons: [{ id: 'oui', txt: 'J\'accepte' }, { id: 'non', txt: 'Je refuse' }] };
  if (g == 'marcheA') e = { titre: 'Le Producteur', texte: 'Je sais ce que vous êtes. Vous jouerez la prochaine épreuve. Faites-la réussir, et vous serez intouchable au vote qui suivra.', boutons: [{ id: 'oui', txt: 'J\'accepte' }, { id: 'non', txt: 'Je refuse' }] };
  if (g == 'dilemme') { autre = hasard(v.filter(q => q != p)); e = { titre: 'Le Producteur', texte: `Je protège une seule personne au prochain vote : vous, ou ${autre.nom}. Si vous vous choisissez, je le lui dirai.`, boutons: [{ id: 'moi', txt: 'Protégez-moi' }, { id: 'lui', txt: `Protégez ${autre.nom}` }] } }
  await parle('sonnerie', dit('telephone'), DUREE.sonnerie, { joueur: carte(p) });
  await phase({ type: 'appel', tele: () => ({ joueur: carte(p) }), pour: q => q == p ? { ecran: 'appel', ...e } : null, action: (q, a) => { if (q == p && e.boutons.some(b => b.id == a.id)) rep = a.id }, robot: q => { if (q == p) rep = hasard(e.boutons).id } }, DUREE.appel, () => rep);
  if (g == 'marche' && rep == 'oui') { p.marche = 'sondage'; p.notes.push('Marché accepté : si la prochaine épreuve rate, tu ne tombes pas.') } if (g == 'marcheA' && rep == 'oui') { p.marche = 'vote'; p.notes.push('Marché accepté : si la prochaine épreuve réussit, tu es intouchable au vote.') }
  if (p.marche) { p.immun = p.marche; p.contratOral = p.marche } if (g == 'dilemme') { const s = rep == 'lui' ? autre : p; s.immun = 'vote'; if (s == p) autre.notes.push(`Le Producteur : ${p.nom} avait le choix entre te protéger et se protéger. ${p.nom} a choisi ${p.nom}.`) }
  const mouch = g == 'dilemme' && rep != 'lui' ? autre : null, m = mouch ? `${p.nom} pouvait vous protéger au prochain vote. ${p.nom} a préféré se protéger.` : '';
  await phase({ type: 'apresAppel', tele: () => ({ dit: rAp, joueur: carte(p) }), pour: q => q == mouch ? { ecran: 'lettre', titre: 'Le Producteur', texte: m } : q == p ? { ecran: 'attente', titre: 'Ils te regardent tous', texte: 'Dis la vérité, mens, ou tais-toi.' } : null }, DUREE.apresAppel);
}
let rAp; const liste = l => l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' et ' + l.at(-1);
async function repechage(morts) { const p = hasard(morts); G.repeche = true; await phase({ type: 'repechage', tele: () => ({ dit: rRep, joueur: carte(p), candidats: melange(morts).map(carte), pct: 104 }), pour: q => q == p ? { ecran: 'lettre', titre: 'Tu remontes !', texte: p.contre.length ? 'Ont voté contre toi : ' + p.contre.map(i => J(i).nom).join(', ') + '. À toi de voir.' : 'C\'est la production qui t\'avait viré. Quelqu\'un, dans cette pièce, t\'a choisi.' } : null }, DUREE.repechage); p.vivant = true; p.rancuneFaite = true; if (p.contre.length) p.notes.push('Ont voté contre toi : ' + p.contre.map(i => J(i).nom).join(', ')) }

// ---------- finale
async function finale() {
  const k = acteurs().length; await parle('finaleIntro', dit('finale'), DUREE.finaleIntro, { reste: k, joueurs: vivants().map(carte) }); await debat(DUREE.finaleDebat, { ...dit('finale'), texte: '' });
  const { votes, nb } = await urne({ type: 'vote', titre: k > 1 ? `Désigne ${k} personnes` : 'Qui est l\'Acteur ?', sousTitre: k > 1 ? `Il reste ${k} Acteurs. Les ${k} plus votés tombent.` : 'Il reste un Acteur. Dernière chance.', options: vivants(), max: k, sec: DUREE.finaleVote, rep: dit('vote'), tele: { finale: true, tombent: k } }); compteStats(votes); G.votesFinale = votes;
  const tr = melange([...nb]).sort((a, b) => b[1] - a[1]).slice(0, k).map(([p]) => p); for (const p of tr) await chute(p, { finale: true, votants: Object.entries(votes).filter(([, l]) => l.includes(p.id)).map(([i]) => J(i)) });
}
async function conclusion() {
  await parle('noir', dit('noir'), DUREE.noir); const a = jouants().filter(p => p.camp == 'acteur'), debout = a.filter(p => p.vivant), g = debout.length ? 'acteurs' : 'candidats', vendu = jouants().find(p => p.contrat == 'vendu'); G.gagnant = g;
  await parle('fin', dit(g == 'acteurs' ? 'fin_acteurs' : 'fin_candidats'), DUREE.fin, { gagnant: g, acteurs: a.map(carte), debout: debout.map(carte), vendu: carte(vendu) }, { pour: p => { const ok = g == 'acteurs' ? p.camp == 'acteur' || p.contrat == 'vendu' : p.camp == 'candidat' && p.contrat != 'vendu'; return { ecran: 'attente', titre: ok ? 'Tu as gagné !' : 'Tu as perdu', texte: ok ? 'La production ne te doit rien pour autant.' : 'Tu recevras un porte-clés. Un jour.' } } });
  const J2 = jouants(), prix = [], max = (f, l = J2) => { const s = [...l].sort((x, y) => f(y) - f(x))[0]; return s && f(s) > 0 ? s : null }, cd = J2.filter(p => p.camp == 'candidat'), ajoute = (t, d, p) => { if (p) prix.push({ titre: t, texte: d(p), joueur: carte(p) }) };
  ajoute('Le fin limier', p => `A voté ${p.st.bons} fois contre un Acteur`, max(p => p.st.bons, cd)); ajoute('Le bourreau', p => `A voté ${p.st.mauvais} fois contre un innocent`, max(p => p.st.mauvais, cd)); ajoute('L\'ennemi public', p => `A reçu ${p.st.recus} voix dans la soirée`, max(p => p.st.recus)); ajoute('Madame Irma', p => `A deviné ${p.st.irma} victime${p.st.irma > 1 ? 's' : ''} de la production`, max(p => p.st.irma, cd)); ajoute('Le pessimiste', p => 'A désigné son propre nom au sondage', max(p => p.st.soi)); if (vendu) ajoute('Le vendu', () => g == 'acteurs' ? 'Et en plus, il a gagné' : 'A trahi tout le monde pour rien', vendu);
  await parle('palmares', dit('palmares'), DUREE.palmares, { gagnant: g, prix: prix.slice(0, 6), camps: J2.map(p => ({ ...carte(p), camp: p.camp, contrat: p.contrat ? C.CONTRATS[p.contrat].nom : null })) });
}
const lance = async () => { if (G.enJeu) return; const n = G.joueurs.filter(p => !p.parti).length; if (n < 5) return 'Il faut au moins 5 joueurs.'; if (n > 15) return 'Quinze joueurs au maximum.'; G.epoque++; rRoles = dit('contrat'); rR = dit('rancune'); rAp = dit('apres_appel'); rRep = dit('repechage'); rSond = dit('sondage'); try { await partie() } catch (e) { if (!(e instanceof Stop)) console.error(e) } arret() };
let rRep; const arret = () => { G.epoque++; G.enJeu = false; G.scene = null; G.fin = 0; G.pause = false; G.cle++; G.chutes = 0; G.traits = null; G.joueurs = G.joueurs.filter(p => !p.parti); G.joueurs.forEach(p => { p.joue = false; p.vivant = true; p.camp = null; p.contrat = null; p.connus = null; p.rancuneFaite = false }); diffuse() };

// ---------- réseau
const COUL = ['#ff2f86', '#ffc21f', '#2f7bff', '#1fbf75', '#ff7a2a', '#8a5cff', '#19b7c9', '#e21c2c', '#b0791c', '#5a78ff', '#d64bd6', '#4a9c2d', '#ff5f5f', '#0d8f8f', '#a04bff'];
const nomLibre = n => { n = String(n || '').replace(/[<>\n\r]/g, '').trim().slice(0, 12) || 'Inconnu'; let k = n, i = 2; while (G.joueurs.some(p => p.nom.toLowerCase() == k.toLowerCase() && !p.parti)) k = n.slice(0, 10) + ' ' + i++; return k };
const nouveau = (nom, robot) => { const p = { id: id6(), jeton: crypto.randomBytes(12).toString('hex'), nom: nomLibre(nom), robot, coul: COUL[G.joueurs.length % COUL.length], vivant: true, photoV: 0 }; G.joueurs.push(p); return p };
const ROBOTS = ['Monique', 'Gérard', 'Ginette', 'Roger', 'Yvette', 'Bernard', 'Josiane', 'Marcel', 'Huguette', 'Raymond', 'Paulette', 'Lucien', 'Colette', 'Fernand'];
// En ligne (Render…) : l'adresse publique est connue et la régie comme la tablette demandent un code.
const PUBLIC = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, ''), CODE = process.env.CODE || '';
const secret = c => { const a = Buffer.from(String(c || '')), b = Buffer.from(CODE); return !!CODE && a.length == b.length && crypto.timingSafeEqual(a, b) };
const regieOk = (r, c) => PUBLIC ? secret(c) : local(r), tabOk = c => !PUBLIC || secret(c), urlTab = () => G.adresse + '/tablette' + (PUBLIC ? '?code=' + encodeURIComponent(CODE) : '');
const local = r => { const a = r.socket.remoteAddress || ''; return a == '127.0.0.1' || a == '::1' || a == '::ffff:127.0.0.1' };
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', woff2: 'font/woff2', json: 'application/json' };
const fichier = (res, base, rel, cache) => { const f = path.normalize(path.join(base, rel)); if (!f.startsWith(base + path.sep)) return fin(res, 403, 'non'); fs.readFile(f, (e, d) => { if (e) return fin(res, 404, 'introuvable'); res.writeHead(200, { 'content-type': TYPES[path.extname(f).slice(1).toLowerCase()] || 'application/octet-stream', 'cache-control': cache ? 'max-age=86400' : 'no-cache' }); res.end(d) }) };
const fin = (res, code, t, type = 'text/plain; charset=utf-8') => { res.writeHead(code, { 'content-type': type }); res.end(t) }, json = (res, o, code = 200) => fin(res, code, JSON.stringify(o), 'application/json');
const corps = (req, max = 700000) => new Promise((ok, ko) => { let s = '', t = 0; req.on('data', d => { t += d.length; if (t > max) { ko(Error('trop gros')); req.destroy() } else s += d }); req.on('end', () => { try { ok(JSON.parse(s || '{}')) } catch { ko(Error('illisible')) } }); req.on('error', ko) });
// La 3D et les polices sont prises sur internet la première fois, puis gardées dans le dossier « cache ».
const CACHE = path.join(RAC, 'cache'); const distant = async (res, url, nom, type) => { const f = path.join(CACHE, nom.replace(/[^a-z0-9.@_-]/gi, '_')); if (fs.existsSync(f)) { res.writeHead(200, { 'content-type': type, 'cache-control': 'max-age=86400' }); return res.end(fs.readFileSync(f)) } try { const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36' } }); if (!r.ok) throw Error(r.status); let d = Buffer.from(await r.arrayBuffer()); if (type.startsWith('text/css')) d = Buffer.from(String(d).replace(/https:\/\/fonts\.gstatic\.com\//g, '/police/')); fs.mkdirSync(CACHE, { recursive: true }); fs.writeFileSync(f, d); res.writeHead(200, { 'content-type': type, 'cache-control': 'max-age=86400' }); res.end(d) } catch (e) { fin(res, 502, 'pas d\'internet : ' + nom) } };

const srv = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x'), p = decodeURIComponent(u.pathname), q = Object.fromEntries(u.searchParams);
    if (p == '/' || p == '/telephone') return fichier(res, path.join(RAC, 'public'), 'telephone.html');
    if (p == '/tele' || p == '/tablette' || p == '/regie') return fichier(res, path.join(RAC, 'public'), p.slice(1) + '.html');
    if (p == '/vivant') return fin(res, 200, 'ok');
    if (p == '/flux') {
      if (q.type == 'regie' && !regieOk(req, q.code)) return fin(res, 403, 'Régie refusée.'); if (q.type == 'tablette' && !tabOk(q.code)) return fin(res, 403, 'Tablette refusée.'); let pl = null; if (q.type == 'joueur') { pl = G.joueurs.find(x => x.jeton == q.jeton); if (!pl) return json(res, { inconnu: true }, 401) }
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' }); const c = { res, type: q.type, id: pl?.id }; clients.add(c); res.write('retry: 1000\n\n'); envoie(c, 'vue', vueDe(c)); if (c.type == 'tele' && G.traits) envoie(c, 'traits', G.traits); diffuse(); const h = setInterval(() => res.write(': ping\n\n'), 12000); req.on('close', () => { clearInterval(h); clients.delete(c); diffuse() }); return
    }
    if (p == '/qr.svg') return fin(res, 200, qr(q.t == 'tablette' && (!PUBLIC || secret(q.code)) ? urlTab() : G.adresse), 'image/svg+xml');
    if (p.startsWith('/photo/')) { const pl = J(p.slice(7)); if (!pl?.photo) return fin(res, 404, ''); res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'max-age=86400' }); return res.end(pl.photo) }
    if (p.startsWith('/voix/') || p.startsWith('/musique/')) { const [, d, ...r] = p.split('/'); return fichier(res, path.join(RAC, d), r.join('/')) }
    if (p.startsWith('/lib/')) { const r = p.slice(5); if (!/^three@0\.170\.0\/[\w./-]+\.js$/.test(r) || r.includes('..')) return fin(res, 404, ''); return distant(res, 'https://cdn.jsdelivr.net/npm/' + r, r, TYPES.js) }
    if (p == '/polices.css') return distant(res, 'https://fonts.googleapis.com/css2?family=Rubik:wght@400;600;800&family=Shrikhand&display=swap', 'polices.css', TYPES.css);
    if (p.startsWith('/police/')) { const r = p.slice(8); if (!/^s\/[\w./-]+\.woff2$/.test(r) || r.includes('..')) return fin(res, 404, ''); return distant(res, 'https://fonts.gstatic.com/' + r, r, TYPES.woff2) }
    if (req.method == 'POST') {
      const b = await corps(req);
      if (p == '/entrer') { const deja = G.joueurs.find(x => x.jeton == b.jeton); if (deja && !deja.parti) return json(res, { jeton: deja.jeton }); if (G.joueurs.filter(x => !x.parti).length >= 15) return json(res, { erreur: 'C\'est complet : quinze joueurs maximum.' }); const n = nouveau(b.nom); diffuse(); return json(res, { jeton: n.jeton }) }
      if (p == '/action') {
        const pl = G.joueurs.find(x => x.jeton == b.jeton); if (!pl) return json(res, { inconnu: true }, 401); const chef = chefId() == pl.id;
        if (b.type == 'photo') { const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(b.photo || ''); if (m) { pl.photo = Buffer.from(m[1], 'base64'); pl.photoV++ } }
        else if (b.type == 'nom' && !G.enJeu) { const n = String(b.nom || '').trim(); if (n) { pl.nom = ''; pl.nom = nomLibre(n) } }
        else if (b.type == 'commencer' && chef) { const e = lance(); const r = await Promise.race([e, new Promise(r => setTimeout(r, 60))]); if (typeof r == 'string') return json(res, { erreur: r }) }
        else if (b.type == 'sauter' && chef) G.saut = true; else if (b.type == 'pause' && chef) G.pause = !G.pause;
        else if (b.type == 'reaction') { if (Date.now() - (pl.reac || 0) > 900) { pl.reac = Date.now(); if (['👏', '😂', '😱', '🍅'].includes(b.r)) for (const c of clients) if (c.type == 'tele') envoie(c, 'reaction', { r: b.r, nom: pl.nom }) } return json(res, {}) }
        else if (G.scene && !G.scene.clos && pl.joue && !G.pause && b.cle == G.cle) { if (b.tab && !tabletteOk() && G.scene.designe == pl.id) G.scene.tabAction?.(b); else G.scene.action?.(pl, b) }
        diffuse(); return json(res, {})
      }
      if (p == '/tablette-action') { if (tabOk(b.code) && G.scene?.tabAction && !G.scene.clos && !G.pause && b.cle == G.cle) G.scene.tabAction(b); diffuse(); return json(res, {}) }
      if (p == '/tele-action') { if (b.type == 'generiqueFini') G.genFini = true; return json(res, {}) }
      if (p == '/regie-action') {
        if (!regieOk(req, b.code)) return json(res, { erreur: 'Le code de la régie est faux.' }, 403); if (b.type == 'commencer') { const r = await Promise.race([lance(), new Promise(r => setTimeout(r, 60))]); if (typeof r == 'string') return json(res, { erreur: r }) }
        if (b.type == 'sauter') G.saut = true; if (b.type == 'pause') G.pause = !G.pause; if (b.type == 'arreter') arret(); if (b.type == 'robot' && !G.enJeu && G.joueurs.filter(x => !x.parti).length < 15) nouveau(ROBOTS.find(n => !G.joueurs.some(p => p.nom == n)) || 'Robot', true); if (b.type == 'virer') { const pl = J(b.id); if (pl) { if (G.enJeu) { pl.parti = true; pl.vivant = false } else G.joueurs = G.joueurs.filter(x => x != pl) } } diffuse(); return json(res, {})
      }
    }
    return fichier(res, path.join(RAC, 'public'), p.slice(1), /^\/(son|johnny)\//.test(p));
  } catch (e) { if (!res.headersSent) fin(res, 400, 'Erreur : ' + e.message) }
});
const ip = () => { const l = []; for (const [n, a] of Object.entries(os.networkInterfaces())) for (const x of a) if (x.family == 'IPv4' && !x.internal) l.push({ n, a: x.address, s: (/^en0$/.test(n) ? 4 : /^(en|eth|wl)/.test(n) ? 3 : 0) + (/^192\.168\./.test(x.address) ? 2 : /^(10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(x.address) ? 1 : 0) - (/^(utun|bridge|vmnet|vboxnet|docker)/.test(n) ? 5 : 0) }); return l.sort((a, b) => b.s - a.s)[0]?.a || 'localhost' };
let port = PORT0; srv.on('error', e => { if (e.code == 'EADDRINUSE' && port < PORT0 + 10) { port++; srv.listen(port) } else { console.error(e.message); process.exit(1) } });
const majAdresse = () => { const a = PUBLIC || `http://${process.env.IP || ip()}:${port}`; if (a != G.adresse) { G.adresse = a; G.qr = '/qr.svg?' + encodeURIComponent(a); diffuse(); return true } };
srv.on('listening', () => { majAdresse(); setInterval(majAdresse, 5000).unref?.(); console.log(`\n  TOUT VA BIEN !\n\n  Télé      : http://localhost:${port}/tele\n  Régie     : http://localhost:${port}/regie\n  Tablette  : ${G.adresse}/tablette\n  Téléphones: ${G.adresse}\n\n  Laisse cette fenêtre ouverte pendant toute la soirée. Ctrl+C pour arrêter.\n`); if (process.env.OUVRE && process.platform == 'darwin') { const { exec } = require('child_process'); exec(`open http://localhost:${port}/regie; open http://localhost:${port}/tele`) } });
srv.listen(port); process.on('uncaughtException', e => console.error('Erreur évitée :', e)); process.on('unhandledRejection', e => console.error('Erreur évitée :', e));
