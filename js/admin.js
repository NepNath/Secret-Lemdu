// Page d'administration : participants, import, tirage, téléchargement, publication.
// Règles : les affectations ne sont jamais affichées ni journalisées,
// le token n'est jamais conservé (ni code, ni localStorage, ni cookie).
import { CONFIG } from "./config.js";
import {
  buildDraw, checkList, checkNewName, cleanName, isValidData, normalizeId,
  parseCredentials, textToBase64,
} from "./core.js";

const $ = (id) => document.getElementById(id);

const els = {
  etat: $("etat-publication"),
  liste: $("liste-participants"),
  nouveau: $("nouveau-prenom"),
  ajouter: $("bouton-ajouter"),
  msgParticipants: $("message-participants"),
  fichier: $("fichier-import"),
  msgImport: $("message-import"),
  retirerImport: $("bouton-retirer-import"),
  tirage: $("bouton-tirage"),
  progression: $("progression"),
  progressionRemplissage: $("progression-remplissage"),
  progressionTexte: $("progression-texte"),
  msgTirage: $("message-tirage"),
  telecharger: $("bouton-telecharger"),
  msgTelechargement: $("message-telechargement"),
  champsPublication: $("champs-publication"),
  proprietaire: $("depot-proprietaire"),
  depot: $("depot-nom"),
  branche: $("depot-branche"),
  token: $("token"),
  publier: $("bouton-publier"),
  msgPublication: $("message-publication"),
};

const etat = {
  noms: [...CONFIG.defaultParticipants],
  import: null, // { passwords: Map, names: Map }
  tirage: null, // { json, credentialsText, keptCount, newCount, total }
  telecharge: false,
  publie: false,
  occupe: false,
};

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

function message(el, texte, type = "info") {
  el.className = `message message--${type}`;
  el.replaceChildren(document.createTextNode(texte));
  el.hidden = false;
}

function effacer(el) {
  el.replaceChildren();
  el.hidden = true;
}

const pluriel = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;

// ---------------------------------------------------------------------------
// Chargement du dernier tirage publié (uniquement la liste des prénoms)
// ---------------------------------------------------------------------------

async function chargerPublie() {
  try {
    const rep = await fetch(`${CONFIG.dataPath}?v=${Date.now()}`, { cache: "no-store" });
    if (rep.status === 404) {
      els.etat.textContent = "Aucun tirage publié pour l'instant. La liste par défaut est proposée.";
      return;
    }
    if (!rep.ok) throw new Error(String(rep.status));
    const data = await rep.json();
    if (!isValidData(data)) throw new Error("format");
    etat.noms = data.participants.map((p) => p.name);
    const date = new Date(data.createdAt);
    const quand = Number.isNaN(date.getTime())
      ? ""
      : ` le ${date.toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" })}`;
    els.etat.textContent = `Dernier tirage publié${quand}, ${pluriel(etat.noms.length, "participant", "participants")}.`;
  } catch {
    els.etat.textContent = "Impossible de lire le tirage publié. La liste par défaut est proposée.";
  }
}

// ---------------------------------------------------------------------------
// Participants
// ---------------------------------------------------------------------------

function afficherListe() {
  els.liste.replaceChildren();
  const peutSupprimer = etat.noms.length > CONFIG.minParticipants && !etat.occupe;

  for (const nom of etat.noms) {
    const id = normalizeId(nom);
    const li = document.createElement("li");
    li.className = "participant";

    const texte = document.createElement("div");
    texte.className = "participant__texte";
    const n = document.createElement("span");
    n.className = "participant__nom";
    n.textContent = nom;
    const i = document.createElement("span");
    i.className = "participant__id";
    i.textContent = `identifiant : ${id}`;
    texte.append(n, i);

    if (etat.import) {
      const badge = document.createElement("span");
      const garde = etat.import.passwords.has(id);
      badge.className = `badge ${garde ? "badge--garde" : "badge--nouveau"}`;
      badge.textContent = garde ? "mot de passe conservé" : "nouveau mot de passe";
      texte.append(badge);
    }

    const suppr = document.createElement("button");
    suppr.type = "button";
    suppr.className = "bouton-supprimer";
    suppr.textContent = "Supprimer";
    suppr.setAttribute("aria-label", `Supprimer ${nom}`);
    suppr.disabled = !peutSupprimer;
    suppr.addEventListener("click", () => supprimer(nom));

    li.append(texte, suppr);
    els.liste.append(li);
  }
  majImport();
  majBoutons();
}

function ajouter() {
  const nom = cleanName(els.nouveau.value);
  const erreur = checkNewName(nom, etat.noms);
  if (erreur) {
    message(els.msgParticipants, erreur, "erreur");
    els.nouveau.focus();
    return;
  }
  etat.noms.push(nom);
  els.nouveau.value = "";
  message(els.msgParticipants, `${nom} a été ajouté(e).`, "succes");
  invaliderTirage();
  afficherListe();
  els.nouveau.focus();
}

function supprimer(nom) {
  if (etat.noms.length <= CONFIG.minParticipants) {
    message(els.msgParticipants, `Il faut au moins ${CONFIG.minParticipants} participants.`, "erreur");
    return;
  }
  etat.noms = etat.noms.filter((n) => n !== nom);
  message(els.msgParticipants, `${nom} a été retiré(e) de la liste.`, "info");
  invaliderTirage();
  afficherListe();
  els.nouveau.focus();
}

els.ajouter.addEventListener("click", ajouter);
els.nouveau.addEventListener("keydown", (ev) => {
  if (ev.key === "Enter") {
    ev.preventDefault();
    ajouter();
  }
});

// ---------------------------------------------------------------------------
// Import d'un ancien identifiants.txt
// ---------------------------------------------------------------------------

els.fichier.addEventListener("change", async () => {
  const fichier = els.fichier.files && els.fichier.files[0];
  els.fichier.value = "";
  if (!fichier) return;
  if (fichier.size > 200_000) {
    message(els.msgImport, "Ce fichier est trop gros pour être un identifiants.txt.", "erreur");
    return;
  }
  try {
    const resultat = parseCredentials(await fichier.text());
    if (resultat.passwords.size === 0) {
      message(els.msgImport, "Aucun identifiant reconnu dans ce fichier.", "erreur");
      return;
    }
    etat.import = resultat;
    invaliderTirage();
    afficherListe();
  } catch {
    message(els.msgImport, "Impossible de lire ce fichier.", "erreur");
  }
});

els.retirerImport.addEventListener("click", () => {
  etat.import = null;
  invaliderTirage();
  afficherListe();
  message(els.msgImport, "Import retiré : tous les mots de passe seront régénérés.", "info");
});

function majImport() {
  if (!etat.import) {
    els.retirerImport.hidden = true;
    return;
  }
  const ids = etat.noms.map(normalizeId);
  const gardes = ids.filter((id) => etat.import.passwords.has(id)).length;
  const nouveaux = ids.length - gardes;
  const absents = [...etat.import.passwords.keys()].filter((id) => !ids.includes(id)).length;
  let texte = `Fichier importé : ${pluriel(etat.import.passwords.size, "identifiant trouvé", "identifiants trouvés")}. `
    + `${pluriel(gardes, "participant garde son", "participants gardent leur")} mot de passe, `
    + `${pluriel(nouveaux, "en recevra", "en recevront")} un nouveau.`;
  if (absents) texte += ` ${pluriel(absents, "personne du fichier n'est", "personnes du fichier ne sont")} plus dans la liste.`;
  if (etat.import.ignored) texte += ` ${pluriel(etat.import.ignored, "ligne ignorée", "lignes ignorées")}.`;
  message(els.msgImport, texte, "succes");
  els.retirerImport.hidden = false;
}

// ---------------------------------------------------------------------------
// Tirage
// ---------------------------------------------------------------------------

function invaliderTirage() {
  if (!etat.tirage) return;
  etat.tirage = null;
  etat.telecharge = false;
  etat.publie = false;
  effacer(els.msgTelechargement);
  effacer(els.msgPublication);
  message(els.msgTirage, "La liste ou l'import a changé : le tirage précédent est annulé. Relancez un tirage complet.", "attention");
}

function majBoutons() {
  const erreurListe = checkList(etat.noms);
  els.tirage.disabled = etat.occupe || Boolean(erreurListe);
  els.ajouter.disabled = etat.occupe;
  els.nouveau.disabled = etat.occupe;
  els.fichier.disabled = etat.occupe;
  els.telecharger.disabled = etat.occupe || !etat.tirage;
  els.champsPublication.disabled = etat.occupe || !etat.tirage || !etat.telecharge || etat.publie;
}

function siteUrl() {
  return new URL("./", window.location.href).href;
}

els.tirage.addEventListener("click", async () => {
  const erreurListe = checkList(etat.noms);
  if (erreurListe) {
    message(els.msgTirage, erreurListe, "erreur");
    return;
  }
  const ok = window.confirm(
    "Réinitialiser le tirage ?\n\n"
    + "Un tout nouveau tirage va être effectué pour "
    + pluriel(etat.noms.length, "participant", "participants")
    + ". Une fois publié, il remplacera l'ancien.",
  );
  if (!ok) return;

  etat.occupe = true;
  etat.tirage = null;
  etat.telecharge = false;
  etat.publie = false;
  effacer(els.msgTirage);
  effacer(els.msgTelechargement);
  effacer(els.msgPublication);
  afficherListe();
  els.progression.hidden = false;
  progression(0, etat.noms.length);

  try {
    const r = await buildDraw(etat.noms, etat.import ? etat.import.passwords : new Map(), {
      siteUrl: siteUrl(),
      onProgress: progression,
    });
    // On ne garde que le fichier chiffré et le texte des identifiants.
    etat.tirage = {
      json: r.json,
      credentialsText: r.credentialsText,
      total: etat.noms.length,
    };
    let texte = `Tirage effectué et chiffré pour ${pluriel(etat.noms.length, "participant", "participants")}`;
    texte += etat.import
      ? ` : ${pluriel(r.keptCount, "mot de passe conservé", "mots de passe conservés")}, ${pluriel(r.newCount, "nouveau", "nouveaux")}.`
      : " : tous les mots de passe sont nouveaux.";
    texte += " Téléchargez maintenant identifiants.txt.";
    message(els.msgTirage, texte, "succes");
  } catch (e) {
    message(els.msgTirage, `Le tirage a échoué : ${e && e.message ? e.message : "erreur inconnue"}.`, "erreur");
  } finally {
    etat.occupe = false;
    els.progression.hidden = true;
    afficherListe();
    if (etat.tirage) els.telecharger.focus();
  }
});

function progression(fait, total) {
  els.progressionRemplissage.style.width = `${Math.round((fait / total) * 100)}%`;
  els.progressionTexte.textContent = `Chiffrement… ${fait} / ${total}`;
}

// ---------------------------------------------------------------------------
// Téléchargement d'identifiants.txt
// ---------------------------------------------------------------------------

els.telecharger.addEventListener("click", () => {
  if (!etat.tirage) return;
  const blob = new Blob([etat.tirage.credentialsText], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "identifiants.txt";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);

  etat.telecharge = true;
  message(
    els.msgTelechargement,
    "identifiants.txt a été téléchargé. Vérifiez qu'il est bien enregistré, puis passez à la publication.",
    "succes",
  );
  majBoutons();
});

// ---------------------------------------------------------------------------
// Publication via l'API GitHub (Contents)
// ---------------------------------------------------------------------------

function devinerDepot() {
  const host = window.location.hostname;
  if (host.endsWith(".github.io")) {
    const owner = host.slice(0, -".github.io".length);
    const premier = window.location.pathname.split("/").filter(Boolean)[0];
    const repo = premier && !premier.endsWith(".html") ? premier : `${owner}.github.io`;
    return { owner, repo };
  }
  return { owner: CONFIG.repoOwner, repo: CONFIG.repoName };
}

class ErreurPublication extends Error {}

function expliquer(status, ghMessage = "") {
  const m = String(ghMessage).toLowerCase();
  if (status === 401) return "Token refusé : il est invalide, mal copié ou a expiré.";
  if (status === 403 && m.includes("rate limit")) return "Trop de requêtes vers GitHub. Patientez quelques minutes puis réessayez.";
  if (status === 403) {
    return "Accès refusé : le token doit avoir accès à ce dépôt avec la permission « Contents : Read and write ».";
  }
  if (status === 404) return "Dépôt ou branche introuvable, ou le token n'a pas accès à ce dépôt.";
  if (status === 409) return "Conflit : le fichier a été modifié entre-temps. Réessayez.";
  if (status === 422) return "GitHub a refusé l'envoi (la branche indiquée existe-t-elle ?).";
  if (status >= 500) return "GitHub rencontre un problème. Réessayez dans quelques minutes.";
  return `Erreur GitHub inattendue (code ${status}).`;
}

async function appelGitHub(url, token, options = {}) {
  let rep;
  try {
    rep = await fetch(url, {
      ...options,
      cache: "no-store",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
      },
    });
  } catch {
    throw new ErreurPublication("Impossible de joindre GitHub. Vérifiez votre connexion internet.");
  }
  let corps = null;
  try {
    corps = await rep.json();
  } catch {
    corps = null;
  }
  return { status: rep.status, ok: rep.ok, corps };
}

async function publier(owner, repo, branche, token, contenu, message) {
  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  // 1. Le dépôt est-il accessible avec ce token ?
  const depot = await appelGitHub(base, token);
  if (!depot.ok) throw new ErreurPublication(expliquer(depot.status, depot.corps && depot.corps.message));

  const chemin = CONFIG.dataPath.split("/").map(encodeURIComponent).join("/");
  const urlFichier = `${base}/contents/${chemin}`;
  const ref = branche ? `?ref=${encodeURIComponent(branche)}` : "";

  for (let essai = 0; essai < 2; essai++) {
    // 2. Version actuelle du fichier (sha), s'il existe déjà.
    const actuel = await appelGitHub(urlFichier + ref, token);
    let sha;
    if (actuel.ok && actuel.corps && actuel.corps.sha) sha = actuel.corps.sha;
    else if (actuel.status !== 404) {
      throw new ErreurPublication(expliquer(actuel.status, actuel.corps && actuel.corps.message));
    }

    // 3. Création ou remplacement : un commit.
    const corps = { message, content: textToBase64(contenu) };
    if (sha) corps.sha = sha;
    if (branche) corps.branch = branche;
    const envoi = await appelGitHub(urlFichier, token, { method: "PUT", body: JSON.stringify(corps) });
    if (envoi.ok) return envoi.corps;
    if (envoi.status === 409 && essai === 0) continue;
    throw new ErreurPublication(expliquer(envoi.status, envoi.corps && envoi.corps.message));
  }
  throw new ErreurPublication(expliquer(409));
}

els.publier.addEventListener("click", async () => {
  effacer(els.msgPublication);
  if (!etat.tirage || !etat.telecharge) {
    message(els.msgPublication, "Effectuez le tirage et téléchargez identifiants.txt avant de publier.", "erreur");
    return;
  }
  const owner = els.proprietaire.value.trim();
  const repo = els.depot.value.trim();
  const branche = els.branche.value.trim();
  const token = els.token.value.trim();

  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(owner)) {
    message(els.msgPublication, "Nom du propriétaire du dépôt invalide.", "erreur");
    return;
  }
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(repo)) {
    message(els.msgPublication, "Nom du dépôt invalide.", "erreur");
    return;
  }
  if (branche && !/^[A-Za-z0-9._/-]{1,200}$/.test(branche)) {
    message(els.msgPublication, "Nom de branche invalide.", "erreur");
    return;
  }
  if (!token) {
    message(els.msgPublication, "Collez votre token GitHub.", "erreur");
    els.token.focus();
    return;
  }

  etat.occupe = true;
  els.publier.textContent = "Publication…";
  majBoutons();
  message(els.msgPublication, "Envoi en cours vers GitHub…", "info");

  try {
    const resultat = await publier(
      owner, repo, branche, token, etat.tirage.json,
      `Nouveau tirage d'hiver (${etat.tirage.total} participants)`,
    );
    etat.publie = true;
    els.msgPublication.className = "message message--succes";
    const p1 = document.createElement("strong");
    p1.textContent = "Tirage publié avec succès !";
    const p2 = document.createElement("span");
    p2.textContent = " La mise en ligne peut prendre quelques minutes, le temps que GitHub Pages se mette à jour. "
      + "Envoyez ensuite à chaque personne son identifiant et son mot de passe.";
    els.msgPublication.replaceChildren(p1, p2);
    const lien = resultat && resultat.commit && resultat.commit.html_url;
    if (typeof lien === "string" && lien.startsWith("https://github.com/")) {
      const a = document.createElement("a");
      a.href = lien;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = "Voir le commit sur GitHub";
      els.msgPublication.append(document.createElement("br"), a);
    }
    els.msgPublication.hidden = false;
    els.etat.textContent = `Tirage publié à l'instant, ${pluriel(etat.tirage.total, "participant", "participants")}. Mise en ligne dans quelques minutes.`;
  } catch (e) {
    const texte = e instanceof ErreurPublication ? e.message : "Erreur inattendue pendant la publication.";
    message(els.msgPublication, `Échec de la publication. ${texte} Rien n'a été modifié en ligne.`, "erreur");
  } finally {
    // Le token est effacé après chaque tentative : il faudra le saisir à nouveau.
    els.token.value = "";
    etat.occupe = false;
    els.publier.textContent = "Publier le tirage";
    majBoutons();
  }
});

// Avertit si l'on quitte la page avec un tirage non publié.
window.addEventListener("beforeunload", (ev) => {
  if (etat.tirage && !etat.publie) {
    ev.preventDefault();
    ev.returnValue = "";
  }
});

// ---------------------------------------------------------------------------
// Démarrage
// ---------------------------------------------------------------------------

const depot = devinerDepot();
els.proprietaire.value = depot.owner;
els.depot.value = depot.repo;
etat.occupe = true; // pas de modification avant d'avoir lu la liste publiée
afficherListe();
chargerPublie().finally(() => {
  etat.occupe = false;
  afficherListe();
});
